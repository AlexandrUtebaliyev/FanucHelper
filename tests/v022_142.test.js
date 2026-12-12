// v0.2.2, п. 14.2: библиотека инструментов — поля, задний вспомогательный угол, проверка позиции револьвера
import test from 'node:test';
import assert from 'node:assert/strict';
import { INSERT_SHAPES, TOOL_TYPES, auxAngle, normalizeTool, validateTool, toolPosition } from '../js/core/tools.js';
import { toolFromLibrary } from '../js/sim/insert.js';

const DNMG = { t: '0101', name: 'DNMG 150608', type: 'наружный проходной', shape: 'D', r: '0.8', kr: '93', tip: '3' };
const VBMT = { t: '0202', name: 'VBMT 160404', type: 'наружный проходной', shape: 'V', r: '0.4', kr: '93', tip: '3' };

test('14.2: формы пластины — C 80, D 55, V 35, T 60, W 80, S 90, R круглая', () => {
  assert.deepEqual(INSERT_SHAPES, { C: 80, D: 55, V: 35, T: 60, W: 80, S: 90, R: null });
  assert.deepEqual(TOOL_TYPES, ['наружный проходной', 'расточной', 'резьбовой', 'канавочный/отрезной', 'сверло', 'центровка']);
});
test('14.2: задний вспомогательный угол = 180° − κr − ε: DNMG κr 93° → 32°, VBMT κr 93° → 52°', () => {
  assert.equal(auxAngle({ kr: 93, ang: 55 }), 32);
  assert.equal(auxAngle({ kr: 93, ang: 35 }), 52);
  assert.equal(normalizeTool(DNMG).aux, 32);
  assert.equal(normalizeTool(VBMT).aux, 52);
});
test('14.2: угол пластины берётся из формы; круглая R — без угла и без заднего угла', () => {
  assert.equal(normalizeTool(DNMG).ang, 55);
  assert.equal(normalizeTool({ ...DNMG, shape: 'R' }).ang, null);
  assert.equal(normalizeTool({ ...DNMG, shape: 'R' }).aux, null);
  assert.equal(normalizeTool({ t: '1', kr: '93', ang: '55' }).ang, 55, 'старая запись без формы: угол из поля ang');
});
test('14.2: старые типы приводятся к новым названиям', () => {
  assert.equal(normalizeTool({ t: '1', type: 'проходной' }).type, 'наружный проходной');
  assert.equal(normalizeTool({ t: '1', type: 'канавочный' }).type, 'канавочный/отрезной');
  assert.equal(normalizeTool({ t: '1', type: 'сверло' }).type, 'сверло');
});
test('14.2: позиция из T: 1212 → 12, 0101 → 1, «1» → 1', () => {
  assert.equal(toolPosition('1212'), 12);
  assert.equal(toolPosition('0101'), 1);
  assert.equal(toolPosition('1'), 1);
  assert.equal(toolPosition(303), 3);
});
test('14.2: позиция больше числа позиций револьвера — ошибка; в пределах — ок', () => {
  assert.equal(validateTool({ ...DNMG, t: '1212' }, { positions: 12 }).ok, true);
  const bad = validateTool({ ...DNMG, t: '1313' }, { positions: 12 });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(' '), /позици/i);
});
test('14.2: число позиций не задано — ошибки нет, жёлтое «проверка не выполнена»', () => {
  const r = validateTool({ ...DNMG, t: '1313' }, { positions: null });
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(' '), /проверка не выполнена/i);
});
test('14.2: проверка полей — номер T, r не отрицательный, направление вершины 1–4 или 9, шпиндель M03/M04', () => {
  assert.equal(validateTool({ ...DNMG, t: '' }, {}).ok, false);
  assert.equal(validateTool({ ...DNMG, r: '-1' }, {}).ok, false);
  assert.equal(validateTool({ ...DNMG, tip: '5' }, {}).ok, false);
  assert.equal(validateTool({ ...DNMG, spindle: 'M05' }, {}).ok, false);
  assert.equal(validateTool({ ...DNMG, spindle: 'M04' }, {}).ok, true);
});
test('14.2: сверло требует Ø, канавочный — ширину пластины; проходной без κr — предупреждение', () => {
  assert.equal(validateTool({ t: '0303', type: 'сверло', name: 'Ø10' }, {}).ok, false);
  assert.equal(validateTool({ t: '0303', type: 'сверло', dia: '10' }, {}).ok, true);
  assert.equal(validateTool({ t: '0404', type: 'канавочный/отрезной' }, {}).ok, false);
  assert.equal(validateTool({ t: '0404', type: 'канавочный/отрезной', width: '3' }, {}).ok, true);
  const w = validateTool({ t: '0505', type: 'наружный проходной', shape: 'D', r: '0.8' }, {});
  assert.equal(w.ok, true);
  assert.match(w.warnings.join(' '), /κr/);
});
test('14.2: toolFromLibrary берёт угол из формы и ширину державки из записи инструмента', () => {
  const t = toolFromLibrary([{ ...DNMG, holderW: '20' }], 101);
  assert.deepEqual([t.kr, t.ang, t.r, t.holderW, t.shape], [93, 55, 0.8, 20, 'D']);
  const rnd = toolFromLibrary([{ ...DNMG, shape: 'R' }], 101);
  assert.equal(rnd.shape, 'R');
});
