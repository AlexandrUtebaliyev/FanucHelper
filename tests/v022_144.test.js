// v0.2.2, п. 14.4: G74 сверление по оси — всегда G97, G00 X0., второй блок без X и P
import test from 'node:test';
import assert from 'node:assert/strict';
import { g74Lines } from '../js/gcode/cycles.js';
import drill from '../js/ui/drill.js';

const S = { decimals: 3, gsys: 'A' };
const O = { gsys: 'A', D: 10, depth: 30, peck: 5, e: 1, f: 0.1, vc: 25 };

test('14.4: сверло Ø10, Vc 25, глубина 30, клевок 5, F0.1 → G97 S796 и G74 Z-30. Q5000 F0.1', () => {
  const l = g74Lines(O);
  assert.equal(l[0], 'G97 S796 M03');
  assert.ok(l.includes('G74 Z-30. Q5000 F0.1'), l.join(' | '));
});
test('14.4: порядок вывода — G97, G00 X0. Z(подвод), G74 R, G74 Z, G00 Z(отвод)', () => {
  const l = g74Lines({ ...O, zStart: 2 });
  assert.deepEqual(l, ['G97 S796 M03', 'G00 X0. Z2.', 'G74 R1.', 'G74 Z-30. Q5000 F0.1', 'G00 Z2.']);
});
test('14.4: во втором блоке G74 нет X и P', () => {
  const second = g74Lines(O).find((x) => /^G74 Z/.test(x));
  assert.ok(!/\bX/.test(second) && !/\bP/.test(second), second);
});
test('14.4: G96 в блоке сверления нет, G97 всегда — даже при заданных оборотах', () => {
  assert.ok(!g74Lines(O).some((x) => /G96/.test(x)));
  const l = g74Lines({ ...O, vc: undefined, rpm: 1200 });
  assert.equal(l[0], 'G97 S1200 M03');
});
test('14.4: экран — конус 0.3·D только подсказка: Z конечный = −глубина, в результатах показан конус и Z «по полному Ø»', () => {
  const c = drill.calc({ D: 10, depth: 30, peck: 5, e: 1, f: 0.1, vc: 25 }, S);
  assert.ok(c.code.includes('G74 Z-30. Q5000 F0.1'));
  const txt = JSON.stringify(c.results) + c.warn.join(' ');
  assert.match(txt, /0\.3·D/);
  assert.match(txt, /-33/);
});
