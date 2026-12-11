// v0.3.1: п. 13.4 воспроизведение по проходам и по кадрам (player.js без математики)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { makePlayer, roughPasses, overlayPasses, SIM_LABEL } from '../js/sim/player.js';

const T = `G00 X47. Z2.
G73 U2. W0. R3
G73 P10 Q30 U0.4 W0.1 F0.25
N10 G00 X0.
N20 G01 Z0.
N30 X20. Z-10.
G00 X47. Z2.
G70 P10 Q30`;
const exp = expandProgram(parseGcode(T));

test('13.4: по кадрам — шаг вперёд/назад в пределах списка', () => {
  const p = makePlayer(exp);
  assert.equal(p.cur, 0);
  p.step(1); assert.equal(p.cur, 1);
  p.step(-5); assert.equal(p.cur, 0);
  p.step(10000); assert.equal(p.cur, exp.moves.length - 1);
});
test('13.4: по проходам — переход на начало следующего/предыдущего прохода', () => {
  const p = makePlayer(exp);
  p.mode = 'pass';
  p.step(1);
  assert.equal(exp.moves[p.cur].passId, 0);
  assert.equal(p.cur, exp.moves.findIndex((m) => m.passId === 0));
  p.step(1);
  assert.equal(exp.moves[p.cur].passId, 1);
  p.step(-1);
  assert.equal(exp.moves[p.cur].passId, 0);
});
test('13.4: список проходов и переход к проходу по строке', () => {
  const p = makePlayer(exp);
  p.gotoPass(2);
  assert.equal(exp.moves[p.cur].passId, 2);
  assert.equal(p.passList.length, exp.passes.length);
  assert.ok(p.passList[0].len > 0);
});
test('13.4: наложение «показать проходы 1…k» — только черновые', () => {
  const r = roughPasses(exp);
  assert.equal(r.length, 3);
  assert.equal(overlayPasses(exp, 2).length, 2);
  assert.equal(overlayPasses(exp, 99).length, 3);
  assert.equal(overlayPasses(exp, 0).length, 0);
});
test('13.4: метка «сверено» зависит от флага настроек', () => {
  assert.match(SIM_LABEL(false), /сверено: нет/);
  assert.match(SIM_LABEL(true), /сверено: да/);
});
test('13.4: шаг воспроизведения по скорости: ×1 реальное время, «мгновенно» — 0', () => {
  const p = makePlayer(exp);
  assert.equal(p.delay(0.5, 1), 500);
  assert.equal(p.delay(0.5, 10), 50);
  assert.equal(p.delay(0.5, 0), 0);
});
