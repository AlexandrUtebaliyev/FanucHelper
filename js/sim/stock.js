// Съём материала (п. 13.2): растр полупрофиля заготовки в плоскости Z–радиус. Чистые функции, без DOM.
// Модель инструмента на этом этапе — вершина: рабочий ход убирает в колонке Z весь металл выше вершины
// (инструмент подходит сверху). Форма пластины и державки — п. 13.3.
// Ячейка: 0 — материала не было, 1 — металл, v ≥ 2 — снято ходом с индексом v−2.
import { arcPoints } from '../core/geometry.js';

export function createStock({ d, length, zFace = 0, step = 0.05, zMin }) {
  const R0 = d / 2, zLo = zMin ?? zFace - length;
  const nr = Math.max(1, Math.ceil(R0 / step)), nz = Math.max(1, Math.ceil((zFace - zLo) / step));
  const cells = new Uint32Array(nz * nr).fill(1);
  const top = new Int32Array(nz).fill(nr - 1);
  return { step, nr, nz, zLo, zFace, R0, cells, top };
}

export const zIndex = (st, z) => Math.floor((z - st.zLo) / st.step);
export const topRadius = (st, z) => { const i = zIndex(st, z); return i < 0 || i >= st.nz ? 0 : (st.top[i] + 1) * st.step; };

// Точки пути хода в плоскости (z, радиус), шаг не более h
export function samples(m, h) {
  const a = { x: m.from.z, y: m.from.x / 2 }, b = { x: m.to.z, y: m.to.x / 2 };
  if ((m.type === 'G02' || m.type === 'G03') && m.center) {
    const R = m.radius || Math.hypot(a.x - m.center.z, a.y - m.center.x / 2);
    const n = Math.max(2, Math.ceil((Math.abs(m.sweep || 90) * Math.PI * R) / 180 / h));
    return arcPoints(a, b, { x: m.center.z, y: m.center.x / 2 }, m.ccw, n);
  }
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / h));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
}

// Рабочий ход: снимает металл, возвращает { len, air, area } (мм, мм, мм²)
export function sweepMove(st, m, idx) {
  const { step, nr, cells, top } = st;
  const pts = samples(m, step / 2);
  let len = 0, air = 0, removed = 0;
  for (let k = 1; k < pts.length; k++) {
    const seg = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    len += seg;
    const iz = zIndex(st, pts[k].x);
    let n = 0;
    if (iz >= 0 && iz < st.nz) {
      const iCut = Math.max(0, Math.ceil(pts[k].y / step - 0.5));
      for (let i = top[iz]; i >= iCut; i--) { const c = iz * nr + i; if (cells[c] === 1) { cells[c] = idx + 2; n++; } }
      if (iCut - 1 < top[iz]) top[iz] = iCut - 1;
    }
    if (n === 0) air += seg;
    removed += n;
  }
  return { len, air, area: removed * step * step };
}

const WORK = new Set(['rough', 'finish', 'feed']);
// Прогон развёрнутой программы. stopBefore: 'finish' — остановиться перед первым чистовым ходом
export function simulate(exp, { stock, step = 0.05, stopBefore = null } = {}) {
  let zMin = Infinity;
  for (const m of exp.moves) zMin = Math.min(zMin, m.from.z, m.to.z);
  const zFace = stock.zFace ?? 0;
  const st = createStock({ d: stock.d, length: stock.length ?? 0, zFace, step, zMin: stock.length ? zFace - stock.length : zMin - step });
  const stats = [];
  for (let i = 0; i < exp.moves.length; i++) {
    const m = exp.moves[i];
    if (stopBefore && m.kind === stopBefore) break;
    stats.push(WORK.has(m.kind) && m.type !== 'G00' ? sweepMove(st, m, i) : { len: Math.hypot(m.to.z - m.from.z, (m.to.x - m.from.x) / 2), air: 0, area: 0 });
  }
  return { stock: st, stats };
}

// Площадь (мм²), снятая проходом на участке Z
export function removedByPass(sim, exp, passId, { zFrom, zTo }) {
  const { stock: st } = sim;
  const lo = Math.max(0, zIndex(st, Math.min(zFrom, zTo))), hi = Math.min(st.nz - 1, zIndex(st, Math.max(zFrom, zTo)));
  let n = 0;
  for (let iz = lo; iz <= hi; iz++) for (let ir = 0; ir < st.nr; ir++) {
    const v = st.cells[iz * st.nr + ir];
    if (v >= 2 && exp.moves[v - 2].passId === passId) n++;
  }
  return n * st.step * st.step;
}
