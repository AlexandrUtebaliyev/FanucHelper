// v0.2.2: п. 12.6 — подсказка по G73 на длинном цилиндре
import test from 'node:test';
import assert from 'node:assert/strict';
import { longCylinder, estimateSplit } from '../js/core/g73hint.js';
import { buildContour } from '../js/core/contour.js';
import { calcContour } from '../js/ui/contour.js';

const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10 };
const ROWS = [
  { d: '0', z: '0', tag: 'G03 R15' }, { d: '30', z: '-15', tag: 'G03 R15' }, { d: '24', z: '-24', tag: 'G02 R10' },
  { d: '20', z: '-30', tag: '' }, { d: '20', z: '-37', tag: '' }, { d: '41.8', z: '-50', tag: '' }, { d: '41.8', z: '-110', tag: '' },
];
const V = (rows = ROWS, x = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', ...x });
const num = (rows) => rows.map((r) => ({ d: parseFloat(r.d), z: parseFloat(r.z), tag: r.tag }));

test('12.6: длинный цилиндр Ø41.8 длиной 60 найден', () => {
  const c = longCylinder(buildContour(num(ROWS)).segs);
  assert.equal(c.d, 41.8);
  assert.ok(Math.abs(c.len - 60) < 1e-9);
  assert.equal(c.zEnd, -110);
});
test('12.6: короткие участки не считаются', () => {
  const rows = [{ d: 20, z: 0, tag: '' }, { d: 20, z: -15, tag: '' }, { d: 30, z: -15, tag: '' }, { d: 30, z: -25, tag: '' }].map((r) => ({ ...r, tag: '' }));
  assert.equal(longCylinder(buildContour(rows).segs), null);
});
test('12.6: оценка — с разбивкой путь и время меньше', () => {
  const segs = buildContour(num(ROWS)).segs;
  const cyl = longCylinder(segs);
  const e = estimateSplit({ segs, cyl, blank: 45, minD: 0, u: 0.4, dd: 1.5, f: 0.25, rpm: 1000 });
  assert.ok(e.split.path < e.g73.path);
  assert.ok(e.split.min < e.g73.min);
  assert.ok(e.g73.passes >= e.split.passes73);
});
test('12.6: экран G73 — подсказка с оценкой пути и времени до и после разбивки', () => {
  const c = calcContour(V(), S);
  assert.ok(!c.err, c.err);
  const w = c.warn.find((x) => /G73 повторит профиль/.test(x));
  assert.ok(w && /по воздуху/.test(w) && /G71.G90/.test(w) && /мин/.test(w));
});
test('12.6: G71 или короткий цилиндр — подсказки нет', () => {
  const rows = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: '' }, { d: '30', z: '-25', tag: '' }, { d: '42', z: '-25', tag: '' }];
  assert.ok(!calcContour(V(rows), S).warn.some((x) => /G73 повторит/.test(x)));
  assert.ok(!calcContour(V(ROWS, { cycle: 'G71' }), S).warn.some((x) => /G73 повторит/.test(x)));
});
test('12.6: цилиндр не самый большой Ø — подсказка с пометкой «разбейте вручную»', () => {
  const rows = [{ d: '0', z: '0', tag: '' }, { d: '30', z: '-5', tag: '' }, { d: '30', z: '-10', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '20', z: '-80', tag: '' }];
  const c = calcContour(V(rows), S);
  assert.ok(!c.err, c.err);
  assert.ok(c.warn.some((w) => /G73 повторит профиль/.test(w) && /вручную/.test(w)));
});
