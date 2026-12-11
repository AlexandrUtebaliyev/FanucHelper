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

// Число проходов G73: (перепад радиусов + припуск) / Δd — как в roughingLines
export const g73Passes = ({ blank, minD, u = 0, dd }) => Math.max(1, Math.ceil((Math.abs(blank - minD) / 2 + Math.abs(u) / 2) / dd));

// Путь резания и время (мин) при подаче f мм/об и оборотах rpm.
// Вариант с разбивкой: цилиндр точится G71 (проходы вдоль цилиндра), G73 остаётся только на участке до цилиндра.
export function estimateSplit({ segs, cyl, blank, minD, u = 0, dd, f, rpm = 1000 }) {
  const L = contourLength(segs);
  const n73 = g73Passes({ blank, minD, u, dd });
  const g73 = { passes: n73, path: n73 * L };
  const n71 = Math.max(1, Math.ceil((blank - cyl.d) / 2 / dd));
  const split = { passes71: n71, passes73: n73, path: n71 * cyl.len + n73 * Math.max(L - cyl.len, 0) };
  const min = (path) => (f > 0 && rpm > 0 ? path / (f * rpm) : null);
  g73.min = min(g73.path);
  split.min = min(split.path);
  return { g73, split, contourLen: L };
}
