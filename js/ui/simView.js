// Симуляция по проходам (п. 13.4): рисует развёрнутые проходы, математика — в js\sim\.
import { topHtml, navHtml } from './kit.js';
import { arcPoints } from '../core/geometry.js';
import { parseGcode } from '../gcode/parse.js';
import { expandProgram } from '../sim/expand.js';
import { makePlayer, roughPasses, overlayPasses, SIM_LABEL } from '../sim/player.js';
import * as store from '../store.js';

const W = 350, H = 300;
const COL = { rough: '#F5A524', finish: '#ECEFF3', rapid: '#6FB3FF', retract: '#6FB3FF', feed: '#C7CED8' };
const SPEEDS = [1, 2, 5, 10, 20, 50, 0];
const BASE = 0.7; // с на шаг при ×1; реальное время по расчёту — после п. 13.5
const f1 = (n) => (Math.round(n * 10) / 10).toString();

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
  const pl = makePlayer(exp);
  const rough = roughPasses(exp);
  const st = { k: 0, speed: 1, pause: true, timer: null, mode: 'move' };
  const pts = exp.moves.flatMap(pathOf);
  if (saved.stock && saved.stock.d) pts.push({ x: 0, y: saved.stock.d / 2 });
  pts.push({ x: 0, y: 0 });
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const sc = Math.min((W - 40) / Math.max(x1 - x0, 1e-3), (H - 40) / Math.max(y1, 1e-3));
  const X = (p) => (20 + (p.x - x0) * sc).toFixed(1);
  const Y = (p) => (H - 20 - p.y * sc).toFixed(1);
  const poly = (ps) => ps.map((p, i) => (i ? 'L' : 'M') + X(p) + ' ' + Y(p)).join(' ');
  const line = (m, op, w = 2) => `<path d="${poly(pathOf(m))}" fill="none" stroke="${COL[m.kind]}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${m.kind === 'rapid' || m.kind === 'retract' ? ' stroke-dasharray="6 4"' : ''} opacity="${op}"/>`;

  const svg = () => {
    let g = `<line x1="0" y1="${Y({ y: 0 })}" x2="${W}" y2="${Y({ y: 0 })}" stroke="#3A414B" stroke-dasharray="8 4 2 4"/>`;
    if (saved.stock && saved.stock.d) {
      const zMin = Math.min(...exp.moves.map((m) => Math.min(m.from.z, m.to.z)));
      g += `<rect x="${X({ x: zMin })}" y="${Y({ y: saved.stock.d / 2 })}" width="${-zMin * sc}" height="${saved.stock.d / 2 * sc}" fill="#1C2026" stroke="#3A414B" stroke-dasharray="3 3"/>`;
    }
    if (st.k > 0) {
      for (const p of overlayPasses(exp, st.k)) for (const m of p.moves) if (m.kind === 'rough') g += line(m, 0.55, 1.5);
    } else {
      exp.moves.forEach((m, i) => { if (i <= pl.cur) g += line(m, m.passId !== null && exp.moves[pl.cur].passId === m.passId ? 1 : 0.35); });
      const m = exp.moves[pl.cur];
      if (m) g += `<circle cx="${X({ x: m.to.z, y: m.to.x / 2 })}" cy="${Y({ x: m.to.z, y: m.to.x / 2 })}" r="7" fill="none" stroke="#FF7AB6" stroke-width="2"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Симуляция по проходам" style="background:#0E1013;width:100%">${g}</svg>`;
  };

  const draw = () => {
    const m = exp.moves[pl.cur];
    pg.innerHTML = `<div class="note warn"><b>${SIM_LABEL(!!s.simVerified)}</b><div style="font-size:12px">Отводы и подходы между проходами взяты из описания цикла, а не со станка. Флаг «сверено» ставится в настройках вручную.</div></div>
    <div class="card bp">${svg()}</div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:#C7CED8"><span style="color:#F5A524">━ черновой</span><span style="color:#ECEFF3">━ чистовой</span><span style="color:#6FB3FF">┄ подход / отвод</span></div>
    ${rough.length ? `<label style="display:flex;flex-direction:column;gap:4px;font-size:13px">Показать проходы 1…${st.k || 'k'} из ${rough.length}${st.k ? '' : ' (0 — выкл.)'}<input type="range" min="0" max="${rough.length}" value="${st.k}" id="kk" aria-label="Показать проходы 1…k"></label>` : ''}
    <div style="display:flex;align-items:center;gap:8px"><button class="ib" data-n="first" aria-label="В начало">⏮</button><button class="ib" data-n="prev" aria-label="Назад">‹</button>
      <div style="flex:1;text-align:center"><div style="font:700 18px var(--mono)">${pl.cur + 1} / ${exp.moves.length}</div><div style="font-size:11px;color:#9AA4B1">${m && m.pass !== null ? `${m.cycle} · проход ${m.pass} · ${m.kind}` : 'кадр вне цикла'}</div></div>
      <button class="ib pri" data-n="next" aria-label="Вперёд">›</button><button class="ib" data-n="play" aria-label="Проиграть">${st.timer ? '⏸' : '▶'}</button></div>
    <div class="tabs"><button class="tg ${pl.mode === 'move' ? 'on' : ''}" data-mode="move">По кадрам</button><button class="tg ${pl.mode === 'pass' ? 'on' : ''}" data-mode="pass">По проходам</button>
      <button class="tg ${st.pause ? 'on' : ''}" data-pause>Пауза на проходе</button>
      <select id="spd" aria-label="Скорость">${SPEEDS.map((v) => `<option value="${v}"${v === st.speed ? ' selected' : ''}>${v ? '×' + v : 'мгновенно'}</option>`).join('')}</select></div>
    ${exp.notes.map((n) => `<div class="note info">${n}</div>`).join('')}
    <section class="card lst">${pl.passList.map((p) => `<div data-pass="${p.id}" class="${m && m.passId === p.id ? 'on' : ''}"><b>${p.id + 1}</b><span>${p.cycle} · ${p.n} · ${p.kind === 'rough' ? 'черновой' : 'чистовой'} · ${f1(p.len)} мм · воздух — · время —</span></div>`).join('')}</section>`;
  };
  const stop = () => { if (st.timer) { clearInterval(st.timer); st.timer = null; } };
  const tick = () => {
    const before = exp.moves[pl.cur] && exp.moves[pl.cur].passId;
    if (pl.cur >= exp.moves.length - 1) { stop(); draw(); return; }
    pl.step(1);
    if (st.pause && pl.mode === 'move' && exp.moves[pl.cur].passId !== before) { stop(); }
    draw();
  };
  const play = () => {
    stop();
    if (pl.cur >= exp.moves.length - 1) pl.cur = 0;
    const d = pl.delay(BASE, st.speed);
    if (d === 0) { pl.cur = exp.moves.length - 1; draw(); return; }
    st.timer = setInterval(tick, d);
    draw();
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-n],[data-mode],[data-pause],[data-pass]');
    if (!b) return;
    if (b.dataset.n === 'first') { stop(); pl.cur = 0; }
    else if (b.dataset.n === 'prev') { stop(); pl.step(-1); }
    else if (b.dataset.n === 'next') { stop(); pl.step(1); }
    else if (b.dataset.n === 'play') { if (st.timer) { stop(); draw(); } else play(); return; }
    else if (b.dataset.mode) pl.mode = b.dataset.mode;
    else if (b.dataset.pause !== undefined) st.pause = !st.pause;
    else if (b.dataset.pass !== undefined) { stop(); st.k = 0; pl.gotoPass(+b.dataset.pass); }
    draw();
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'kk') { st.k = +e.target.value; pg.querySelector('.card.bp').innerHTML = svg(); pg.querySelector('label').firstChild.textContent = `Показать проходы 1…${st.k || 'k'} из ${rough.length}${st.k ? '' : ' (0 — выкл.)'}`; }
    else if (e.target.id === 'spd') { st.speed = +e.target.value; if (st.timer) play(); }
  });
  draw();
}
export default { id: 'sim', render };
