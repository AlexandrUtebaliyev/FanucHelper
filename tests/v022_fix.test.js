// v0.2.2, правки к этапу 2 по проверке пользователем (PROMPT.md, 11.12.2026)
import test from 'node:test';
import assert from 'node:assert/strict';
import { removeRow, insertRow, moveRow } from '../js/core/rows.js';
import { expandRows } from '../js/core/sphere.js';
import { calcContour, cycleChip } from '../js/ui/contour.js';
import { parseNum } from '../js/gcode/format.js';

const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10, compMode: 'cnc', tools: [] };
const V = (rows, x = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', ...x });
const SPH = { kind: 'sphere', D: '30', z: '0', dn: '20', rr: '10' };
const P = (d, z, tag = '') => ({ d, z, tag });

test('п.1: удаление строки 1 из 3 оставляет строки 2 и 3', () => {
  const rows = [P('1', '0'), P('2', '-1'), P('3', '-2')];
  const r = removeRow(rows, 0);
  assert.deepEqual(r.map((x) => x.d), ['2', '3']);
  assert.equal(rows.length, 3, 'исходный массив не меняется');
});
test('п.1: вставка выше/ниже и перестановка', () => {
  const rows = [P('1', '0'), P('2', '-1'), P('3', '-2')];
  assert.deepEqual(insertRow(rows, 1, 'above').map((x) => x.d), ['1', '2', '2', '3']);
  assert.equal(insertRow(rows, 1, 'below').length, 4);
  assert.deepEqual(moveRow(rows, 0, 1).map((x) => x.d), ['2', '1', '3']);
  assert.deepEqual(moveRow(rows, 0, -1).map((x) => x.d), ['1', '2', '3']);
  assert.deepEqual(moveRow(rows, 2, 1).map((x) => x.d), ['1', '2', '3']);
});
test('п.2: ручные N начала/конца не влияют на вывод', () => {
  const rows = [P('0', '0'), P('20', '-10'), P('20', '-30')];
  const a = calcContour(V(rows, { cycle: 'G71', ns: '10', nf: '60' }), S);
  const b = calcContour(V(rows, { cycle: 'G71', ns: '777', nf: '888' }), S);
  assert.ok(!a.err, a.err);
  assert.deepEqual(a.code, b.code);
});
test('п.3а: вершина сферы уже введена — не дублируется', () => {
  const rows = [P('0', '0', 'G03 R15'), SPH];
  const ex = expandRows(rows, { num: parseNum });
  const apex = ex.rows.filter((r) => r.d === 0 && r.z === 0);
  assert.equal(apex.length, 1);
  assert.equal(ex.behind, undefined);
});
test('п.3б: контур уже прошёл вершину — красная плашка с номерами строк и кнопкой', () => {
  const rows = [P('0', '0', 'G03 R15'), P('30', '-15', 'G03 R15'), { ...SPH, z: '0' }];
  const c = calcContour(V(rows), S);
  assert.ok(c.bad.some((t) => /сфера начинается позади/i.test(t) && /строки 2/.test(t)), JSON.stringify(c.bad));
  assert.deepEqual(c.fixRows, [1]);
});
test('п.3: сфера первой строкой — плашки нет', () => {
  const c = calcContour(V([SPH]), S);
  assert.ok(!c.err, c.err);
  assert.ok(!c.bad.some((t) => /позади/.test(t)));
  assert.equal(c.fixRows, undefined);
});
test('п.4: чип — «G73» без «тип I», у G71/G72 с типом', () => {
  assert.equal(cycleChip('G73'), 'G73');
  assert.equal(cycleChip('G71'), 'G71 · тип I');
  assert.equal(cycleChip('G72'), 'G72 · тип I');
});
test('п.5: сфера без инструмента — подсветка поля и плашка', () => {
  const c = calcContour(V([SPH]), S);
  assert.equal(c.needTool, true);
  assert.ok(c.warn.some((w) => /выберите инструмент/i.test(w) && /12\.4/.test(w)));
});
test('п.5: инструмент выбран или спуска нет — подсветки нет', () => {
  const tools = [{ t: '1', kr: '93', ang: '55' }];
  assert.ok(!calcContour(V([SPH], { tool: '1' }), { ...S, tools }).needTool);
  const flat = [P('0', '0'), P('20', '0'), P('20', '-30')];
  assert.ok(!calcContour(V(flat, { cycle: 'G71' }), S).needTool);
});
