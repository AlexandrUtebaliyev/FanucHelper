// Пластина и державка (п. 13.3): форма из библиотеки инструментов и геометрическая проверка зарезов. Чистые функции, без DOM.
// Плоскость полупрофиля: x = Z, y = радиус. Инструмент стоит снаружи детали (y больше профиля), корпус — со стороны +Z и вверх от острия,
// как у правого проходного резца, идущего к патрону. Передняя кромка идёт под углом 180° − κr от +Z, задняя — на угол пластины ниже.
import { arcPoints } from '../core/geometry.js';
import { normalizeTool } from '../core/tools.js';

const DEG = Math.PI / 180;
export const INSERT_ANGLE = { C: 80, D: 55, V: 35, T: 60, W: 80 };
const EDGE_LEN = 12; // условная длина кромки пластины, мм
const NOSE_STEPS = 24;
const TOL = 0.02; // глубина вхождения контура в корпус, меньше которой считается касанием (скругление вершины, шаг выборки)

const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

// Данные инструмента из библиотеки по слову T программы: T0101 → инструмент 1. null, если нет κr или угла пластины
export function toolFromLibrary(tools, T) {
  if (!Array.isArray(tools) || T === null || T === undefined) return null;
  const n = Number(T);
  const keys = [n, Math.floor(n / 100)];
  const raw = tools.find((x) => keys.includes(parseInt(x.t, 10)));
  if (!raw) return null;
  const t = normalizeTool(raw);
  if (t.kr === null || (t.shape !== 'R' && t.ang === null)) return null;
  return { t: t.t, name: t.name, kr: t.kr, ang: t.ang ?? 0, r: t.r ?? 0, tip: t.tip, shape: t.shape || undefined, holderW: t.holderW > 0 ? t.holderW : undefined };
}

export function polyArea(pts) {
  let a = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; });
  return Math.abs(a) / 2;
}

// направления кромок и острие в системе координат пластины
function frame(tool, c) {
  const a1 = (180 - tool.kr) * DEG, a2 = a1 - tool.ang * DEG, r = tool.r || 0;
  const d1 = { x: Math.cos(a1), y: Math.sin(a1) }, d2 = { x: Math.cos(a2), y: Math.sin(a2) };
  const ab = (a1 + a2) / 2, k = r / Math.sin((tool.ang * DEG) / 2);
  const A = { x: c.x - k * Math.cos(ab), y: c.y - k * Math.sin(ab) };
  return { a1, a2, d1, d2, A, r, len: tool.len || EDGE_LEN };
}

// Контур пластины с центром скругления вершины в точке c
export function insertOutline(tool, c) {
  const f = frame(tool, c);
  const shape = tool.shape || (Math.abs(tool.ang - 60) < 1e-9 ? 'T' : 'D');
  if (shape === 'R') {
    const R = f.r || f.len / 2;
    return Array.from({ length: 36 }, (_, i) => ({ x: c.x + R * Math.cos((i * 10 * Math.PI) / 180), y: c.y + R * Math.sin((i * 10 * Math.PI) / 180) }));
  }
  const far = (d, l = f.len) => ({ x: f.A.x + l * d.x, y: f.A.y + l * d.y });
  const F1 = far(f.d1), F2 = far(f.d2);
  const pts = [];
  if (f.r > 1e-9) {
    const t0 = f.a1 + Math.PI / 2, sweep = Math.PI - tool.ang * DEG;
    for (let i = 0; i <= NOSE_STEPS; i++) { const t = t0 + (sweep * i) / NOSE_STEPS; pts.push({ x: c.x + f.r * Math.cos(t), y: c.y + f.r * Math.sin(t) }); }
  } else pts.push({ x: c.x, y: c.y });
  pts.push(F2);
  if (shape !== 'T' && shape !== 'W') pts.push({ x: F1.x + F2.x - f.A.x, y: F1.y + F2.y - f.A.y });
  pts.push(F1);
  return pts;
}

// Державка: прямоугольник шириной width и длиной length, начинается за дальним концом задней кромки
export function holderOutline(tool, c, { width = 25, length = 60, gap = 0 } = {}) {
  const f = frame(tool, c);
  const x0 = f.A.x + f.len * f.d2.x, y0 = f.A.y + f.len * f.d2.y + gap;
  return [{ x: x0, y: y0 }, { x: x0 + length, y: y0 }, { x: x0 + length, y: y0 + width }, { x: x0, y: y0 + width }];
}

const bbox = (pts) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
function inside(pts, q) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const depthIn = (pts, q) => pts.reduce((m, a, i) => Math.min(m, segDist(q, a, pts[(i + 1) % pts.length])), Infinity);

// Ломаная контура (x = Z, y = радиус) с шагом не более step
export function densify(pts, step = 0.1) {
  const out = [];
  pts.forEach((p, i) => {
    out.push(p);
    const q = pts[i + 1];
    if (!q) return;
    const n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / step);
    for (let k = 1; k < n; k++) out.push({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n });
  });
  return out;
}
export function segsPolyline(segs) {
  const pts = [];
  segs.forEach((s) => { const a = s.type === 'arc' ? arcPoints(s.p, s.q, s.c, s.ccw, 90) : [s.p, s.q]; pts.push(...(pts.length ? a.slice(1) : a)); });
  return pts;
}

// Точки пути хода: [{p, t}], p — положение острия, t — единичная касательная; шаг step мм
function pathSamples(pts, step) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-9) continue;
    const t = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k <= n; k++) out.push({ p: { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, t });
  }
  return out;
}
// Повороты на выпуклых углах: пластина поворачивается вокруг вершины, центр скругления идёт по дуге радиуса r
function cornerSamples(pts, r) {
  const out = [];
  if (!(r > 0)) return out;
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    if (la < 1e-9 || lb < 1e-9) continue;
    const ta = { x: (p.x - a.x) / la, y: (p.y - a.y) / la }, tb = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const cross = ta.x * tb.y - ta.y * tb.x, dot = ta.x * tb.x + ta.y * tb.y;
    const turn = Math.atan2(cross, dot);
    if (turn < -1e-3) { // поворот вправо при движении к патрону — наружный (выпуклый) угол профиля
      const n = Math.ceil(-turn / (2 * DEG)), a0 = Math.atan2(ta.y, ta.x);
      for (let k = 1; k < n; k++) { const ang = a0 + (turn * k) / n; out.push({ p, t: { x: Math.cos(ang), y: Math.sin(ang) } }); }
    }
  }
  return out;
}

// Центр скругления: сдвиг точки пути на r по нормали наружу (вправо от направления движения к патрону)
const centerOf = ({ p, t }, r) => ({ x: p.x + r * t.y, y: p.y - r * t.x });

// Проверка: пластина идёт по путям paths (массивы точек острия) вдоль готового контура contour (ломаная)
export function gougeAlong(contour, paths, tool, { holderW: hw0 = 25, holderLen = 60, holderGap = 0, step = 0.5 } = {}) {
  const holderW = tool.holderW > 0 ? tool.holderW : hw0;
  const dense = densify(contour, 0.1);
  const hits = [];
  let checked = 0;
  paths.forEach((path, pi) => {
    const smp = [...pathSamples(path.pts, step), ...cornerSamples(path.pts, tool.r)];
    for (const s of smp) {
      const c = centerOf(s, tool.r || 0);
      // положение недостижимо, если центр ближе r к контуру (угол впадины) — пластина здесь не бывает
      let dmin = Infinity;
      for (let i = 0; i + 1 < contour.length; i++) dmin = Math.min(dmin, segDist(c, contour[i], contour[i + 1]));
      if ((tool.r || 0) > 0 && dmin < tool.r - 0.01) continue;
      checked++;
      let best = null;
      for (const [part, poly] of [['insert', insertOutline(tool, c)], ['holder', holderOutline(tool, c, { width: holderW, length: holderLen, gap: holderGap })]]) {
        const bb = bbox(poly);
        let depth = 0;
        for (const q of dense) {
          if (q.x < bb.x0 || q.x > bb.x1 || q.y < bb.y0 || q.y > bb.y1 || !inside(poly, q)) continue;
          depth = Math.max(depth, depthIn(poly, q));
        }
        if (depth > TOL && (!best || depth > best.depth)) best = { part, depth };
      }
      if (best) hits.push({ pathIndex: pi, move: path.move, line: path.line, z: s.p.x, r: s.p.y, ...best });
    }
  });
  const zs = hits.map((h) => h.z);
  return { ok: !hits.length, hits, checked, zMin: zs.length ? Math.min(...zs) : null, zMax: zs.length ? Math.max(...zs) : null };
}

// Проверка по контуру segs (buildContour): чистовой путь острия — сам контур
export function gougeCheck(segs, tool, opts = {}) {
  const contour = segsPolyline(segs);
  return gougeAlong(contour, [{ pts: contour }], tool, opts);
}

const movePoints = (m) => {
  const a = { x: m.from.z, y: m.from.x / 2 }, b = { x: m.to.z, y: m.to.x / 2 };
  return (m.type === 'G02' || m.type === 'G03') && m.center ? arcPoints(a, b, { x: m.center.z, y: m.center.x / 2 }, m.ccw, 48) : [a, b];
};

// Проверка по развёрнутой программе (expandProgram): готовый контур — чистовые ходы G70, проверяются чистовые и черновые рабочие ходы
export function gougeFromProgram(exp, tool, opts = {}) {
  const fin = exp.moves.filter((m) => m.kind === 'finish' && m.type !== 'G00');
  if (!fin.length) return { ok: true, skipped: true, hits: [], checked: 0, zMin: null, zMax: null };
  const first = [];
  fin.forEach((m) => { if (!first.length || first[first.length - 1].passId !== m.passId) first.push({ passId: m.passId, moves: [] }); first[first.length - 1].moves.push(m); });
  const contour = [];
  for (const pass of first) {
    const pts = [];
    pass.moves.forEach((m) => { const p = movePoints(m); pts.push(...(pts.length ? p.slice(1) : p)); });
    contour.push(...pts);
  }
  const paths = [];
  exp.moves.forEach((m, i) => {
    if (m.type === 'G00' || (m.kind !== 'finish' && m.kind !== 'rough')) return;
    paths.push({ pts: movePoints(m), move: i, line: m.line });
  });
  // чистовой путь сшивается из ходов, чтобы углы между кадрами обрабатывались как повороты пластины
  const joined = [];
  let cur = null;
  for (const p of paths) {
    const same = cur && cur.pts.length && Math.hypot(cur.pts[cur.pts.length - 1].x - p.pts[0].x, cur.pts[cur.pts.length - 1].y - p.pts[0].y) < 1e-6 && exp.moves[p.move].passId === exp.moves[cur.move].passId;
    if (same) cur.pts.push(...p.pts.slice(1)); else { cur = { pts: [...p.pts], move: p.move, line: p.line }; joined.push(cur); }
  }
  const res = gougeAlong(contour, joined, tool, opts);
  // номер строки по ближайшему ходу, а не по началу склеенного пути
  res.hits.forEach((h) => {
    const m = exp.moves.find((mv, i) => mv.type !== 'G00' && (mv.kind === 'finish' || mv.kind === 'rough') && mv.passId === exp.moves[h.move].passId && onMove(mv, h)) || exp.moves[h.move];
    h.line = m.line;
  });
  return res;
}

function onMove(m, h) {
  const pts = movePoints(m);
  for (let i = 0; i + 1 < pts.length; i++) if (segDist({ x: h.z, y: h.r }, pts[i], pts[i + 1]) < 1e-6) return true;
  return false;
}

// Положение пластины и державки в конце хода m (для рисования): { c, insert, holder }
export function placementAt(tool, m, { holderW: hw0 = 25, holderLen = 60, holderGap = 0 } = {}) {
  const holderW = tool.holderW > 0 ? tool.holderW : hw0;
  const pts = movePoints(m), a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(L > 1e-9)) return null;
  const c = centerOf({ p: b, t: { x: (b.x - a.x) / L, y: (b.y - a.y) / L } }, tool.r || 0);
  return { c, tip: b, insert: insertOutline(tool, c), holder: holderOutline(tool, c, { width: holderW, length: holderLen, gap: holderGap }) };
}

// Траектория центра скругления вершины по чистовым ходам: ломаные [{x: Z, y: радиус}] по проходам
export function centerLine(exp, tool, step = 0.5) {
  const byPass = new Map();
  for (const m of exp.moves) if (m.kind === 'finish' && m.type !== 'G00') { if (!byPass.has(m.passId)) byPass.set(m.passId, []); byPass.get(m.passId).push(...(byPass.get(m.passId).length ? movePoints(m).slice(1) : movePoints(m))); }
  return [...byPass.values()].map((pts) => [...pathSamples(pts, step), ...cornerSamples(pts, tool.r)].map((s) => ({ s, c: centerOf(s, tool.r || 0) })).map((o) => o.c));
}
