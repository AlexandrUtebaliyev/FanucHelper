// v0.3.2: п. 13.2 съём материала
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { createStock, sweepMove, simulate, topRadius, removedByPass } from '../js/sim/stock.js';

const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b} ±${e}`);
const G73 = `G00 X47. Z2.
G96 S150 M03
G50 S1000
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
const exp = expandProgram(parseGcode(G73));
const OPT = { stock: { d: 45, length: 112, zFace: 0 }, step: 0.05 };


test('13.2: один проход G01 на Ø20 по заготовке Ø30 снимает (15−10)·20 мм²', () => {
  const st = createStock({ d: 30, length: 20, zFace: 0, step: 0.05 });
  const r = sweepMove(st, { type: 'G01', from: { x: 20, z: 0 }, to: { x: 20, z: -20 } }, 0);
  near(r.area, 100, 100 * 0.01 + 2);
  const r2 = sweepMove(st, { type: 'G01', from: { x: 20, z: 0 }, to: { x: 20, z: -20 } }, 1);
  near(r2.area, 0, 1e-9);
  near(r2.air, r2.len, 1e-6);
});
test('13.8: на цилиндре Z−50…−110 проходы 1–14 снимают 0, режет только 15-й', () => {
  const sim = simulate(exp, OPT);
  const rough = exp.passes.filter((p) => p.cycle === 'G73' && p.kind === 'rough');
  for (const p of rough.slice(0, 14)) assert.equal(removedByPass(sim, exp, p.id, { zFrom: -110, zTo: -50 }), 0, `проход ${p.n}`);
  assert.ok(removedByPass(sim, exp, rough[14].id, { zFrom: -110, zTo: -50 }) > 50);
});
test('13.8: остаток перед G70 на цилиндре 0.2 по радиусу ± шаг растра', () => {
  const sim = simulate(exp, { ...OPT, stopBefore: 'finish' });
  near(topRadius(sim.stock, -80), 20.9 + 0.2, 0.05);
});
test('13.2: G70 снимает остаток, контур готов', () => {
  const sim = simulate(exp, OPT);
  near(topRadius(sim.stock, -80), 20.9, 0.05);
});
