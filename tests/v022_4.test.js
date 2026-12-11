// v0.2.2: п. 12.4 — выбор типа перехода, сегмент «Сфера», проверка угла инструмента
import test from 'node:test';
import assert from 'node:assert/strict';
import { sphereRows, expandRows, tagParts, tagFrom, mismatchedArcs, maxDescentAngle, insertCheck } from '../js/core/sphere.js';
import { buildContour } from '../js/core/contour.js';
import { calcContour } from '../js/ui/contour.js';

const close = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !≈ ${b}`);
const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10 };
const num = (s) => parseFloat(String(s).replace(',', '.'));
const V = (rows, extra = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', ...extra });
const SPH = { kind: 'sphere', D: '30', z: '0', dn: '20', rr: '10' };
const TAIL = [{ d: '20', z: '-37', tag: '' }, { d: '41.8', z: '-50', tag: '' }, { d: '41.8', z: '-110', tag: '' }];

test('12.4: сфера Ø30, шейка Ø20, r10 → точки Ø30 Z-15, Ø24 Z-24, Ø20 Z-30', () => {
  const { rows, error } = sphereRows({ D: 30, zv: 0, d: 20, r: 10 });
  assert.equal(error, null);
  assert.deepEqual(rows.map((r) => [r.d, r.z].map((x) => Math.round(x * 1000) / 1000)), [[0, 0], [30, -15], [24, -24], [20, -30]]);
});
test('12.4: кадры G03 X30. Z-15. R15. / G03 X24. Z-24. R15. / G02 X20. Z-30. R10.', () => {
  const c = calcContour(V([SPH, ...TAIL]), S);
  assert.ok(!c.err, c.err);
  for (const l of ['G03 X30. Z-15. R15.', 'G03 X24. Z-24. R15.', 'G02 X20. Z-30. R10.']) assert.ok(c.code.includes(l), l);
  assert.ok(c.code.some((l) => /^N10 G00 X0\.$/.test(l)));
  assert.ok(c.code.some((l) => /^N60 Z-110\.$/.test(l)));
});
test('12.4: передний резцедержатель — направления наоборот', () => {
  const c = calcContour(V([SPH, ...TAIL]), { ...S, holder: 'front' });
  assert.ok(!c.err, c.err);
  assert.ok(c.code.includes('G02 X30. Z-15. R15.'));
  assert.ok(c.code.includes('G03 X20. Z-30. R10.'));
});
test('12.4: сфера Ø30, шейка Ø20, r0 → Z-26.18; сфера Ø40, шейка Ø16, r0 → Z-38.33', () => {
  close(sphereRows({ D: 30, zv: 0, d: 20, r: 0 }).rows[2].z, -26.18);
  close(sphereRows({ D: 40, zv: 0, d: 16, r: 0 }).rows[2].z, -38.33);
});
test('12.4: сфера с неверным вводом даёт ошибку, а не код', () => {
  assert.ok(sphereRows({ D: 30, zv: 0, d: 30, r: 0 }).error);
  assert.ok(sphereRows({ D: NaN, zv: 0, d: 10, r: 0 }).error);
  const c = calcContour(V([{ ...SPH, dn: '40' }, ...TAIL]), S);
  assert.ok(c.err);
});
// правка п. 8 (PROMPT.md): цикл не переключается молча, на экране остаётся то, что выбрал пользователь
test('12.4 / п.8: сфера на G71 тип I — цикл не подменяется на G73, а даёт ошибку и предложение', () => {
  const c = calcContour(V([SPH, ...TAIL], { cycle: 'G71' }), S);
  assert.ok(c.err && !c.code);
  assert.deepEqual(c.suggest, ['G71II', 'ENV']);
  assert.ok(calcContour(V([SPH, ...TAIL], { cycle: 'G73' }), S).code.some((l) => /^G73 U/.test(l)));
});
test('12.4: expandRows подставляет сферу и сохраняет остальные строки', () => {
  const r = expandRows([SPH, ...TAIL], { num });
  assert.equal(r.rows.length, 4 + 3);
  assert.ok(r.sphere);
});
test('12.4: тип перехода ↔ текст tag', () => {
  assert.deepEqual(tagParts('G03 R15'), { kind: 'G03', value: '15' });
  assert.deepEqual(tagParts('c1.5'), { kind: 'C', value: '1.5' });
  assert.deepEqual(tagParts('R0,5'), { kind: 'R', value: '0.5' });
  assert.deepEqual(tagParts(''), { kind: '', value: '' });
  assert.equal(tagFrom('G02', '10'), 'G02 R10');
  assert.equal(tagFrom('C', '1'), 'C1');
  assert.equal(tagFrom('', '5'), '');
});
test('12.4: соседние дуги одного R с разными центрами — предупреждение; на одной окружности — нет', () => {
  const same = buildContour([{ d: 0, z: 0, tag: 'G03 R15' }, { d: 30, z: -15, tag: 'G03 R15' }, { d: 24, z: -24, tag: '' }]);
  assert.deepEqual(same.errors, []);
  assert.equal(mismatchedArcs(same.segs).length, 0);
  const diff = buildContour([{ d: 0, z: 0, tag: 'G03 R15' }, { d: 30, z: -15, tag: 'G02 R15' }, { d: 24, z: -24, tag: '' }]);
  assert.deepEqual(diff.errors, []);
  assert.equal(mismatchedArcs(diff.segs).length, 1);
});
test('12.4: в экране ячейка с несовпадающими дугами попадает в warn', () => {
  const rows = [{ d: '0', z: '0', tag: 'G03 R15' }, { d: '30', z: '-15', tag: 'G02 R15' }, { d: '24', z: '-24', tag: '' }, { d: '24', z: '-40', tag: '' }];
  const c = calcContour(V(rows), S);
  assert.ok(c.warn.some((w) => /не на одной окружности/.test(w)));
  assert.deepEqual(c.badRows, [0, 1]);
});
test('12.4: максимальный спуск для сферы Ø30 с шейкой Ø20 r10 — 36.87°', () => {
  const rows = sphereRows({ D: 30, zv: 0, d: 20, r: 10 }).rows.concat([{ d: 20, z: -37, tag: '' }]);
  const b = buildContour(rows);
  close(maxDescentAngle(b.segs), 36.87, 0.02);
});
test('12.4: DNMG 55° в κr 93° (32°) — красная, VBMT 35° в κr 93° (52°) — зелёная', () => {
  const a = 36.87;
  const dn = insertCheck({ kr: 93, ang: 55, maxAngle: a });
  assert.equal(dn.aux, 32);
  assert.equal(dn.ok, false);
  const vb = insertCheck({ kr: 93, ang: 35, maxAngle: a });
  assert.equal(vb.aux, 52);
  assert.equal(vb.ok, true);
});
test('12.4: экран «Контур» — красная плашка по инструменту из библиотеки', () => {
  const tools = [{ t: '0101', name: 'DNMG', r: '0.8', tip: '3', type: 'проходной', kr: '93', ang: '55' }, { t: '0202', name: 'VBMT', r: '0.4', tip: '3', type: 'проходной', kr: '93', ang: '35' }];
  const bad = calcContour(V([SPH, ...TAIL], { tool: '0101' }), { ...S, tools });
  assert.ok(bad.bad.some((w) => /врежется/.test(w) && /35/.test(w)));
  const ok = calcContour(V([SPH, ...TAIL], { tool: '0202' }), { ...S, tools });
  assert.ok(!(ok.bad || []).length);
  assert.ok(ok.ok.some((w) => /угол/i.test(w)));
});
