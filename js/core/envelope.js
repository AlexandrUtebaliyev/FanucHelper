// Огибающая контура и карманы (п. 7 правок): профиль, который G71 тип I может проточить без заходов в карман,
// и участки-карманы, оставшиеся для G73. Контур — сегменты buildContour (x = Z, y = радиус), от торца к патрону.
import { angleOf, arcSweep, circleLine } from './geometry.js';

const TAU = 2 * Math.PI;
const TOL = 1e-6;

const arcAt = (s, a) => { const R = Math.hypot(s.p.x - s.c.x, s.p.y - s.c.y); return { x: s.c.x + R * Math.cos(a), y: s.c.y + R * Math.sin(a) }; };
// угол от начала дуги до направления e (рад, по ходу дуги), (0, 2π)
const delta = (s, e) => { const dir = s.ccw ? 1 : -1; return (((dir * (e - angleOf(s.c, s.p))) % TAU) + TAU) % TAU; };

// Дуга и сегмент делятся так, чтобы на каждом куске радиус был монотонным
function monotonePieces(s) {
  if (s.type !== 'arc') return [s];
  const sw = arcSweep(s.p, s.q, s.c, s.ccw), dir = s.ccw ? 1 : -1, a0 = angleOf(s.c, s.p);
  const cuts = [Math.PI / 2, -Math.PI / 2].map((e) => delta(s, e)).filter((d) => d > 1e-9 && d < sw - 1e-9).sort((a, b) => a - b);
  const pts = [s.p, ...cuts.map((d) => arcAt(s, a0 + dir * d)), s.q];
  return pts.slice(1).map((q, i) => ({ type: 'arc', p: pts[i], q, c: s.c, ccw: s.ccw }));
}

// Точка пересечения монотонного по y куска с уровнем y = level
function crossAt(s, level) {
  if (s.type === 'line') return { x: s.p.x + ((level - s.p.y) / (s.q.y - s.p.y)) * (s.q.x - s.p.x), y: level };
  const R = Math.hypot(s.p.x - s.c.x, s.p.y - s.c.y), sw = arcSweep(s.p, s.q, s.c, s.ccw);
  for (const pt of circleLine(s.c, R, { x: 0, y: level }, { x: 1, y: 0 })) {
    const d = delta(s, angleOf(s.c, pt));
    if (d > 1e-9 && d < sw - 1e-9) return { x: pt.x, y: level };
  }
  return null;
}

const cut = (s, pt) => [{ ...s, q: pt }, { ...s, p: pt }];

// → { env: сегменты огибающей, pockets: [{ segs, pa, pb, rTop, rBottom }] }
export function splitEnvelope(segs) {
  const queue = segs.flatMap(monotonePieces);
  if (!queue.length) return { env: [], pockets: [] };
  let M = queue[0].p.y;
  const items = [];
  while (queue.length) {
    const s = queue.shift();
    const lo = Math.min(s.p.y, s.q.y), hi = Math.max(s.p.y, s.q.y);
    if (lo >= M - TOL) { items.push({ env: true, s }); M = Math.max(M, hi); }
    else if (hi <= M + TOL) items.push({ env: false, s, M });
    else {
      const x = crossAt(s, M);
      if (!x) { items.push({ env: false, s, M }); continue; }
      queue.unshift(...cut(s, x));
    }
  }
  const env = [], pockets = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].env) { env.push(items[i].s); continue; }
    let j = i;
    while (j + 1 < items.length && !items[j + 1].env) j++;
    const group = items.slice(i, j + 1).map((x) => x.s);
    const level = items[i].M, pa = { x: group[0].p.x, y: level };
    const last = group[group.length - 1].q;
    const pb = j + 1 < items.length ? { x: items[j + 1].s.p.x, y: level } : { x: last.x, y: level };
    if (Math.abs(pb.x - pa.x) > TOL) env.push({ type: 'line', p: pa, q: pb });
    pockets.push({ segs: group, pa, pb, rTop: level, rBottom: Math.min(...group.flatMap((g) => [g.p.y, g.q.y])) });
    i = j;
  }
  return { env, pockets };
}
