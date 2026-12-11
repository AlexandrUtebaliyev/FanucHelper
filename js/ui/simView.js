// Симуляция по проходам (п. 13.2, 13.4, 13.6): canvas с растром заготовки + SVG-слой траекторий. Математика — в js\sim\.
import { topHtml, navHtml } from './kit.js';
import { esc } from './highlight.js';
import { arcPoints } from '../core/geometry.js';
import { parseGcode } from '../gcode/parse.js';
import { expandProgram } from '../sim/expand.js';
import { simulate, zIndex } from '../sim/stock.js';
import { summarize, passTable } from '../sim/summary.js';
import { makePlayer, roughPasses, overlayPasses, SIM_LABEL } from '../sim/player.js';
import { toolFromLibrary, gougeFromProgram, placementAt, centerLine } from '../sim/insert.js';
import * as store from '../store.js';

const W = 350, H = 300, K = 2; // viewBox и множитель разрешения canvas
const COL = { rough: '#F5A524', finish: '#ECEFF3', rapid: '#6FB3FF', retract: '#6FB3FF', feed: '#C7CED8' };
const SPEEDS = [1, 2, 5, 10, 20, 50, 0];
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const pathOf = (m) => {
  const a = { x: m.from.z, y: m.from.x / 2 }, b = { x: m.to.z, y: m.to.x / 2 };
  if ((m.type === 'G02' || m.type === 'G03') && m.center) return arcPoints(a, b, { x: m.center.z, y: m.center.x / 2 }, m.ccw, 28);
  return [a, b];
};

export function render(root, ctx) {
  const s = ctx.settings;
  const saved = store.load('bp', null);
  root.innerHTML = `${topHtml('Симуляция', 'ZX · 0i-TF', 'gray', '#/backplot')}<div class="page" id="pg"></div>${navHtml('#/')}`;
  const pg = root.querySelector('#pg');
  if (!saved || !saved.lines || !saved.lines.length || saved.profile === 'MF') {
    pg.innerHTML = '<div class="note info">Нет токарной программы. Откройте экран кнопкой «Симуляция по проходам» в «Проверке траектории».</div>';
    return;
  }
  const parsed = parseGcode(saved.lines.join('\n'), { profile: 'TF', holder: s.holder });
  const exp = expandProgram(parsed, { stock: saved.stock || null });
  const notes = [...exp.notes];
  let stockOpt = saved.stock && saved.stock.d ? saved.stock : null;
  if (!stockOpt && exp.passes.length && exp.passes[0].moves.length) { stockOpt = { d: exp.passes[0].moves[0].from.x, zFace: 0 }; notes.push(`Ø заготовки не задан — взят X точки старта цикла (Ø${f1(stockOpt.d)}).`); }
  const step = Number(s.simStep) > 0 ? Number(s.simStep) : 0.05;
  const rapid = Number(s.rapidX) > 0 && Number(s.rapidZ) > 0 ? { x: Number(s.rapidX), z: Number(s.rapidZ) } : null;
  const sim = stockOpt ? simulate(exp, { stock: stockOpt, step }) : null;
  const sum = sim ? summarize(sim, exp, { rapid, spindleMax: Number(s.spindleMax) || 3000 }) : null;
  const table = sum ? passTable(exp, sum) : [];
  const pl = makePlayer(exp);
  const rough = roughPasses(exp);
  const st = { k: 0, speed: 1, pause: true, timer: null, full: false, ins: false, cen: false };
  // п. 13.3: инструмент берётся из библиотеки по T текущего хода; зарезы считаются один раз на инструмент
  const holderW = Number(s.holderW) > 0 ? Number(s.holderW) : 25;
  const finT = (exp.moves.find((x) => x.kind === 'finish') || {}).tool;
  const toolNow = () => { const m = exp.moves[pl.cur]; return toolFromLibrary(s.tools, m && m.tool !== null && m.tool !== undefined ? m.tool : finT); };
  let gouge = null;
  const gougeOf = (tool) => { if (!gouge || gouge.key !== tool.t) gouge = { key: tool.t, res: gougeFromProgram(exp, tool, { holderW }) }; return gouge.res; };
  // категории ходов для раскраски растра
  const lastRough = exp.moves.reduce((a, m, i) => (m.kind === 'rough' ? i : a), -1);

  const z0 = sim ? sim.stock.zLo : Math.min(...exp.moves.map((m) => Math.min(m.from.z, m.to.z)));
  const z1 = sim ? sim.stock.zFace : 0;
  const rMax = Math.max(sim ? sim.stock.R0 : 0, ...exp.moves.map((m) => Math.max(m.from.x, m.to.x) / 2));
  const viewOf = () => {
    const hh = st.full ? 2 * rMax : rMax;
    const sc = Math.min((W - 40) / Math.max(z1 - z0, 1e-3), (H - 40) / Math.max(hh, 1e-3));
    return { sc, yAxis: st.full ? H / 2 : H - 20 };
  };
  const X = (p, v) => (20 + (p.x - z0) * v.sc).toFixed(1);
  const Y = (p, v) => (v.yAxis - p.y * v.sc).toFixed(1);
  const poly = (ps, v) => ps.map((p, i) => (i ? 'L' : 'M') + X(p, v) + ' ' + Y(p, v)).join(' ');
  const airOnly = (m, i) => sum && m.kind !== 'rapid' && m.kind !== 'retract' && sum.perMove[i] && sum.perMove[i].len > 0 && sum.perMove[i].air >= sum.perMove[i].len - 1e-6;

  const line = (m, op, v, w, i) => {
    const air = airOnly(m, i);
    const col = air ? '#6FB3FF' : COL[m.kind];
    const dash = air || m.kind === 'rapid' || m.kind === 'retract' ? ' stroke-dasharray="6 4"' : '';
    return `<path d="${poly(pathOf(m), v)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${dash} opacity="${op}"/>`;
  };
  const svgInner = () => {
    const v = viewOf();
    let g = `<line x1="0" y1="${v.yAxis}" x2="${W}" y2="${v.yAxis}" stroke="#3A414B" stroke-dasharray="8 4 2 4"/>`;
    let body = '';
    if (st.k > 0) {
      for (const p of overlayPasses(exp, st.k)) for (const m of p.moves) if (m.kind === 'rough') body += line(m, 0.55, v, 1.5, exp.moves.indexOf(m));
    } else {
      const curPass = exp.moves[pl.cur] && exp.moves[pl.cur].passId;
      exp.moves.forEach((m, i) => { if (i <= pl.cur) body += line(m, m.passId !== null && m.passId === curPass ? 1 : 0.3, v, 2, i); });
      const m = exp.moves[pl.cur];
      if (m) body += `<circle cx="${X({ x: m.to.z }, v)}" cy="${Y({ y: m.to.x / 2 }, v)}" r="7" fill="none" stroke="#FF7AB6" stroke-width="2"/>`;
    }
    const tl = st.ins || st.cen ? toolNow() : null;
    if (tl && st.cen) for (const ln of centerLine(exp, tl)) body += `<path d="${poly(ln, v)}" fill="none" stroke="#5FD3D3" stroke-width="0.8" opacity="0.9"/>`;
    if (tl && st.ins) {
      const pm = st.k === 0 && exp.moves[pl.cur] ? placementAt(tl, exp.moves[pl.cur], { holderW }) : null;
      if (pm) body += `<path d="${poly(pm.holder, v)}Z" fill="#9AA4B1" fill-opacity="0.18" stroke="#9AA4B1" stroke-width="1"/><path d="${poly(pm.insert, v)}Z" fill="#6FB3FF" fill-opacity="0.35" stroke="#6FB3FF" stroke-width="1.2"/>`;
      for (const h of gougeOf(tl).hits) body += `<circle cx="${X({ x: h.z }, v)}" cy="${Y({ y: h.r }, v)}" r="3" fill="#FF5A5A" fill-opacity="0.85"/>`;
    }
    g += body;
    if (st.full) g += `<g transform="translate(0 ${2 * v.yAxis}) scale(1 -1)">${body}</g>`;
    return g;
  };

  const paint = () => {
    const cv = pg.querySelector('canvas');
    if (!cv || !sim) return;
    const c = cv.getContext('2d');
    const w = W * K, h = H * K, img = c.createImageData(w, h), d = img.data;
    const v = viewOf(), S = sim.stock;
    const cur = st.k > 0 ? -1 : pl.cur;
    const curPass = exp.moves[cur] ? exp.moves[cur].passId : null;
    const showGreen = cur >= lastRough && lastRough >= 0;
    const paintCell = (o, val) => {
      let rgba = null;
      if (val === 1) rgba = [44, 50, 58, 255];
      else if (val >= 2) {
        const mi = val - 2, mv = exp.moves[mi];
        if (mi > cur) rgba = showGreen && mv.kind === 'finish' ? [95, 208, 138, 255] : [44, 50, 58, 255];
        else if (mv.passId !== null && mv.passId === curPass) rgba = [245, 165, 36, 190];
      }
      if (rgba) { d[o] = rgba[0]; d[o + 1] = rgba[1]; d[o + 2] = rgba[2]; d[o + 3] = rgba[3]; }
    };
    for (let py = 0; py < h; py++) {
      let r = (v.yAxis - py / K) / v.sc;
      if (r < 0) { if (!st.full) continue; r = -r; }
      const ir = Math.floor(r / S.step);
      if (ir >= S.nr) continue;
      for (let px = 0; px < w; px++) {
        const z = z0 + (px / K - 20) / v.sc;
        if (z < S.zLo || z >= S.zFace) continue;
        paintCell((py * w + px) * 4, S.cells[zIndex(S, z) * S.nr + ir]);
      }
    }
    c.putImageData(img, 0, 0);
  };
  const paintSvg = () => { const sv = pg.querySelector('svg'); if (sv) sv.innerHTML = svgInner(); };
  const refresh = () => { paint(); paintSvg(); };

  const draw = () => {
    const m = exp.moves[pl.cur];
    const tot = sum ? sum.workSec + sum.rapidSec : 0;
    pg.innerHTML = `<div class="note warn"><b>${SIM_LABEL(!!s.simVerified)}</b><div style="font-size:12px">Отводы и подходы между проходами взяты из описания цикла, а не со станка. Флаг «сверено» ставится в настройках вручную.</div></div>
    ${sum ? `<div class="note ${sum.hint ? 'warn' : 'ok'}"><div><b>Проходов: ${sum.passes}, по воздуху: ${f1(sum.airPathPct)} % пути / ${f1(sum.airTimePct)} % времени</b><div style="font-size:12px">Время резания ${mmss(sum.workSec)}${rapid ? `, с ускоренными ${mmss(tot)}` : ''}. ${sum.notes.map(esc).join('. ')}</div>${sum.hint ? `<div style="margin-top:4px">${esc(sum.hint)}</div>` : ''}</div></div>` : ''}
    <div class="card bp" style="position:relative;aspect-ratio:${W}/${H}"><canvas width="${W * K}" height="${H * K}" style="position:absolute;inset:0;width:100%;height:100%;background:#0E1013" aria-label="Заготовка"></canvas><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Симуляция по проходам" style="position:absolute;inset:0;width:100%;height:100%"></svg></div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:#C7CED8"><span style="color:#F5A524">━ черновой</span><span style="color:#ECEFF3">━ чистовой</span><span style="color:#6FB3FF">┄ подход / отвод / по воздуху</span><span style="color:#5FD08A">▮ остаток под G70</span></div>
    ${rough.length ? `<label style="display:flex;flex-direction:column;gap:4px;font-size:13px"><span id="kl">Показать проходы 1…${st.k || 'k'} из ${rough.length}${st.k ? '' : ' (0 — выкл.)'}</span><input type="range" min="0" max="${rough.length}" value="${st.k}" id="kk" aria-label="Показать проходы 1…k"></label>` : ''}
    <div style="display:flex;align-items:center;gap:8px"><button class="ib" data-n="first" aria-label="В начало">⏮</button><button class="ib" data-n="prev" aria-label="Назад">‹</button>
      <div style="flex:1;text-align:center"><div style="font:700 18px var(--mono)">${pl.cur + 1} / ${exp.moves.length}</div><div style="font-size:11px;color:#9AA4B1">${m && m.pass !== null ? `${m.cycle} · проход ${m.pass} · ${m.kind}` : 'кадр вне цикла'}</div></div>
      <button class="ib pri" data-n="next" aria-label="Вперёд">›</button><button class="ib" data-n="play" aria-label="Проиграть">${st.timer ? '⏸' : '▶'}</button></div>
    <div class="tabs"><button class="tg ${pl.mode === 'move' ? 'on' : ''}" data-mode="move">По кадрам</button><button class="tg ${pl.mode === 'pass' ? 'on' : ''}" data-mode="pass">По проходам</button>
      <button class="tg ${st.pause ? 'on' : ''}" data-pause>Пауза на проходе</button><button class="tg ${st.full ? 'on' : ''}" data-full>Полный силуэт</button><button class="tg ${st.ins ? 'on' : ''}" data-ins>Пластина и державка</button><button class="tg ${st.cen ? 'on' : ''}" data-cen>Центр радиуса</button>
      <select id="spd" aria-label="Скорость">${SPEEDS.map((x) => `<option value="${x}"${x === st.speed ? ' selected' : ''}>${x ? '×' + x : 'мгновенно'}</option>`).join('')}</select></div>
    ${insNote()}
    ${notes.map((n) => `<div class="note info">${esc(n)}</div>`).join('')}
    <section class="card lst">${exp.passes.map((p, i) => { const t = table[i]; return `<div data-pass="${p.id}" class="${m && m.passId === p.id ? 'on' : ''}"><b>${p.id + 1}</b><span>${p.cycle} · ${p.n} · ${p.kind === 'rough' ? 'черновой' : 'чистовой'} · ${f1(p.moves.length ? passLen(p) : 0)} мм${t ? ` · воздух ${f1(t.airPct)} % · ${mmss(t.sec)}` : ''}</span></div>`; }).join('')}</section>`;
    refresh();
  };
  const passLen = (p) => pl.passList[p.id].len;
  // строка о зарезе пластиной и державкой (п. 13.3); красные точки на эскизе рисует svgInner
  function insNote() {
    if (!st.ins) return '';
    const tl = toolNow();
    if (!tl) return '<div class="note info">Инструмент из программы не найден в библиотеке или в нём нет κr и угла пластины — проверка зарезов не выполнена. Заполните κr и угол в «Настройки → Инструмент».</div>';
    const g = gougeOf(tl);
    if (g.skipped) return '<div class="note info">Нет чистового прохода G70 — готовый контур неизвестен, проверка зарезов не выполнена.</div>';
    if (g.ok) return `<div class="note ok">Зареза нет: пластина ${f1(tl.ang)}°, κr ${f1(tl.kr)}°, r ${f1(tl.r)}, державка ${holderW} мм.</div>`;
    const lines = [...new Set(g.hits.map((h) => h.line))].slice(0, 4);
    return `<div class="note bad"><div><b>Зарез пластиной в кадре ${lines.map((l) => 'строка ' + l).join(', ')}, Z${f1(g.zMax)}…${f1(g.zMin)}</b><div style="font-size:12px">Пластина ${f1(tl.ang)}°, κr ${f1(tl.kr)}°: ${g.hits[0].part === 'holder' ? 'державка' : 'тело пластины'} задевает готовый контур. Нужна пластина с меньшим углом (например 35°) или державка с другим κr.</div></div></div>`;
  }

  const stop = () => { if (st.timer) { clearTimeout(st.timer); st.timer = null; } };
  // реальное время хода (×1) по расчёту п. 13.5, ускорение — делителем; минимум 40 мс, чтобы кадр был виден
  const wait = () => {
    if (st.speed === 0) return 0;
    const sec = pl.mode === 'pass' ? (table[exp.moves[pl.cur].passId] || { sec: 0 }).sec : ((sum && sum.perMove[pl.cur]) || { sec: 0 }).sec;
    return Math.max(40, pl.delay(Math.max(sec, 0.3), st.speed));
  };
  const tick = () => {
    st.timer = null;
    if (pl.cur >= exp.moves.length - 1) { draw(); return; }
    const before = exp.moves[pl.cur].passId;
    pl.step(1);
    if (st.pause && pl.mode === 'move' && exp.moves[pl.cur].passId !== before && exp.moves[pl.cur].passId !== null) { draw(); return; }
    draw();
    st.timer = setTimeout(tick, wait());
  };
  const play = () => {
    stop();
    if (pl.cur >= exp.moves.length - 1) pl.cur = 0;
    if (st.speed === 0) { pl.cur = exp.moves.length - 1; draw(); return; }
    st.timer = setTimeout(tick, wait());
    draw();
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-n],[data-mode],[data-pause],[data-full],[data-ins],[data-cen],[data-pass]');
    if (!b) return;
    if (b.dataset.n === 'first') { stop(); pl.cur = 0; }
    else if (b.dataset.n === 'prev') { stop(); pl.step(-1); }
    else if (b.dataset.n === 'next') { stop(); pl.step(1); }
    else if (b.dataset.n === 'play') { if (st.timer) { stop(); draw(); } else play(); return; }
    else if (b.dataset.mode) pl.mode = b.dataset.mode;
    else if (b.dataset.pause !== undefined) st.pause = !st.pause;
    else if (b.dataset.full !== undefined) st.full = !st.full;
    else if (b.dataset.ins !== undefined) st.ins = !st.ins;
    else if (b.dataset.cen !== undefined) st.cen = !st.cen;
    else if (b.dataset.pass !== undefined) { stop(); st.k = 0; pl.gotoPass(+b.dataset.pass); }
    draw();
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'kk') { st.k = +e.target.value; pg.querySelector('#kl').textContent = `Показать проходы 1…${st.k || 'k'} из ${rough.length}${st.k ? '' : ' (0 — выкл.)'}`; refresh(); }
    else if (e.target.id === 'spd') { st.speed = +e.target.value; if (st.timer) play(); }
  });
  draw();
}
export default { id: 'sim', render };
