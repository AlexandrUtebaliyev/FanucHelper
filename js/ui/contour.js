// Конструктор контура → G71 / G70 / G72 / G73 (п. 3.6)
import { topHtml, navHtml, codeSection, resultsHtml, actionHandlers, segHtml, parseValues, nn } from './kit.js';
import { esc } from './highlight.js';
import { parseNum, fmt } from '../gcode/format.js';
import { roughingLines } from '../gcode/cycles.js';
import { buildContour, checkMonotonic, reverseSegs } from '../core/contour.js';
import { longCylinder, estimateSplit } from '../core/g73hint.js';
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

export const cycleChip = (c) => (c === 'G73' ? 'G73' : c + ' · тип I');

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
  let cycle = v.cycle;
  if (ex.sphere && cycle !== 'G73') { cycle = 'G73'; out.warn.push('Сфера: за экватором профиль не монотонный, цикл автоматически переключён на G73.'); }
  const mism = mismatchedArcs(built.segs);
  for (const m of mism) {
    const a = ex.map[built.segs[m.i].row], b = ex.map[built.segs[m.j].row];
    out.badRows.push(a, b);
    out.warn.push(`Строки ${a + 1} и ${b + 1}: дуги не на одной окружности (R${fmt(m.R, 3)}, центры разные)`);
  }
  out.badRows = [...new Set(out.badRows)];
  const stockR = nn(P('blank')) ? P('blank') / 2 : null;
  out.sketch = profileSketch(built.segs, { stockR, pts: rows.map((r) => ({ x: r.z, y: r.d / 2 })) });
  const mono = checkMonotonic(cycle === 'G72' ? reverseSegs(built.segs) : built.segs, { mode: cycle === 'G72' ? 'G72' : 'G71', side: v.side });
  if (cycle !== 'G73') {
    if (mono.ok) out.ok.push(`Профиль монотонный — подходит для ${cycle} тип I`);
    else out.warn.push(`${mono.issues[0].text}. Выберите G73 — для карманов G71/G72 не подходят.`);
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
    const g = roughingLines({
      gsys: s.gsys, dec: s.decimals, holder: s.holder, rows, cycle, side: v.side, dd: P('dd'), e: P('e'), u: P('u'), w: P('w'),
      fRough: P('fr'), fFinish: P('ff'), blank: P('blank'), ns: 10, nf: 60, zApproach: nn(P('zApp')) ? P('zApp') : 2, transform, compG: cncComp,
    });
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
    const cyl = cycle === 'G73' && v.side !== 'int' ? longCylinder(built.segs) : null;
    if (cyl && P('blank') > cyl.d && P('dd') > 0) {
      const minD = Math.min(...rows.map((r) => r.d));
      const est = estimateSplit({ segs: built.segs, cyl, blank: P('blank'), minD, u: P('u'), dd: P('dd'), f: P('fr'), rpm: 1000 });
      const can = cyl.d >= Math.max(...rows.map((r) => r.d)) - 1e-9;
      const mn = (x) => (x == null ? '—' : fmt(x, 1));
      out.warn.push(`G73 повторит профиль эквидистантами, много проходов пойдёт по воздуху (цилиндр Ø${fmt(cyl.d, 3)} на ${fmt(cyl.len, 1)} мм). Быстрее сначала проточить цилиндр G71/G90, а G73 оставить для участка с карманом. Оценка при S1000: G73 по всему контуру — ${est.g73.passes} проходов, путь ${fmt(est.g73.path, 0)} мм, ≈ ${mn(est.g73.min)} мин; G71 по цилиндру (${est.split.passes71} пр.) + G73 до цилиндра (${est.split.passes73} пр.), путь ${fmt(est.split.path, 0)} мм, ≈ ${mn(est.split.min)} мин.${can ? '' : ' Цилиндр не самый большой по Ø — разбейте вручную.'}`);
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
      ${segHtml({ k: 'cycle', options: [['G71', 'G71'], ['G72', 'G72 (торец)'], ['G73', 'G73']] }, v)}
      ${segHtml({ k: 'side', options: [['ext', 'Наружный'], ['int', 'Внутренний']] }, v)}
      <div class="mini">${PARAMS.map(([k, l]) => `<label>${l}<input data-p="${k}" inputmode="decimal" value="${esc(v[k])}"></label>`).join('')}</div>
      <div class="hint">N начала и конца контура (P/Q) назначаются автоматически при сквозной нумерации программы.</div>
      <div><button type="button" class="tg ${s.compMode === 'app' ? 'on' : ''}" data-comp>Пересчёт r в приложении (п. 3.4) вместо G41/G42 на стойке</button></div>
      ${s.compMode === 'app' ? `<div class="mini" style="grid-template-columns:repeat(2,minmax(0,1fr))"><label>Радиус r<input data-p="r" inputmode="decimal" value="${esc(v.r)}"></label><label>Вершина T<input data-p="tip" inputmode="numeric" value="${esc(v.tip)}"></label></div>` : ''}</div>`;
  };
  const drawResult = () => {
    try { r = calcContour(v, s); } catch (e) { r = { err: e.message }; }
    root.querySelectorAll('[data-tagcell]').forEach((td) => { td.style.background = (r.badRows || []).includes(+td.dataset.tagcell) ? '#4A3A0F' : ''; td.title = (r.badRows || []).includes(+td.dataset.tagcell) ? 'дуги не на одной окружности' : ''; });
    const ti = root.querySelector('[data-p="tool"]');
    if (ti) { ti.style.background = r.needTool ? '#4A3A0F' : ''; ti.style.outline = r.needTool ? '1px solid #F5A524' : ''; }
    $('#sk').innerHTML = r.sketch ? `<div class="card sketch">${r.sketch}</div>` : '';
    $('#rs').innerHTML = resultsHtml(r) + (r.fixRows ? '<button type="button" class="btn" data-fix style="color:#FF8A8A">Удалить строки</button>' : '') + (r.err ? '' : codeSection(r.code));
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
    const b = e.target.closest('[data-seg],[data-add],[data-addsph],[data-row],[data-undo],[data-fix],[data-comp],[data-act]');
    if (!b) return;
    if (b.dataset.seg) { v[b.dataset.seg] = b.dataset.v; if (b.dataset.seg === 'cycle') { const c = root.querySelector('.top .chip'); if (c) c.textContent = cycleChip(v.cycle); } save(); drawParams(); drawResult(); }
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
