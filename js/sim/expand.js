// Развёртка циклов G70/G71/G73 в отдельные проходы (п. 13.1). Чистые функции, без DOM.
// Вход — результат parseGcode (TF: точки {x: Ø, z}). Выход — перемещения с полями pass, kind, cycle:
//   kind: 'rough' | 'finish' | 'rapid' | 'retract' | 'feed' (обычный кадр вне цикла).
// Порядок отводов и подходов взят из описания цикла, а не со станка (п. 13, оговорка).
import { arcPoints, rad } from '../core/geometry.js';

const EPS = 1e-9;
const clone = (p) => ({ x: p.x, z: p.z });
const R2 = (p) => ({ x: p.z, y: p.x / 2 });

// Сдвиг хода: dx — по диаметру, dz — по Z
function shifted(m, dx, dz) {
  const s = { ...m, from: { x: m.from.x + dx, z: m.from.z + dz }, to: { x: m.to.x + dx, z: m.to.z + dz } };
  if (m.center) s.center = { x: m.center.x + dx, z: m.center.z + dz };
  return s;
}

const mkMove = (type, from, to, kind, ex) => ({ type, from: clone(from), to: clone(to), kind, ...ex });

// Проход вдоль контура, смещённого на off; начало — из точки start, в конце отвод в start (сначала по X, затем по Z)
// meta — режим подачи/шпинделя для созданных ходов, f — подача цикла для черновых ходов
const metaOf = (m) => ({ feedMode: m.feedMode, s: m.s, spindle: m.spindle, g50: m.g50, tool: m.tool, f: m.f });
function contourPass(moves, start, off, kind, ex = {}, f) {
  const dx = 2 * off.x, dz = off.z;
  const out = [];
  moves.forEach((m, i) => {
    const s = shifted(m, dx, dz);
    if (i === 0) s.from = clone(start);
    s.kind = m.type === 'G00' ? 'rapid' : kind;
    if (kind === 'rough' && f !== undefined && m.type !== 'G00') s.f = f;
    out.push(s);
  });
  const last = out.length ? out[out.length - 1].to : start;
  if (Math.abs(last.x - start.x) > EPS) out.push(mkMove('G00', last, { x: start.x, z: last.z }, 'retract', ex));
  const mid = out.length ? out[out.length - 1].to : start;
  if (Math.abs(mid.z - start.z) > EPS) out.push(mkMove('G00', mid, { x: start.x, z: start.z }, 'retract', ex));
  return out;
}

// Профиль контура как ломаная (z, радиус), дуги разбиты на отрезки
function profilePoints(moves, dx, dz) {
  const pts = [];
  moves.forEach((m, i) => {
    const s = shifted(m, dx, dz);
    if (i === 0) pts.push(R2(s.to));
    else if (s.center && (s.type === 'G02' || s.type === 'G03')) pts.push(...arcPoints(R2(s.from), R2(s.to), R2(s.center), s.ccw, 48).slice(1));
    else pts.push(R2(s.to));
  });
  return pts;
}

// Z, на котором профиль впервые достигает радиуса r (слой G71 режет до этой точки)
function layerEnd(pts, r) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (Math.abs(a.y - b.y) < EPS) continue;
    if ((a.y - r) * (b.y - r) <= EPS) return a.x + ((r - a.y) / (b.y - a.y)) * (b.x - a.x);
  }
  return pts[pts.length - 1].x;
}

// Интервалы Z, где вершина на радиусе r не врезается в профиль (радиус профиля ≤ r). Первый интервал начинается в zStart
function layerIntervals(pts, r, zStart) {
  const iv = [];
  let open = pts[0].y <= r + EPS ? zStart : null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const zc = Math.abs(b.y - a.y) < EPS ? a.x : a.x + ((r - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (open === null && a.y > r + EPS && b.y <= r + EPS) open = zc;
    else if (open !== null && a.y <= r + EPS && b.y > r + EPS) { iv.push([open, zc]); open = null; }
  }
  if (open !== null) iv.push([open, pts[pts.length - 1].x]);
  return iv.filter(([a, b]) => a - b > EPS);
}

export function passLength(p) {
  let L = 0;
  for (const m of p.moves) {
    if (m.center && m.radius && m.sweep) L += m.radius * rad(Math.abs(m.sweep));
    else L += Math.hypot(m.to.z - m.from.z, (m.to.x - m.from.x) / 2);
  }
  return L;
}

export function expandProgram(parsed, { stock = null } = {}) {
  const blocks = parsed.blocks;
  const notes = [];
  const moves = [], passes = [];
  const findBlock = (n, afterLine, last = false) => {
    const c = blocks.filter((b) => b.n === n && (last ? b.line < afterLine : b.line > afterLine));
    return c.length ? (last ? c[c.length - 1] : c[0]) : null;
  };
  const contourOf = (pb, qb) => (pb && qb ? parsed.moves.filter((m) => m.line >= pb.line && m.line <= qb.line) : []);

  // строки, которые входят в контур цикла и сами по себе не выполняются
  const skip = [];
  const defs = new Map();
  let lastParams = {};
  for (const c of parsed.cycles) {
    if (!['G71', 'G72', 'G73'].includes(c.code)) continue;
    if (c.p === undefined) { lastParams[c.code] = c; continue; }
    const pb = findBlock(c.p, c.line), qb = pb ? findBlock(c.q, pb.line - 1) : null;
    if (pb && qb) { skip.push([pb.line, qb.line]); defs.set(c.line, { c, params: lastParams[c.code] || {}, contour: contourOf(pb, qb) }); }
  }
  const inSkip = (line) => skip.some(([a, b]) => line >= a && line <= b);

  let pos = null, cycId = 0;
  const addPass = (cycle, kind, n, ms, offset, line, extra = {}) => {
    const id = passes.length;
    ms.forEach((m) => { m.pass = n; m.passId = id; m.cycle = cycle; m.line = m.line ?? line; moves.push(m); });
    const p = { id, n, cycle, kind, line, offset, moves: ms, ...extra };
    passes.push(p);
    if (ms.length) pos = clone(ms[ms.length - 1].to);
    return p;
  };

  for (const blk of blocks) {
    if (blk.flags.includes('cycle')) {
      for (const c of parsed.cycles.filter((x) => x.line === blk.line)) {
        const d = defs.get(c.line);
        if (d && d.contour.length) {
          const start = pos ? clone(pos) : clone(d.contour[0].from);
          cycId++;
          if (c.code === 'G73') pos = expandG73(d, start, addPass, notes);
          else if (c.code === 'G71') pos = expandG71(d, start, addPass, notes, stock);
          else notes.push(`${c.code}: развёртка не выполнена (строка ${c.line})`);
          pos = start;
        } else if (c.code === 'G70') {
          const pb = findBlock(c.p, c.line, true), qb = pb ? findBlock(c.q, pb.line - 1) : null;
          const cm = contourOf(pb, qb);
          if (!cm.length) { notes.push(`G70: не найден контур P${c.p} Q${c.q} (строка ${c.line})`); continue; }
          const start = pos ? clone(pos) : clone(cm[0].from);
          cycId++;
          addPass('G70', 'finish', 1, contourPass(cm, start, { x: 0, z: 0 }, 'finish', metaOf(cm[0])), { x: 0, z: 0 }, c.line);
          pos = start;
        }
      }
      continue;
    }
    for (const i of blk.moveIdx) {
      const m = parsed.moves[i];
      if (inSkip(m.line)) continue;
      const mv = { ...m, kind: m.type === 'G00' ? 'rapid' : 'feed', pass: null, passId: null, cycle: null };
      moves.push(mv);
      pos = clone(m.to);
    }
  }
  return { moves, passes, notes };
}

function expandG73(d, start, addPass, notes) {
  const { params: p, c, contour } = d;
  const di = p.u ?? 0, dk = p.w ?? 0, n = Math.round(p.r ?? 0);
  if (!(n >= 1)) { notes.push(`G73: число проходов R${p.r} меньше 1 (строка ${c.line})`); return start; }
  for (let k = 1; k <= n; k++) {
    const frac = n > 1 ? (n - k) / (n - 1) : 0;
    const off = { x: di * frac + (c.u ?? 0) / 2, z: dk * frac + (c.w ?? 0) };
    addPass('G73', 'rough', k, contourPass(contour, start, off, 'rough', metaOf(contour[0]), c.f), off, c.line);
  }
  return start;
}

function expandG71(d, start, addPass, notes, stock) {
  const { params: p, c, contour } = d;
  const dd = Math.abs(p.u ?? 0), e = Math.abs(p.r ?? 0);
  if (!(dd > 0)) { notes.push(`G71: глубина резания U${p.u} не задана (строка ${c.line})`); return start; }
  const off = { x: (c.u ?? 0) / 2, z: c.w ?? 0 };
  if (off.x < 0) { notes.push('G71: внутренний контур (U<0) пока не развёрнут'); return start; }
  const pts = profilePoints(contour, 2 * off.x, off.z);
  const rMin = Math.min(...pts.map((q) => q.y));
  let R0 = stock && stock.d ? stock.d / 2 : null;
  if (R0 === null) { R0 = start.x / 2; notes.push(`G71: Ø заготовки не задан, взят X точки старта цикла (Ø${start.x})`); }
  const mt = { ...metaOf(contour[0]), f: c.f };
  // тип II: первый кадр контура содержит и X, и Z — слои заходят в карманы
  const type2 = Math.abs(contour[0].to.z - contour[0].from.z) > EPS;
  let n = 0, prev = R0;
  for (let r = R0 - dd; prev > rMin + EPS; r -= dd) {
    if (r < rMin) r = rMin;
    n++;
    if (type2) {
      addPass('G71', 'rough', n, type2Layer(pts, r, e, start, mt), { x: 0, z: 0 }, c.line, { depth: prev - r, type2: true });
      prev = r;
      continue;
    }
    const zEnd = layerEnd(pts, r);
    const x = 2 * r, xr = 2 * (r + e);
    const ms = [
      mkMove('G00', n === 1 ? start : { x: 2 * (prev + e), z: start.z }, { x, z: start.z }, 'rapid', mt),
      mkMove('G01', { x, z: start.z }, { x, z: zEnd }, 'rough', mt),
      mkMove('G00', { x, z: zEnd }, { x: xr, z: zEnd + e }, 'retract', mt),
      mkMove('G00', { x: xr, z: zEnd + e }, { x: xr, z: start.z }, 'rapid', mt),
    ];
    addPass('G71', 'rough', n, ms, { x: 0, z: 0 }, c.line, { depth: prev - r });
    prev = r;
  }
  const fin = contourPass(contour, start, off, 'rough', mt, c.f);
  fin[0].from = clone(start);
  addPass('G71', 'rough', n + 1, fin, off, c.line, { contourPass: true });
  return start;
}

// Слой G71 тип II: проходы по всем интервалам, где вершина свободна; между ними — G00 над деталью (X точки старта)
function type2Layer(pts, r, e, start, mt) {
  const x = 2 * r, xr = 2 * (r + e), safe = start.x;
  const ms = [];
  let cur = { x: safe, z: start.z };
  const rapid = (to, kind = 'rapid') => { if (Math.abs(to.x - cur.x) > EPS || Math.abs(to.z - cur.z) > EPS) { ms.push(mkMove('G00', cur, to, kind, mt)); cur = clone(to); } };
  for (const [za, zb] of layerIntervals(pts, r, start.z)) {
    rapid({ x: safe, z: cur.z });
    rapid({ x: safe, z: za });
    rapid({ x, z: za });
    ms.push(mkMove('G01', cur, { x, z: zb }, 'rough', mt)); cur = { x, z: zb };
    rapid({ x: xr, z: zb + e }, 'retract');
  }
  rapid({ x: safe, z: cur.z });
  rapid({ x: safe, z: start.z });
  return ms;
}
