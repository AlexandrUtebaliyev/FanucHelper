// v0.3.2: п. 13.6 сводка
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { simulate } from '../js/sim/stock.js';
import { summarize, AIR_HINT_LIMIT } from '../js/sim/summary.js';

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


test('13.6: сводка на контрольной детали — много проходов по воздуху, подсказка 12.6', () => {
  const sim = simulate(exp, OPT);
  const s = summarize(sim, exp, {});
  assert.equal(s.passes, 16);
  assert.ok(s.airPathPct > AIR_HINT_LIMIT, String(s.airPathPct));
  assert.ok(s.airTimePct > 0 && s.airTimePct <= 100);
  assert.ok(s.hint && /G71/.test(s.hint));
});
test('13.6: без воздуха подсказки нет', () => {
  const t = `G00 X54. Z2.
G71 U2. R0.5
G71 P10 Q20 U0. W0. F0.25
N10 G00 X20.
N20 G01 Z-40.
G00 X54. Z2.`;
  const e = expandProgram(parseGcode(t), { stock: { d: 50 } });
  const s = summarize(simulate(e, { stock: { d: 50, length: 42 }, step: 0.05 }), e, {});
  assert.ok(!s.hint);
});

