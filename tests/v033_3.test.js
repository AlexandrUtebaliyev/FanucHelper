// v0.3.3, п. 13.3: пластина и державка, геометрическая проверка зарезов (js/sim/insert.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContour } from '../js/core/contour.js';
import { calcContour } from '../js/ui/contour.js';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { insertOutline, holderOutline, gougeCheck, gougeFromProgram, toolFromLibrary, polyArea } from '../js/sim/insert.js';
import { analyze } from '../js/gcode/check.js';

const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10, compMode: 'cnc', tools: [] };
const V = (rows, x = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', ...x });
const SPHERE = [
  { d: '0', z: '0', tag: 'G03 R15' }, { d: '30', z: '-15', tag: 'G03 R15' }, { d: '24', z: '-24', tag: 'G02 R10' },
  { d: '20', z: '-30', tag: '' }, { d: '20', z: '-37', tag: '' }, { d: '41.8', z: '-50', tag: '' }, { d: '41.8', z: '-110', tag: '' },
];
const num = (rows) => rows.map((r) => ({ d: parseFloat(r.d), z: parseFloat(r.z), tag: r.tag }));
const segsOf = () => buildContour(num(SPHERE)).segs;
const D55 = { kr: 93, ang: 55, r: 0.8, shape: 'D' };
const V35 = { kr: 93, ang: 35, r: 0.4, shape: 'V' };
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('13.3: контур пластины D 55° — угол при вершине 55°, скругление r, касание окружности', () => {
  const c = { x: 0, y: 0 };
  const pts = insertOutline(D55, c);
  assert.ok(pts.length > 10);
  // ближайшая к центру точка контура лежит на окружности радиуса r
  const dmin = Math.min(...pts.map((p) => Math.hypot(p.x - c.x, p.y - c.y)));
  near(dmin, 0.8, 2e-3);
  assert.ok(polyArea(pts) > 40);
});
test('13.3: задняя кромка D 55° в κr 93° идёт под вспомогательным углом 32° к оси Z', () => {
  const pts = insertOutline({ ...D55, r: 0 }, { x: 0, y: 0 });
  // r = 0: первая вершина — острие в центре, далее кромки; задняя кромка — под 180 − 93 − 55 = 32°
  const far = pts.reduce((a, p) => (Math.hypot(p.x, p.y) > Math.hypot(a.x, a.y) ? p : a));
  const trailing = pts.filter((p) => Math.abs(Math.atan2(p.y, p.x) * 180 / Math.PI - 32) < 0.01 && Math.hypot(p.x, p.y) > 1);
  assert.ok(trailing.length >= 1, JSON.stringify(far));
});
test('13.3: державка — прямоугольник заданной ширины за пластиной', () => {
  const h = holderOutline(D55, { x: 0, y: 0 }, { width: 25, length: 60 });
  assert.equal(h.length, 4);
  const ys = h.map((p) => p.y), xs = h.map((p) => p.x);
  near(Math.max(...ys) - Math.min(...ys), 25, 1e-9);
  near(Math.max(...xs) - Math.min(...xs), 60, 1e-9);
  assert.ok(Math.min(...xs) > 0, 'державка лежит со стороны +Z от острия');
});
test('13.3 / 13.8: D 55° в κr 93° — зарез за экватором сферы, Z −30…−15', () => {
  const g = gougeCheck(segsOf(), D55, { holderW: 25 });
  assert.equal(g.ok, false);
  assert.ok(g.hits.length > 0);
  for (const h of g.hits) assert.ok(h.z <= -15 + 1e-6 && h.z >= -30 - 1e-6, `Z ${h.z}`);
  assert.ok(g.zMin >= -30 - 1e-6 && g.zMax <= -15 + 1e-6);
  assert.equal(g.hits[0].part, 'insert');
});
test('13.3 / 13.8: V 35° в κr 93° — без зарезов', () => {
  const g = gougeCheck(segsOf(), V35, { holderW: 25 });
  assert.equal(g.ok, true, JSON.stringify(g.hits.slice(0, 2)));
  assert.equal(g.hits.length, 0);
});
test('13.3: результат согласуется с быстрой проверкой п. 12.4 — κr 93° + 55° режет, +35° нет', async () => {
  const { maxDescentAngle, insertCheck } = await import('../js/core/sphere.js');
  const a = maxDescentAngle(segsOf());
  assert.equal(insertCheck({ kr: 93, ang: 55, maxAngle: a }).ok, false);
  assert.equal(insertCheck({ kr: 93, ang: 35, maxAngle: a }).ok, true);
});
test('13.3: гладкий цилиндр и конус — зарезов нет у обоих пластин', () => {
  const rows = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: '' }, { d: '30', z: '-40', tag: '' }, { d: '42', z: '-40', tag: '' }];
  const segs = buildContour(num(rows)).segs;
  assert.equal(gougeCheck(segs, D55, {}).ok, true);
  assert.equal(gougeCheck(segs, V35, {}).ok, true);
});
test('13.3: бурт со стороны торца за пластиной — зарез (передняя кромка 93° наклонена к бурту)', () => {
  // острие на дне узкой шейки, в 4 мм от большого буртика сзади — широкая державка упирается
  const rows = [{ d: '40', z: '0', tag: '' }, { d: '40', z: '-4', tag: '' }, { d: '10', z: '-4', tag: '' }, { d: '10', z: '-30', tag: '' }];
  const segs = buildContour(num(rows)).segs;
  const kind = (g) => g.hits.map((h) => h.part);
  const g = gougeCheck(segs, { ...V35, r: 0.2 }, { holderW: 25, holderGap: 0 });
  assert.equal(g.ok, false, 'бурт Ø40 за пластиной');
  assert.ok(kind(g).length > 0);
});
test('13.3: из программы — G70 по контрольной детали: D 55° режет, V 35° нет', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G73', blankLen: '112' }), S);
  const prog = ['G00 X49. Z2.', ...c.code].join('\n');
  const exp = expandProgram(parseGcode(prog), { stock: { d: 45 } });
  const a = gougeFromProgram(exp, D55, { holderW: 25 });
  const b = gougeFromProgram(exp, V35, { holderW: 25 });
  assert.equal(a.ok, false);
  assert.equal(b.ok, true);
  for (const h of a.hits) assert.ok(h.z <= -15 + 1e-6 && h.z >= -30 - 1e-6, `Z ${h.z}`);
  assert.ok(a.hits[0].line > 0, 'в попадании есть номер строки программы');
});
test('13.3: без G70 и без контура проверка не выполняется (skipped)', () => {
  const exp = expandProgram(parseGcode('G00 X20. Z2.\nG01 Z-10. F0.2'), {});
  const g = gougeFromProgram(exp, D55, {});
  assert.equal(g.skipped, true);
  assert.equal(g.ok, true);
});
test('13.3: toolFromLibrary — T0101 → инструмент 1; без κr/угла возвращает null', () => {
  const lib = [{ t: '1', name: 'DNMG', r: '0.8', tip: '3', kr: '93', ang: '55', type: 'проходной' }, { t: '2', name: 'без данных', r: '0.4', tip: '3', kr: '', ang: '' }];
  const t = toolFromLibrary(lib, 101);
  assert.deepEqual([t.kr, t.ang, t.r], [93, 55, 0.8]);
  assert.equal(toolFromLibrary(lib, 202), null);
  assert.equal(toolFromLibrary(lib, 505), null);
});
test('13.3: автопроверка — строка «Зарез пластиной в кадре N…, Z…» красная для D 55° и зелёная для V 35°', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G73', blankLen: '112' }), S);
  const text = ['T0101', 'G00 X49. Z2.', ...c.code].join('\n');
  const bad = analyze(text, { profile: 'TF', stock: { d: 45, zFace: 0 }, tools: [{ t: '1', r: '0.8', tip: '3', kr: '93', ang: '55' }], holderW: 25 });
  const r1 = bad.checks.find((x) => x.id === 'gouge');
  assert.equal(r1.level, 'bad');
  assert.match(r1.items[0].text, /Зарез пластиной в кадре .*Z-?\d/);
  const good = analyze(text, { profile: 'TF', stock: { d: 45, zFace: 0 }, tools: [{ t: '1', r: '0.4', tip: '3', kr: '93', ang: '35' }], holderW: 25 });
  assert.equal(good.checks.find((x) => x.id === 'gouge').level, 'ok');
  const none = analyze(text, { profile: 'TF', stock: { d: 45, zFace: 0 } });
  assert.equal(none.checks.find((x) => x.id === 'gouge'), undefined, 'без библиотеки инструментов проверка не добавляется');
});
