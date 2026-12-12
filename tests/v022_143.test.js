// v0.2.2, п. 14.3: смена инструмента, СОЖ, отмена коррекции T..00 (TF)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgram, duplicateN } from '../js/gcode/program.js';
import { calcContour } from '../js/ui/contour.js';

const LIB = [
  { t: '0101', name: 'Prohodnoy DNMG', type: 'наружный проходной', shape: 'D', r: '0.8', kr: '93', tip: '3', vc: '200' },
  { t: '0202', name: 'Rezba', type: 'резьбовой', r: '0.2', tip: '3', vc: '100', spindle: 'M04' },
  { t: '0303', name: 'Sverlo 10', type: 'сверло', dia: '10', tip: '3' },
];
const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10, tools: LIB, m01: true, coolOn: 'M08', coolOff: 'M09', chgMode: 'g28' };
const HEAD = { title: 'Val', o: 1001, tool: '0101', mode: 'g96', vc: 150, g50: 3000 };
const blk = (title, lines, tool) => ({ title, lines, profile: 'TF', ...(tool ? { meta: { tool } } : {}) });
const A = ['G00 X30. Z2.', 'G01 Z-20. F0.2'];
const B = ['G00 X28. Z2.', 'G76 P010060 Q50 R0.05'];
const strip = (l) => l.replace(/^N\d+\s+/, '');
const at = (lines, re, from = 0) => lines.findIndex((l, i) => i >= from && re.test(strip(l)));
const count = (lines, re) => lines.filter((l) => re.test(strip(l))).length;

test('14.3: два инструмента — у каждого свой T, G50 S раньше G96, M08 после пуска шпинделя, M09 перед сменой, M01 между', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202')], HEAD, S);
  const t1 = at(l, /^T0101$/), t2 = at(l, /^T0202$/);
  assert.ok(t1 >= 0 && t2 > t1);
  const g50a = at(l, /^G50 S/, t1), g96a = at(l, /^G96 /, t1), m08a = at(l, /^M08$/, t1);
  assert.ok(t1 < g50a && g50a < g96a && g96a < m08a && m08a < at(l, /^G00 X30\./));
  const m09 = at(l, /^M09$/, t1), m01 = at(l, /^M01$/, t1);
  assert.ok(m09 > at(l, /^G01 Z-20\./) && m09 < m01 && m01 < t2, 'M09 → отвод → M01 → T0202');
  const g50b = at(l, /^G50 S/, t2), g96b = at(l, /^G96 /, t2), m08b = at(l, /^M08$/, t2);
  assert.ok(t2 < g50b && g50b < g96b && g96b < m08b);
});
test('14.3: перед сменой и перед концом — отвод в точку смены (G28 U0. W0. по умолчанию)', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202')], HEAD, S);
  const t2 = at(l, /^T0202$/);
  const m09 = at(l, /^M09$/), g28 = at(l, /^G28 U0\. W0\.$/, m09), m01 = at(l, /^M01$/);
  assert.ok(m09 < g28 && g28 < m01 && m01 < t2, l.join(' | '));
  assert.ok(at(l, /^G28 U0\. W0\.$/, t2) > t2, 'и перед M05 в концовке');
});
test('14.3: два соседних блока с одним инструментом — одна смена', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('A2', A, '0101'), blk('B', B)], HEAD, S);
  assert.equal(count(l, /^T0101$/), 1);
  assert.equal(count(l, /^M08$/), 1);
  assert.equal(count(l, /^M09$/), 1, 'блок без T продолжает инструмент 0101');
  assert.equal(count(l, /^M01$/), 0);
});
test('14.3: перед M30 есть T..00 с позицией последнего инструмента, после M05', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202')], HEAD, S);
  const m30 = at(l, /^M30$/);
  assert.equal(strip(l[m30 - 1]), 'T0200');
  assert.ok(at(l, /^M05$/) < m30 - 1);
  const one = buildProgram([blk('A', A, '0101')], HEAD, S);
  assert.equal(strip(one[at(one, /^M30$/) - 1]), 'T0100');
});
test('14.3: шапка остаётся (%, O, G21 G40 G99), вызов инструмента — в блоке инструмента, не в шапке', () => {
  const l = buildProgram([blk('A', A, '0101')], HEAD, S);
  assert.equal(l[0], '%');
  assert.match(l[1], /^O1001 /);
  assert.equal(l[2], 'G21 G40 G99');
  assert.match(strip(l[at(l, /^T0101$/) - 1]), /^\(T01 PROHODNOY DNMG R0\.8\)$/);
});
test('14.3: M03/M04 и Vc берутся из библиотеки; сверло — без G96 (обороты в блоке сверления, п. 14.4)', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202'), blk('D', ['G97 S796 M03', 'G00 X0. Z2.'], '0303')], HEAD, S);
  assert.ok(at(l, /^G96 S200 M03$/) >= 0, 'Vc 200 из библиотеки');
  assert.ok(at(l, /^G96 S100 M04$/) >= 0, 'M04 и Vc 100 у резьбового');
  const d = at(l, /^T0303$/);
  assert.equal(at(l, /^G96 /, d), -1);
  assert.equal(at(l, /^G50 /, d), -1);
  assert.ok(at(l, /^M08$/, d) > d);
});
test('14.3: инструмента нет в библиотеке — берутся Vc и G50 из шапки, M03', () => {
  const l = buildProgram([blk('A', A, '0707')], HEAD, { ...S, tools: [] });
  assert.ok(at(l, /^T0707$/) >= 0);
  assert.ok(at(l, /^G96 S150 M03$/) >= 0);
  assert.equal(strip(l[at(l, /^M30$/) - 1]), 'T0700');
});
test('14.3: M01 между инструментами отключается настройкой; СОЖ — из настроек', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202')], HEAD, { ...S, m01: false, coolOn: 'M08', coolOff: 'M09' });
  assert.equal(count(l, /^M01$/), 0);
  const r = buildProgram([blk('A', A, '0101')], HEAD, { ...S, coolOn: 'M18', coolOff: 'M19' });
  assert.ok(at(r, /^M18$/) > 0 && at(r, /^M19$/) > 0 && at(r, /^M08$/) === -1);
});
test('14.3: точка смены G00 X.. Z.. из настроек; без координат — ошибка', () => {
  const l = buildProgram([blk('A', A, '0101'), blk('B', B, '0202')], HEAD, { ...S, chgMode: 'g00', chgX: 200, chgZ: 100 });
  assert.ok(at(l, /^G00 X200\. Z100\.$/) > 0);
  assert.equal(count(l, /^G28/), 0);
  assert.throws(() => buildProgram([blk('A', A, '0101')], HEAD, { ...S, chgMode: 'g00' }), /точк.* смены/i);
});
test('14.3: после смен P/Q циклов верны и повторов N нет (п. 12.1), с нумерацией и без', () => {
  const V = (tool) => ({ rows: [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: '' }, { d: '30', z: '-40', tag: '' }, { d: '42', z: '-40', tag: '' }], cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool, u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2' });
  const c1 = calcContour(V('0101'), S), c2 = calcContour(V('0202'), S);
  for (const numbering of [false, true]) {
    const l = buildProgram([blk('K1', c1.code, '0101'), blk('K2', c2.code, '0202')], HEAD, { ...S, numbering });
    assert.equal(duplicateN(l).length, 0);
    const pq = l.filter((x) => /G7[03] .*P\d+ Q\d+/.test(x)).map((x) => x.match(/P(\d+) Q(\d+)/).slice(1).map(Number));
    assert.equal(pq.length, 4);
    for (const [p, q] of pq) { assert.ok(l.some((x) => x.startsWith('N' + p + ' '))); assert.ok(l.some((x) => x.startsWith('N' + q + ' '))); }
  }
});
