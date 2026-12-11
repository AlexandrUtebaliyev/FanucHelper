// Сегмент «Сфера» конструктора контура (п. 12.4): раскладка на точки контура, выбор типа перехода, проверка дуг.
import { dist, arcPoints } from './geometry.js';
const n4 = (x) => String(Math.round(x * 1e4) / 1e4);

// Ввод: D — Ø сферы, zv — Z вершины, d — Ø шейки, r — радиус скругления в шейку (0 — без скругления).
// Возвращает { rows: [{d, z, tag}], error }. Переход «к следующей точке» записан в tag начальной точки.
// Задний резцедержатель: сфера G03, скругление G02; передний — наоборот.
export function sphereRows({ D, zv, d, r = 0, holder = 'rear' }) {
  if (![D, zv, d, r].every(Number.isFinite)) return { rows: [], error: 'Сфера: заполните Ø сферы, Z вершины и Ø шейки' };
  if (!(D > 0)) return { rows: [], error: 'Сфера: Ø сферы должен быть больше 0' };
  if (!(d >= 0) || !(d < D)) return { rows: [], error: 'Сфера: Ø шейки должен быть меньше Ø сферы' };
  if (r < 0) return { rows: [], error: 'Сфера: радиус скругления не может быть отрицательным' };
  const R = D / 2;
  const sph = holder === 'front' ? 'G02' : 'G03';
  const fil = holder === 'front' ? 'G03' : 'G02';
  const zc = zv - R;
  const rows = [{ d: 0, z: zv, tag: `${sph} R${n4(R)}` }, { d: D, z: zc, tag: `${sph} R${n4(R)}` }];
  if (r === 0) {
    rows.push({ d, z: zc - Math.sqrt(R * R - (d / 2) * (d / 2)), tag: '' });
  } else {
    const a = d / 2 + r;
    const zcs = zc - Math.sqrt((R + r) * (R + r) - a * a);
    rows.push({ d: 2 * a * (R / (R + r)), z: zc + (zcs - zc) * (R / (R + r)), tag: `${fil} R${n4(r)}` });
    rows.push({ d, z: zcs, tag: '' });
  }
  return { rows, error: null };
}

// Таблица с текстовыми значениями → числовые строки; строки kind:'sphere' раскладываются на точки
export function expandRows(rows, { holder = 'rear', num = Number } = {}) {
  const out = [], map = [];
  let sphere = false, behind;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.kind === 'sphere') {
      const res = sphereRows({ D: num(r.D), zv: num(r.z), d: num(r.dn), r: r.rr === '' || r.rr === undefined ? 0 : num(r.rr), holder });
      if (res.error) return { rows: [], error: `Строка ${i + 1}: ${res.error}`, sphere: true };
      let add = res.rows;
      const zv = num(r.z), eps = 1e-6;
      // контур уже прошёл вершину: точки позади неё (Z меньше Zв)
      const past = [...new Set(out.map((p, k) => (p.z < zv - eps ? map[k] : -1)).filter((k) => k >= 0 && rows[k].kind !== 'sphere'))];
      if (past.length) (behind ||= []).push({ sphere: i, rows: past });
      // предыдущая точка — уже вершина сферы: не дублируем, её переход берём от сферы
      const prev = out[out.length - 1];
      if (prev && Math.abs(prev.d) < eps && Math.abs(prev.z - zv) < eps) { prev.tag = add[0].tag; add = add.slice(1); }
      out.push(...add);
      add.forEach(() => map.push(i));
      sphere = true;
    } else { out.push({ d: num(r.d), z: num(r.z), tag: r.tag }); map.push(i); }
  }
  return { rows: out, error: null, sphere, map, ...(behind ? { behind } : {}) };
}

// Тип перехода ↔ текст tag
export const KINDS = [['', 'Прямая'], ['G02', 'Дуга G02'], ['G03', 'Дуга G03'], ['C', 'Фаска C'], ['R', 'Скругление R']];
export function tagParts(tag) {
  const t = String(tag ?? '').trim().toUpperCase().replace(',', '.');
  let m = t.match(/^(G0[23])\s*R?\s*(\d*\.?\d+)$/);
  if (m) return { kind: m[1], value: m[2] };
  m = t.match(/^([CR])\s*(\d*\.?\d+)$/);
  if (m) return { kind: m[1], value: m[2] };
  return { kind: '', value: t === '' ? '' : t };
}
export function tagFrom(kind, value) {
  const v = String(value ?? '').trim();
  if (!kind) return '';
  if (kind === 'G02' || kind === 'G03') return `${kind} R${v}`;
  return `${kind}${v}`;
}

// Две соседние дуги одного радиуса, но с разными центрами: индексы сегментов пары
export function mismatchedArcs(segs, tol = 1e-3) {
  const res = [];
  for (let i = 1; i < segs.length; i++) {
    const a = segs[i - 1], b = segs[i];
    if (a.type !== 'arc' || b.type !== 'arc') continue;
    const ra = dist(a.c, a.p), rb = dist(b.c, b.p);
    if (Math.abs(ra - rb) < tol && dist(a.c, b.c) > tol) res.push({ i: i - 1, j: i, R: ra });
  }
  return res;
}

// Максимальный угол спуска профиля: к оси под углом к Z, когда Z и радиус убывают (от торца к патрону), градусы
export function maxDescentAngle(segs, n = 720) {
  let best = 0;
  for (const s of segs) {
    const pts = s.type === 'arc' ? arcPoints(s.p, s.q, s.c, s.ccw, n) : [s.p, s.q];
    const see = (dz, dr) => { if (dr < -1e-9 && dz < 1e-9) best = Math.max(best, (Math.atan2(-dr, -dz) * 180) / Math.PI); };
    for (let k = 1; k < pts.length; k++) see(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    if (s.type === 'arc') {
      // касательные на концах дуги — точное значение вместо хорды
      for (const pt of [s.p, s.q]) {
        const rx = pt.x - s.c.x, ry = pt.y - s.c.y;
        see(...(s.ccw ? [-ry, rx] : [ry, -rx]));
      }
    }
  }
  return best;
}

// Задний вспомогательный угол = 180° − κr − угол пластины; запас 2°
export function insertCheck({ kr, ang, maxAngle }) {
  const aux = 180 - kr - ang;
  const limit = aux - 2;
  return { aux, limit, ok: maxAngle <= limit + 1e-9 };
}
