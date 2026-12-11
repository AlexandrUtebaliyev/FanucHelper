// v0.3.2: п. 13.5 время
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { moveTime, spindleRpm } from '../js/sim/timing.js';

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


test('13.8: время G97 S1000, G01 Z-60 F0.2 → 18 с', () => {
  const m = { type: 'G01', from: { x: 41.8, z: 0 }, to: { x: 41.8, z: -60 }, f: 0.2, s: 1000, spindle: 'G97', feedMode: 'G99' };
  near(moveTime(m, {}).sec, 18, 1e-6);
});
test('13.8: G96 S150 на Ø41.8 → S 1142; при G50 S1000 → 1000', () => {
  near(spindleRpm({ spindle: 'G96', s: 150, g50: null }, 41.8, {}), 1142, 1);
  assert.equal(spindleRpm({ spindle: 'G96', s: 150, g50: 1000 }, 41.8, {}), 1000);
});
test('13.5: G98 — мм/мин; G00 без заданной скорости не учитывается', () => {
  const m = { type: 'G01', from: { x: 20, z: 0 }, to: { x: 20, z: -30 }, f: 100, feedMode: 'G98', spindle: 'G97', s: 800 };
  near(moveTime(m, {}).sec, 18, 1e-6);
  const g = moveTime({ type: 'G00', from: { x: 0, z: 0 }, to: { x: 50, z: 50 } }, {});
  assert.equal(g.sec, 0);
  assert.ok(g.note);
  near(moveTime({ type: 'G00', from: { x: 0, z: 0 }, to: { x: 60, z: 30 } }, { rapid: { x: 6000, z: 3000 } }).sec, 0.6, 1e-6);
});
