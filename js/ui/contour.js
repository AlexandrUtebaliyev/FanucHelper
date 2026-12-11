// Конструктор контура → G71 / G70 / G72 / G73 (п. 3.6)
import { topHtml, navHtml, codeSection, resultsHtml, actionHandlers, segHtml, parseValues, nn, toast } from './kit.js';
import { esc } from './highlight.js';
import { parseNum, fmt } from '../gcode/format.js';
import { roughingLines, envelopeLines, TEST_G71_II } from '../gcode/cycles.js';
import { splitEnvelope } from '../core/envelope.js';
import { parseGcode } from '../gcode/parse.js';
import { expandProgram } from '../sim/expand.js';
import { simulate } from '../sim/stock.js';
import { summarize } from '../sim/summary.js';
import { buildContour, checkMonotonic, reverseSegs } from '../core/contour.js';
import { longCylinder } from '../core/g73hint.js';
import { tagParts, tagFrom, KINDS, expandRows, mismatchedArcs, maxDescentAngle, insertCheck } from '../core/sphere.js';
import { compensateContour } from '../core/noseRadius.js';
import { profileSketch } from './sketch.js';
import { removeRow, insertRow, moveRow } from '../core/rows.js';
import * as store from '../store.js';

const ID = 'contour';
const DEF = { id: ID, title: 'Контур', cat: 'cyc', tag: 'G71' };
const DEFAULTS = {
  rows: [
    { d: '20', z: '0', tag: 'C1' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: 'R0.5' }, { d: '30', z: '-40', tag: '' }, { d: '42', z: '-40', tag: '' },
  ],
  cycle: 'G71', side: 'ext', dd: '1.5', e: '0.5', blank: '42', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', comp: false, r: '0.8', tip: '3',
};
const PARAMS = [
  ['dd', 'Δd, на сторону'], ['e', 'Отвод e'], ['blank', 'Ø заготовки'], ['blankLen', 'Длина заготовки'], ['tool', 'Инструмент T'], ['u', 'Припуск Δu (Ø)'], ['w', 'Припуск Δw'], ['zApp', 'Z подхода'],
  ['fr', 'F черновая'], ['ff', 'F чистовая'],
];

export const CYCLES = [['G71', 'G71'], ['G71II', 'G71 тип II'], ['G72', 'G72 (торец)'], ['G73', 'G73'], ['ENV', 'Огибающая + G73']];
export const cycleChip = (c) => (c === 'G71II' ? 'G71 · тип II' : c === 'ENV' ? 'G71 + G73' : c === 'G73' ? 'G73' : c + ' · тип I');
const VARIANT_TITLE = { G73: 'G73 по всему контуру', G71: 'G71 тип I', G71II: 'G71 тип II', ENV: 'Огибающая G71 + G73 по карману' };

export function calcContour(v, s) {
  const out = { warn: [], ok: [], bad: [], badRows: [] };
  const ex = expandRows(v.rows, { holder: s.holder, num: parseNum });
  if (ex.error) { out.err = ex.error; return out; }
  const rows = ex.rows;
  if (ex.behind) {
    const all = [...new Set(ex.behind.flatMap((b) => b.rows))].sort((a, b) => a - b);
    out.fixRows = all;
    out.bad.push(`Сфера начинается позади уже введённого контура: удалите строки ${all[0] + 1}${all.length > 1 ? '…' + (all[all.length - 1] + 1) : ''} или проверьте Z вершины.`);
  }
  const P = (k) => parseNum(v[k]);
  const built = buildContour(rows, { holder: s.holder, side: v.side });
  if (built.errors.length) { out.err = built.errors[0]; return out; }
  const key = v.cycle;
  const type2 = key === 'G71II';
  const cycle = type2 ? 'G71' : key === 'ENV' ? 'G73' : key;
  const mism = mismatchedArcs(built.segs);
  for (const m of mism) {
    const a = ex.map[built.segs[m.i].row], b = ex.map[built.segs[m.j].row];
    out.badRows.push(a, b);
    out.warn.push(`Строки ${a + 1} и ${b + 1}: дуги не на одной окружности (R${fmt(m.R, 3)}, центры разные)`);
  }
  out.badRows = [...new Set(out.badRows)];
  const stockR = nn(P('blank')) ? P('blank') / 2 : null;
  out.sketch = profileSketch(built.segs, { stockR, pts: rows.map((r) => ({ x: r.z, y: r.d / 2 })) });
  if (type2) {
    const m2 = checkMonotonic(built.segs, { mode: 'G71II', side: v.side });
    if (!m2.ok) { out.err = 'G71 тип II: контур должен идти только к патрону по Z, а на участке ' + (m2.issues[0].index + 1) + ' Z возвращается назад. Выберите G73'; return out; }
    out.ok.push('Контур монотонен по Z — подходит для G71 тип II');
  } else if (key === 'G71' || key === 'G72') {
    const mono = checkMonotonic(key === 'G72' ? reverseSegs(built.segs) : built.segs, { mode: key, side: v.side });
    if (mono.ok) out.ok.push(`Профиль монотонный — подходит для ${key} тип I`);
    else {
      if (key === 'G71' && v.side !== 'int') { out.suggest = ['G71II', 'ENV']; out.err = `${mono.issues[0].text}. Для G71 тип I такой контур не подходит: выберите «Тип II» или «Огибающая + G73» (или G73).`; }
      else out.err = `${mono.issues[0].text}. Для такого профиля G71/G72 не подходят — выберите G73`;
      return out;
    }
  }
  let transform = null;
  const appComp = s.compMode === 'app';
  const cncComp = s.compMode === 'cnc' ? (v.side === 'int' ? 'G41' : 'G42') : null;
  if (appComp) {
    const r = P('r');
    transform = (segs) => {
      const c = compensateContour(segs, { r, tip: parseInt(v.tip, 10), side: v.side === 'int' ? 'left' : 'right' });
      if (c.error) throw new Error(c.error);
      return c.segs;
    };
    out.warn.push(`Ручная компенсация r${fmt(r, 2)} T${v.tip} включена: в G70/G71 идут координаты воображаемой вершины. G41/G42 не использовать.`);
  }
  try {
    const common = {
      gsys: s.gsys, dec: s.decimals, holder: s.holder, rows, side: v.side, dd: P('dd'), e: P('e'), u: P('u'), w: P('w'),
      fRough: P('fr'), fFinish: P('ff'), blank: P('blank'), ns: 10, nf: 60, zApproach: nn(P('zApp')) ? P('zApp') : 2, transform, compG: cncComp,
    };
    const gen = (k) => {
      if (k === 'ENV') { if (transform) throw new Error('Огибающая + G73 не работает с ручной компенсацией r — включите G41/G42 на стойке'); return envelopeLines(common); }
      return roughingLines({ ...common, cycle: k === 'G71II' ? 'G71' : k, type2: k === 'G71II' });
    };
    const g = gen(key);
    out.code = g.lines;
    out.warn.push(...g.warn);
    if (cncComp) {
      const lib = (s.tools || []).find((t) => v.tool && String(t.t) === String(v.tool));
      out.warn.push(`G70 идёт с ${cncComp}: на стойке в OFFSET → GEOMETRY у инструмента${v.tool ? ' T' + v.tool : ''} должны быть заданы R (радиус пластины${lib && lib.r ? ', в библиотеке ' + lib.r : ''}) и T (направление вершины${lib && lib.tip ? ', в библиотеке ' + lib.tip : '; обычно 3 для наружного резца на заднем резцедержателе'}). Значение T сверить на станке.`);
    }
    const len = nn(P('blankLen')) && P('blankLen') > 0 ? P('blankLen') : null;
    out.stock = { d: P('blank'), zFace: 0, ...(len ? { length: len } : {}) };
    out.meta = { blank: P('blank'), blankLen: len, side: v.side, cycle, tool: v.tool || null };
    out.title = `Контур, ${rows.length} точек, ${cycle}`;
    out.tag = cycle;
    if (type2) {
      out.type2 = true;
      out.warn.push('G71 тип II: на типе II припуск по Z может зарезать стенку кармана — сверить с руководством 0i-TF. Δw по умолчанию 0.');
      if (!s.g71t2Checked) { out.warn.push('Тип II может отсутствовать на стойке: проверьте тестовой программой (кнопка «Копировать тест»). Прошла с проходами в карман — тип II есть; авария про немонотонный профиль (PS0064) — нет. После проверки включите флаг в настройках.'); out.testProgram = TEST_G71_II; }
    }
    const cyl = key === 'G73' && v.side !== 'int' ? longCylinder(built.segs) : null;
    if (cyl && P('blank') > cyl.d && P('dd') > 0) out.warn.push(`G73 повторит профиль эквидистантами, много проходов пойдёт по воздуху (цилиндр Ø${fmt(cyl.d, 3)} на ${fmt(cyl.len, 1)} мм). Быстрее сначала проточить цилиндр G71/G90, а G73 оставить для участка с карманом — сравнение вариантов ниже.`);
    if (['G73', 'G71II', 'ENV'].includes(key) && v.side !== 'int') {
      const sp = splitEnvelope(built.segs);
      const zMono = checkMonotonic(built.segs, { mode: 'G71II' }).ok, iMono = checkMonotonic(built.segs, { mode: 'G71' }).ok;
      const worth = sp.pockets.length > 0 || (cyl && P('blank') > cyl.d);
      if (worth) {
        const variants = ['G73'];
        if (sp.pockets.length) { if (zMono) variants.push('G71II'); if (sp.pockets.length === 1) variants.push('ENV'); } else if (iMono) variants.push('G71');
        const minZ0 = Math.min(...rows.map((r) => r.z));
        const stockLen = len || Math.max(1, -minZ0 + 1);
        out.compare = [];
        for (const k of variants) {
          try {
            const code = k === key ? g.lines : gen(k).lines;
            const exp = expandProgram(parseGcode(['G97 S1000', ...code].join('\n')), { stock: { d: P('blank') } });
            const sim = simulate(exp, { stock: { d: P('blank'), length: stockLen, zFace: 0 }, step: 0.1 });
            const sm = summarize(sim, exp, {});
            out.compare.push({ id: k, title: VARIANT_TITLE[k], passes: sm.passes, path: sm.len, sec: sm.workSec, airPct: sm.airPathPct, current: k === key });
          } catch { /* вариант недоступен для этого контура */ }
        }
        if (out.compare.length < 2) delete out.compare;
      }
    }
    const lib2 = (s.tools || []).find((t) => v.tool && String(t.t) === String(v.tool));
    const maxA = maxDescentAngle(built.segs);
    if (maxA > 0 && v.side !== 'int') {
      const kr = lib2 ? parseNum(lib2.kr) : NaN, ang = lib2 ? parseNum(lib2.ang) : NaN;
      if (nn(kr) && nn(ang)) {
        const ck = insertCheck({ kr, ang, maxAngle: maxA });
        if (ck.ok) out.ok.push(`Угол пластины: спуск контура ${fmt(maxA, 2)}° не больше допустимого ${fmt(ck.limit, 2)}° (κr ${fmt(kr, 1)}°, пластина ${fmt(ang, 1)}°)`);
        else out.bad.push(`Резец врежется в контур: спуск ${fmt(maxA, 2)}° больше допустимого ${fmt(ck.limit, 2)}° (задний угол ${fmt(ck.aux, 2)}° при κr ${fmt(kr, 1)}° и пластине ${fmt(ang, 1)}°), нужна пластина 35°.`);
      } else if (!v.tool && (ex.sphere || built.segs.some((sg) => sg.type === 'arc' && maxDescentAngle([sg]) > 0))) {
        out.needTool = true;
        out.warn.push('Выберите инструмент — без него проверка угла пластины (п. 12.4) не выполняется.');
      } else out.warn.push(`Спуск контура ${fmt(maxA, 2)}°: проверка врезания не выполнена — выберите инструмент с κr и углом пластины из библиотеки (поле «Инструмент T»).`);
    }
    const minZ = Math.min(...rows.map((r) => r.z));
    out.results = [['Сегментов контура', String(built.segs.length)], ['Длина по Z', fmt(Math.max(...rows.map((r) => r.z)) - minZ, 3)]];
  } catch (e) { out.err = e.message; }
  return out;
}

export function render(root, ctx) {
  const s = ctx.settings;
  const saved = store.getScreenValues(ID);
  const v = { ...DEFAULTS, ...(saved || {}), rows: (saved && saved.rows) || DEFAULTS.rows.map((r) => ({ ...r })) };
  let r = {};
  root.innerHTML = `${topHtml('Контур', cycleChip(v.cycle), 'cyc')}<div class="page" style="gap:12px">
    <div id="sk"></div><div id="tb"></div><div id="un"></div><div id="pr"></div><div id="rs" style="display:flex;flex-direction:column;gap:14px"></div></div>${navHtml('#/')}`;
  const $ = (q) => root.querySelector(q);
  const save = () => store.setScreenValues(ID, v);
  const btn = 'border:0;border-top:1px solid #2C323A;border-radius:0;background:#16191D';
  const ab = 'padding:2px 6px;min-width:28px;min-height:28px';
  const actHtml = (i) => `<td style="white-space:nowrap;padding:0 4px">${[['up', '↑', 'Выше'], ['down', '↓', 'Ниже'], ['ia', '+▲', 'Вставить выше'], ['ib', '+▼', 'Вставить ниже'], ['rm', '✕', 'Удалить']].map(([k, t, l]) => `<button type="button" class="btn sm" data-row="${k}" data-i="${i}" aria-label="${l}, строка ${i + 1}" title="${l}" style="${ab}${k === 'rm' ? ';color:#FF8A8A' : ''}">${t}</button>`).join('')}</td>`;
  const rowHtml = (row, i) => {
    if (row.kind === 'sphere') {
      const f = (c, lab, ph) => `<label style="display:flex;flex-direction:column;font-size:11px;color:#9AA4B1">${lab}<input data-r="${i}" data-c="${c}" inputmode="decimal" aria-label="${lab}, строка ${i + 1}" placeholder="${ph}" value="${esc(row[c] ?? '')}"></label>`;
      return `<tr><td style="padding-left:8px;color:#9AA4B1">${i + 1}</td><td colspan="3"><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:6px 0"><span style="grid-column:1/-1;font-size:12px;color:#F5A524">Сфера → точки контура: вершина, экватор, скругление, шейка</span>${f('D', 'Ø сферы', '30')}${f('z', 'Z вершины', '0')}${f('dn', 'Ø шейки', '20')}${f('rr', 'r в шейку', '0')}</div></td>${actHtml(i)}</tr>`;
    }
    const tp = tagParts(row.tag);
    const opts = KINDS.map(([k, lab]) => `<option value="${k}"${tp.kind === k ? ' selected' : ''}>${lab}</option>`).join('');
    return `<tr><td style="padding-left:8px;color:#9AA4B1">${i + 1}</td><td><input data-r="${i}" data-c="d" inputmode="decimal" aria-label="Ø точки ${i + 1}" value="${esc(row.d)}"></td><td><input data-r="${i}" data-c="z" inputmode="decimal" aria-label="Z точки ${i + 1}" value="${esc(row.z)}"></td><td data-tagcell="${i}" style="white-space:nowrap"><select data-r="${i}" data-c="kind" aria-label="Переход от точки ${i + 1} к следующей" style="max-width:62%">${opts}</select>${tp.kind ? `<input data-r="${i}" data-c="tagv" inputmode="decimal" aria-label="Значение перехода ${i + 1}" style="width:34%" value="${esc(tp.value)}">` : ''}</td>${actHtml(i)}</tr>`;
  };
  const drawTable = () => {
    $('#tb').innerHTML = `<section class="card" style="overflow:hidden"><table class="tbl"><thead><tr><th style="width:28px">№</th><th>Ø X</th><th>Z</th><th>Угол / дуга<div style="font-weight:400;font-size:10px">переход к следующей точке</div></th><th style="width:1%"></th></tr></thead><tbody>
      ${v.rows.map(rowHtml).join('')}</tbody></table>
      <div style="display:flex"><button type="button" data-add class="btn sm" style="${btn};color:#F5A524">+ Точка</button><button type="button" data-addsph class="btn sm" style="${btn};border-left:1px solid #2C323A;color:#F5A524">+ Сфера</button></div></section>
      <div class="hint" style="margin-top:6px">Точки слева направо: от торца к патрону. Ø и Z — размеры вершины. Колонка справа — переход к следующей точке: прямая, дуга G02/G03 радиуса R, фаска C или скругление R в этой точке. Сфера раскладывается на точки сама.</div>`;
  };
  let undo = null, undoT = 0;
  const showUndo = () => {
    const el = $('#un');
    clearTimeout(undoT);
    if (!undo) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="hint" style="display:flex;gap:10px;align-items:center">Строка удалена<button type="button" class="btn sm" data-undo>Отменить</button></div>`;
    undoT = setTimeout(() => { undo = null; showUndo(); }, 5000);
  };
  const changed = () => { save(); drawTable(); drawResult(); };
  const drawParams = () => {
    $('#pr').innerHTML = `<div style="display:flex;flex-direction:column;gap:12px">
      ${segHtml({ k: 'cycle', options: CYCLES }, v)}
      ${segHtml({ k: 'side', options: [['ext', 'Наружный'], ['int', 'Внутренний']] }, v)}
      <div class="mini">${PARAMS.map(([k, l]) => `<label>${l}<input data-p="${k}" inputmode="decimal" value="${esc(v[k])}"></label>`).join('')}</div>
      <div class="hint">N начала и конца контура (P/Q) назначаются автоматически при сквозной нумерации программы.</div>
      <div><button type="button" class="tg ${s.compMode === 'app' ? 'on' : ''}" data-comp>Пересчёт r в приложении (п. 3.4) вместо G41/G42 на стойке</button></div>
      ${s.compMode === 'app' ? `<div class="mini" style="grid-template-columns:repeat(2,minmax(0,1fr))"><label>Радиус r<input data-p="r" inputmode="decimal" value="${esc(v.r)}"></label><label>Вершина T<input data-p="tip" inputmode="numeric" value="${esc(v.tip)}"></label></div>` : ''}</div>`;
  };
  const extraHtml = (x) => {
    let h = '';
    if (x.suggest) h += `<div class="card pad"><div style="font-size:13px;margin-bottom:8px">Контур с карманом. Что выбрать:</div><div class="btns">${x.suggest.map((k) => `<button type="button" class="btn sm pri" data-var="${k}">${k === 'G71II' ? 'Тип II' : 'Огибающая + G73'}</button>`).join('')}</div></div>`;
    if (x.compare) h += `<section class="card pad"><div style="font-size:13px;margin-bottom:6px"><b>Сравнение вариантов</b> (при S1000, F черновая)</div><table class="tbl"><thead><tr><th>Вариант</th><th>Проходов</th><th>Путь, мм</th><th>Время, мин</th><th>Воздух</th><th></th></tr></thead><tbody>${x.compare.map((c) => `<tr><td>${esc(c.title)}</td><td>${c.passes}</td><td>${fmt(c.path, 0)}</td><td>${fmt(c.sec / 60, 1)}</td><td>${fmt(c.airPct, 0)} %</td><td>${c.current ? 'выбран' : `<button type="button" class="btn sm" data-var="${c.id}">Взять</button>`}</td></tr>`).join('')}</tbody></table></section>`;
    if (x.testProgram) h += '<div class="card pad"><div style="font-size:13px;margin-bottom:8px">Тест типа II на стойке: прошла с проходами в карман — тип II есть; авария PS0064 — нет.</div><button type="button" class="btn sm" data-copytest>Копировать тест</button></div>';
    return h;
  };
  const setCycle = (k) => {
    if (k === 'G71II' && v.cycle !== 'G71II') v.w = '0';
    v.cycle = k;
    const chip = root.querySelector('.top .chip');
    if (chip) chip.textContent = cycleChip(k);
    save(); drawParams(); drawResult();
  };
  const drawResult = () => {
    try { r = calcContour(v, s); } catch (e) { r = { err: e.message }; }
    root.querySelectorAll('[data-tagcell]').forEach((td) => { td.style.background = (r.badRows || []).includes(+td.dataset.tagcell) ? '#4A3A0F' : ''; td.title = (r.badRows || []).includes(+td.dataset.tagcell) ? 'дуги не на одной окружности' : ''; });
    const ti = root.querySelector('[data-p="tool"]');
    if (ti) { ti.style.background = r.needTool ? '#4A3A0F' : ''; ti.style.outline = r.needTool ? '1px solid #F5A524' : ''; }
    $('#sk').innerHTML = r.sketch ? `<div class="card sketch">${r.sketch}</div>` : '';
    $('#rs').innerHTML = resultsHtml(r) + extraHtml(r) + (r.fixRows ? '<button type="button" class="btn" data-fix style="color:#FF8A8A">Удалить строки</button>' : '') + (r.err ? '' : codeSection(r.code));
  };
  const act = actionHandlers(DEF, ctx, () => ({ r, v }));
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.r !== undefined) {
      const row = v.rows[+t.dataset.r], c = t.dataset.c;
      if (c === 'kind') { row.tag = tagFrom(t.value, tagParts(row.tag).value); save(); drawTable(); drawResult(); return; }
      if (c === 'tagv') row.tag = tagFrom(tagParts(row.tag).kind, t.value);
      else row[c] = t.value;
    } else if (t.dataset.p) v[t.dataset.p] = t.value;
    else return;
    save(); drawResult();
  });
  // текущая ячейка — сюда экран «Допуски ISO» подставляет размер кнопкой «В контур»
  root.addEventListener('focusin', (e) => { const t = e.target; if (t.dataset && t.dataset.r !== undefined) store.save('cell', { r: +t.dataset.r, c: t.dataset.c }); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg],[data-add],[data-addsph],[data-row],[data-undo],[data-fix],[data-var],[data-copytest],[data-comp],[data-act]');
    if (!b) return;
    if (b.dataset.seg === 'cycle') setCycle(b.dataset.v);
    else if (b.dataset.var) setCycle(b.dataset.var);
    else if (b.dataset.copytest !== undefined) { try { navigator.clipboard.writeText(r.testProgram || ''); toast('Тест скопирован'); } catch { toast('Не удалось скопировать'); } }
    else if (b.dataset.seg) { v[b.dataset.seg] = b.dataset.v; save(); drawParams(); drawResult(); }
    else if (b.dataset.add !== undefined) { const last = v.rows[v.rows.length - 1]; v.rows.push({ d: last ? last.d : '', z: last ? last.z : '', tag: '' }); save(); drawTable(); drawResult(); }
    else if (b.dataset.addsph !== undefined) { v.rows.push({ kind: 'sphere', D: '30', z: '0', dn: '20', rr: '10' }); save(); drawTable(); drawResult(); }
    else if (b.dataset.row) {
      const i = +b.dataset.i, k = b.dataset.row;
      if (k === 'rm') { undo = v.rows.map((x) => ({ ...x })); v.rows = removeRow(v.rows, i); showUndo(); }
      else v.rows = k === 'up' ? moveRow(v.rows, i, -1) : k === 'down' ? moveRow(v.rows, i, 1) : insertRow(v.rows, i, k === 'ia' ? 'above' : 'below');
      changed();
    }
    else if (b.dataset.undo !== undefined) { if (undo) { v.rows = undo; undo = null; showUndo(); changed(); } }
    else if (b.dataset.fix !== undefined) { undo = v.rows.map((x) => ({ ...x })); v.rows = v.rows.filter((_, k) => !(r.fixRows || []).includes(k)); showUndo(); changed(); }
    else if (b.dataset.comp !== undefined) { s.compMode = s.compMode === 'app' ? 'cnc' : 'app'; store.setSettings({ compMode: s.compMode }); drawParams(); drawResult(); }
    else if (b.dataset.act) act(b.dataset.act);
  });
  drawTable(); drawParams(); drawResult();
  void parseValues;
}
export default { id: ID, render };
