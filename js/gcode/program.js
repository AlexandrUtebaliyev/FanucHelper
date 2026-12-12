// Сборка программы: шапка, концовка, нумерация N, проверка номеров, экспорт. Чистые функции.
import { comment, int, join, word, translit, pad2 } from './format.js';
import { findTool, normalizeTool } from '../core/tools.js';
import { clampG50 } from '../core/machine.js';

export const DEFAULT_OPTS = {
  TF: { title: 'DETAL', o: 1001, tool: '0101', mode: 'g96', vc: 200, rpm: 1000, g50: 3000, ref: false },
  MF: { title: 'DETAL', o: 1001, wcs: 'G54', tool: 1, rpm: 3000, h: 1, safeZ: 100, homeXY: false },
};

const must = (cond, msg) => { if (!cond) throw new Error(msg); };

// Шапка TF: %, O####, комментарий, G21 G40 G99, G28 (опц.), T, G50 S, G96 S M03
export function headerTF(o, { feedMode = 'G99', dec = 3 } = {}) {
  must(Number.isFinite(o.o) && o.o > 0 && o.o < 10000, 'Номер программы O — от 1 до 9999');
  must(/^\d{3,4}$/.test(String(o.tool)), 'Инструмент T — четыре цифры, например 0101');
  const lines = ['%', join('O' + String(Math.round(o.o)).padStart(4, '0'), comment(o.title)), join('G21', 'G40', feedMode)];
  if (o.ref) lines.push('G28 U0. W0.');
  lines.push('T' + String(o.tool).padStart(4, '0'));
  if (o.mode === 'g96') {
    must(o.vc > 0 && o.g50 > 0, 'Для G96 нужны Vc и ограничение G50 S (G50 всегда перед G96)');
    lines.push('G50 S' + int(o.g50));
    lines.push(join('G96', 'S' + int(o.vc), 'M03'));
  } else {
    must(o.rpm > 0, 'Задайте обороты S');
    lines.push(join('G97', 'S' + int(o.rpm), 'M03'));
  }
  void dec;
  return lines;
}
// Шапка без вызова инструмента (п. 14.3): %, O####, комментарий, G21 G40 G99, G28 (опц.)
function headerBaseTF(o, feedMode) {
  must(Number.isFinite(o.o) && o.o > 0 && o.o < 10000, 'Номер программы O — от 1 до 9999');
  const lines = ['%', join('O' + String(Math.round(o.o)).padStart(4, '0'), comment(o.title)), join('G21', 'G40', feedMode)];
  if (o.ref) lines.push('G28 U0. W0.');
  return lines;
}

const toolCode = (t) => { must(/^\d{3,4}$/.test(String(t)), 'Инструмент T — четыре цифры, например 0101'); return String(t).padStart(4, '0'); };

// Блок инструмента (п. 14.3): комментарий, T, G50 S перед G96, пуск шпинделя, СОЖ
function toolHead(code, o, s, dec, warnings) {
  const raw = findTool(s.tools, code), n = raw ? normalizeTool(raw) : null;
  const lines = [];
  if (n) lines.push('(' + translit('T' + pad2(n.pos) + ' ' + n.name) + (n.r ? ' R' + n.r : '') + ')');
  lines.push('T' + code);
  const spin = n && n.spindle ? n.spindle : 'M03';
  if (!n || !['сверло', 'центровка'].includes(n.type)) {
    if (o.mode === 'g96') {
      const vc = n && n.vc > 0 ? n.vc : o.vc;
      must(vc > 0 && o.g50 > 0, 'Для G96 нужны Vc и ограничение G50 S (G50 всегда перед G96)');
      const g = clampG50(o.g50, s.spindleMax);
      if (g.clamped) warnings.push({ level: 'bad', text: `G50 S${int(o.g50)} выше предела станка ${int(g.value)} — выведено G50 S${int(g.value)}` });
      else if (!g.checked && !warnings.some((w) => w.level === 'warn')) warnings.push({ level: 'warn', text: 'Максимум оборотов не задан в паспорте станка — G50 S не ограничен (проверка не выполнена)' });
      lines.push('G50 S' + int(g.value), join('G96', 'S' + int(vc), spin));
    } else {
      must(o.rpm > 0, 'Задайте обороты S');
      lines.push(join('G97', 'S' + int(o.rpm), spin));
    }
  }
  lines.push(s.coolOn || 'M08');
  void dec;
  return lines;
}

// Отвод в точку смены: G28 U0. W0. или G00 X.. Z.. из настроек
function changePoint(s, dec) {
  if (s.chgMode !== 'g00') return 'G28 U0. W0.';
  must(Number.isFinite(Number(s.chgX)) && s.chgX !== null && s.chgX !== '' && Number.isFinite(Number(s.chgZ)) && s.chgZ !== null && s.chgZ !== '', 'Задайте точку смены инструмента X и Z в настройках');
  return join('G00', word('X', Number(s.chgX), dec), word('Z', Number(s.chgZ), dec));
}

function buildTF(blocks, o, s, warnings = []) {
  const dec = s.decimals;
  const groups = [];
  let cur = null;
  for (const b of blocks) {
    const c = b.meta && b.meta.tool ? toolCode(b.meta.tool) : cur || toolCode(o.tool);
    if (c !== cur) { groups.push({ code: c, blocks: [] }); cur = c; }
    groups[groups.length - 1].blocks.push(b);
  }
  if (!groups.length) groups.push({ code: toolCode(o.tool), blocks: [] });
  const off = s.coolOff || 'M09';
  const parts = [headerBaseTF(o, s.feedMode || 'G99')];
  groups.forEach((g, i) => {
    parts.push(toolHead(g.code, o, s, dec, warnings), ...g.blocks.map((b) => b.lines));
    const tail = [off];
    if (i < groups.length - 1) { tail.push(changePoint(s, dec)); if (s.m01 !== false) tail.push('M01'); }
    parts.push(tail);
  });
  const last = groups[groups.length - 1].code;
  parts.push([changePoint(s, dec), 'M05', 'T' + pad2(Math.floor(parseInt(last, 10) / 100) || parseInt(last, 10)) + '00', 'M30', '%']);
  return parts;
}

export function footerTF() { return ['G28 U0. W0.', 'M05', 'M30', '%']; }

export function headerMF(o, { dec = 3 } = {}) {
  must(Number.isFinite(o.o) && o.o > 0 && o.o < 10000, 'Номер программы O — от 1 до 9999');
  must(['G54', 'G55', 'G56', 'G57', 'G58', 'G59'].includes(o.wcs) || /^G54\.1 P\d+$/.test(o.wcs), 'Система координат G54–G59 или «G54.1 P…»');
  must(o.rpm > 0, 'Задайте обороты S');
  must(Number.isFinite(o.safeZ), 'Задайте безопасный Z');
  return [
    '%', join('O' + String(Math.round(o.o)).padStart(4, '0'), comment(o.title)),
    'G17 G21 G40 G49 G80 G90 G94', o.wcs, join('T' + pad2(o.tool), 'M06'), join('S' + int(o.rpm), 'M03'),
    join('G00', 'G43', word('Z', o.safeZ, dec), 'H' + pad2(o.h)),
  ];
}
export function footerMF(o) {
  return ['G91 G28 Z0.', ...(o.homeXY ? ['G28 X0. Y0.'] : []), 'M05', 'M30', '%'];
}

// Нумерация N: пропускает %, O-строку и строки с уже существующим N; занятые номера (например, контуры G71) не повторяются
export function numberLines(lines, step = 10) {
  const used = new Set();
  for (const l of lines) { const m = l.match(/^N(\d+)\b/); if (m) used.add(+m[1]); }
  let n = step;
  return lines.map((l) => {
    if (l === '%' || /^O\d+/.test(l) || /^N\d+/.test(l) || !l.trim()) return l;
    while (used.has(n)) n += step;
    used.add(n);
    const out = `N${n} ${l}`;
    n += step;
    return out;
  });
}

// Повторяющиеся номера N (G70 P.. найдёт первый)
export function duplicateN(lines) {
  const seen = new Map();
  const dup = [];
  lines.forEach((l, i) => { const m = l.match(/^N(\d+)\b/); if (m) { if (seen.has(m[1])) dup.push({ n: +m[1], line: i + 1, first: seen.get(m[1]) }); else seen.set(m[1], i + 1); } });
  return dup;
}

// Контуры циклов G71/G72/G73 в блоке: индексы строк ns и nf (первая и последняя строка контура) по P/Q цикла
const CYC_RE = /^(?:N\d+\s+)?(G7[0-3])\b(?=.*\bP(\d+))(?=.*\bQ(\d+))/;
const firstWord = (l) => l.trim().split(' ')[0];
export function findContours(lines) {
  const res = [];
  lines.forEach((l, i) => {
    const m = l.match(CYC_RE);
    if (!m || m[1] === 'G70') return;
    const p = +m[2], q = +m[3];
    const a = lines.findIndex((x, k) => k > i && firstWord(x) === 'N' + p);
    const b = a < 0 ? -1 : lines.findIndex((x, k) => k >= a && firstWord(x) === 'N' + q);
    if (a >= 0 && b > a) res.push({ cycle: i, p, q, ns: a, nf: b });
  });
  return res;
}

// Сквозная нумерация (п. 12.1): шапка, циклы, контуры и концовка — одна последовательность.
// N контура пересчитываются, P/Q цикла и G70 подставляются по фактическим номерам первой и последней строки контура.
// Без включённой нумерации N получают только ns и nf. parts — массивы строк: шапка, блоки…, концовка.
export function numberProgram(parts, { numbering = false, step = 10 } = {}) {
  const st = step > 0 ? step : 10;
  const used = new Set();
  const info = parts.map((lines) => {
    const cont = findContours(lines);
    const mark = new Set(cont.flatMap((c) => [c.ns, c.nf]));
    const body = lines.map((l, i) => (mark.has(i) ? l.replace(/^N\d+\s*/, '') : l));
    body.forEach((l) => { const m = l.match(/^N(\d+)\b/); if (m) used.add(+m[1]); });
    return { lines: body, mark, cont, nn: new Map() };
  });
  let n = st;
  for (const b of info) {
    b.lines = b.lines.map((l, i) => {
      if (l === '%' || /^O\d+/.test(l) || /^N\d+/.test(l) || !l.trim()) return l;
      while (used.has(n)) n += st;
      const num = n;
      used.add(num);
      n += st;
      if (!numbering && !b.mark.has(i)) return l;
      b.nn.set(i, num);
      return `N${num} ${l}`;
    });
    b.cont.forEach((c, k) => {
      // область подстановки — до следующего контура с теми же P/Q; G70 может стоять после других контуров блока
      const same = b.cont.find((x, j) => j > k && x.p === c.p && x.q === c.q);
      const end = same ? same.cycle : b.lines.length;
      for (let i = c.cycle; i < end; i++) {
        if (!CYC_RE.test(b.lines[i])) continue;
        const ws = b.lines[i].split(' ');
        if (ws.includes('P' + c.p) && ws.includes('Q' + c.q)) b.lines[i] = ws.map((w) => (w === 'P' + c.p ? 'P' + b.nn.get(c.ns) : w === 'Q' + c.q ? 'Q' + b.nn.get(c.nf) : w)).join(' ');
      }
    });
  }
  return info.map((b) => b.lines);
}

// Полная программа. blocks: [{title, lines, profile}], opts — шапка, s — настройки
export const buildProgram = (blocks, opts, s) => buildProgramEx(blocks, opts, s).lines;

// То же, с предупреждениями сборки: [{ level: 'bad' | 'warn', text }]
export function buildProgramEx(blocks, opts, s) {
  const prof = s.profile === 'MF' ? 'MF' : 'TF';
  const foreign = blocks.filter((b) => b.profile && b.profile !== prof);
  must(!foreign.length, `Блок «${foreign[0] && foreign[0].title}» из другого профиля (${foreign[0] && foreign[0].profile}) — удалите его или переключите профиль`);
  const o = { ...DEFAULT_OPTS[prof], ...opts };
  const warnings = [];
  const parts = prof === 'MF' ? [headerMF(o, { dec: s.decimals }), ...blocks.map((b) => b.lines), footerMF(o)] : buildTF(blocks, o, s, warnings);
  return { lines: numberProgram(parts, { numbering: !!s.numbering, step: s.numStep || 10 }).flat(), warnings };
}

export const toFileText = (lines) => lines.join('\r\n') + '\r\n';
export const fileName = (o, ext = 'nc') => `O${String(Math.round(o)).padStart(4, '0')}.${ext}`;
export const safeTitle = (t) => translit(t) || 'DETAL';
