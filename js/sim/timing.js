// Время обработки (п. 13.5) с учётом G96/G50. Чистые функции, без DOM. Время в секундах.
import { arcPoints, rad } from '../core/geometry.js';

// Обороты в точке с диаметром d: G97 — S кадра; G96 — 1000·Vc/(π·D), не больше G50 S (иначе предел оборотов из настроек)
export function spindleRpm(m, d, { spindleMax = 3000 } = {}) {
  if (m.spindle !== 'G96') return m.s;
  const raw = d > 1e-9 ? (1000 * m.s) / (Math.PI * d) : Infinity;
  return Math.min(raw, m.g50 ?? spindleMax);
}

function pathPoints(m, h) {
  const a = { x: m.from.z, y: m.from.x / 2 }, b = { x: m.to.z, y: m.to.x / 2 };
  if ((m.type === 'G02' || m.type === 'G03') && m.center) {
    const R = m.radius || Math.hypot(a.x - m.center.z, a.y - m.center.x / 2);
    const n = Math.max(2, Math.ceil((Math.abs(m.sweep || 90) * rad(1) * R) / h));
    return arcPoints(a, b, { x: m.center.z, y: m.center.x / 2 }, m.ccw, n);
  }
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / h));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
}

// opts.rapid = { x, z } мм/мин (X — в единицах программы, по диаметру); без неё G00 не считается
export function moveTime(m, opts = {}) {
  if (m.type === 'G00') {
    const r = opts.rapid;
    if (!r || !(r.x > 0) || !(r.z > 0)) return { sec: 0, note: 'ускоренные подачи не заданы в паспорте станка — время G00 не учтено' };
    return { sec: 60 * Math.max(Math.abs(m.to.x - m.from.x) / r.x, Math.abs(m.to.z - m.from.z) / r.z) };
  }
  if (!(m.f > 0)) return { sec: 0, note: 'нет подачи F' };
  const pts = pathPoints(m, 0.5);
  let sec = 0;
  for (let k = 1; k < pts.length; k++) {
    const seg = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    if (m.feedMode === 'G98') { sec += (seg / m.f) * 60; continue; }
    const S = spindleRpm(m, pts[k].y + pts[k - 1].y, opts);
    if (!(S > 0)) return { sec: 0, note: 'нет оборотов S' };
    sec += (seg / (m.f * S)) * 60;
  }
  return { sec };
}
