// v0.3.1: п. 13.1 развёртка G70/G71/G73 в проходы, п. 13.4 плеер по проходам
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram, passLength } from '../js/sim/expand.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const G73 = `G00 X47. Z2.
G73 U21.2 W0. R15
G73 P10 Q80 U0.4 W0.1 F0.25
N10 G00 X0.
N20 G01 Z0. F0.1
N30 G03 X30. Z-15. R15.
N40 G03 X24. Z-24. R15.
N50 G02 X20. Z-30. R10.
N60 G01 Z-37.
N70 X41.8 Z-50.
N80 Z-110.
G00 X47. Z2.
G70 P10 Q80`;
const ex = (t, o) => expandProgram(parseGcode(t), o);
const rough = (r) => r.passes.filter((p) => p.cycle === 'G73' && p.kind === 'rough');

test('13.8: G73 на контрольной детали — 15 черновых проходов', () => {
  assert.equal(rough(ex(G73)).length, 15);
});
test('13.8: смещение X (радиус) 21.4 / 10.8 / 0.2, смещение Z 0.1', () => {
  const p = rough(ex(G73));
  near(p[0].offset.x, 21.4); near(p[7].offset.x, 10.8); near(p[14].offset.x, 0.2);
  for (const k of [0, 7, 14]) near(p[k].offset.z, 0.1);
});
test('13.8: первая точка прохода 1 стоит на Ø42.8', () => {
  const p = rough(ex(G73))[0];
  near(p.moves[0].to.x, 42.8);
  near(p.moves[0].to.z, 2.1);
});
test('13.1: у каждого хода есть pass и kind, проход заканчивается отводом в точку старта цикла', () => {
  const r = ex(G73);
  assert.ok(r.moves.every((m) => ['rough', 'finish', 'rapid', 'retract', 'feed'].includes(m.kind)));
  const p = rough(r)[3];
  const last = p.moves[p.moves.length - 1];
  assert.equal(last.kind, 'retract');
  near(last.to.x, 47); near(last.to.z, 2);
  assert.ok(p.moves.every((m) => m.pass === 4));
});
test('13.1: G70 — контур без смещения, kind finish; ходы тела контура не выполняются дважды', () => {
  const r = ex(G73);
  const f = r.passes.filter((p) => p.cycle === 'G70');
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, 'finish');
  near(f[0].offset.x, 0);
  const fin = f[0].moves.filter((m) => m.kind === 'finish');
  assert.equal(fin.length, 7);
  near(fin[fin.length - 1].to.z, -110);
  assert.equal(r.moves.filter((m) => m.kind === 'feed').length, 0);
});
test('13.1: дуги сдвигаются вместе с центром', () => {
  const p = rough(ex(G73))[0];
  const arc = p.moves.find((m) => m.type === 'G03');
  near(arc.center.x, 0 + 2 * 21.4); near(arc.center.z, -15 + 0.1);
  near(arc.to.x, 30 + 42.8);
});
const G71 = `G00 X44. Z2.
G71 U2. R0.5
G71 P10 Q40 U0. W0. F0.25
N10 G00 X30.
N20 G01 Z-20.
N30 X40.
N40 Z-30.
G00 X44. Z2.`;
test('13.8: G71 на Ø40 — 3 слоя: Ø36, Ø32, Ø30; последний неполный (1 на радиус)', () => {
  const r = ex(G71, { stock: { d: 40 } });
  const layers = r.passes.filter((p) => p.cycle === 'G71' && p.kind === 'rough');
  const cuts = layers.slice(0, 3).map((p) => p.moves.find((m) => m.kind === 'rough').to.x);
  assert.deepEqual(cuts.map((x) => Math.round(x * 1e3) / 1e3), [36, 32, 30]);
  near(layers[2].depth, 1);
});
test('13.1: G71 слой режет по Z до уступа и отводится на e под 45°', () => {
  const r = ex(G71, { stock: { d: 40 } });
  const l1 = r.passes.find((p) => p.cycle === 'G71');
  const cut = l1.moves.find((m) => m.kind === 'rough');
  near(cut.to.z, -20);
  const ret = l1.moves.find((m) => m.kind === 'retract');
  near(ret.to.x - cut.to.x, 1); near(ret.to.z - cut.to.z, 0.5);
});
test('13.1: без Ø заготовки G71 берёт X точки старта цикла и пишет замечание', () => {
  const r = ex(G71);
  assert.ok(r.notes.some((n) => /заготовк/.test(n)));
});
test('13.4: passLength — длина прохода по ходам и дугам', () => {
  const p = rough(ex(G73))[0];
  assert.ok(passLength(p) > 100);
});
