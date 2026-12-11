// Подсказка по G73 на длинном цилиндре (п. 12.6): поиск участка и оценка пути/времени до и после разбивки. Чистые функции.
import { dist, arcPoints } from './geometry.js';

// Самый длинный цилиндрический участок (прямая с постоянным радиусом) не короче minLen
export function longCylinder(segs, minLen = 30) {
  let best = null;
  for (const s of segs) {
    if (s.type !== 'line' || Math.abs(s.p.y - s.q.y) > 1e-6 || !(s.p.y > 0)) continue;
    const len = Math.abs(s.p.x - s.q.x);
    if (len >= minLen && (!best || len > best.len)) best = { len, d: 2 * s.p.y, zStart: Math.max(s.p.x, s.q.x), zEnd: Math.min(s.p.x, s.q.x) };
  }
  return best;
}

export function contourLength(segs) {
  let L = 0;
  for (const s of segs) {
    if (s.type === 'arc') { const pts = arcPoints(s.p, s.q, s.c, s.ccw, 360); for (let k = 1; k < pts.length; k++) L += dist(pts[k - 1], pts[k]); }
    else L += dist(s.p, s.q);
  }
  return L;
}
