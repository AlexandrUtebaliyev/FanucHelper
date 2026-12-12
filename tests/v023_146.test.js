// v0.2.3, п. 14.6: паспорт станка и стойки — пустые значения, ограничение G50 S, ускоренные, T по числу позиций, ходы, DPI
import test from 'node:test';
import assert from 'node:assert/strict';
import { MACHINE_NAME, machineOf, rapidMmMin, clampG50, rackNotes, DEFAULT_PASSPORT } from '../js/core/machine.js';
import { buildProgramEx, buildProgram } from '../js/gcode/program.js';
import { analyze } from '../js/gcode/check.js';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { simulate } from '../js/sim/stock.js';
import { summarize } from '../js/sim/summary.js';
import { DEFAULT_SETTINGS } from '../js/store.js';

const S = { decimals: 3, feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10, tools: [] };
const HEAD = { title: 'V', o: 1, tool: '0101', mode: 'g96', vc: 150, g50: 4000 };
const A = { title: 'A', lines: ['G00 X30. Z2.', 'G01 Z-20. F0.2'], profile: 'TF' };

test('14.6: профиль «Goodway GLS-3000» — все значения станка пустые, ничего не придумано', () => {
  assert.equal(MACHINE_NAME, 'Goodway GLS-3000');
  for (const k of ['spindleMax', 'rapidX', 'rapidZ', 'travelX', 'travelZ', 'turretPos', 'chgX', 'chgZ', 'tailOn', 'tailOff', 'catchOn', 'catchOff']) assert.equal(DEFAULT_SETTINGS[k], null, k);
  assert.equal(DEFAULT_SETTINGS.machineName, 'Goodway GLS-3000');
  assert.equal(DEFAULT_SETTINGS.macroB, 'unknown');
  assert.equal(DEFAULT_SETTINGS.dpi, 'unknown');
  assert.equal(DEFAULT_SETTINGS.g10Checked, false);
  assert.ok(DEFAULT_PASSPORT);
});
test('14.6: макс. обороты 3000, запрос G50 S4000 → вывод G50 S3000 и красная плашка', () => {
  const r = buildProgramEx([A], HEAD, { ...S, spindleMax: 3000 });
  assert.ok(r.lines.includes('G50 S3000'), r.lines.join(' | '));
  assert.ok(!r.lines.some((l) => /G50 S4000/.test(l)));
  assert.ok(r.warnings.some((w) => w.level === 'bad' && /4000/.test(w.text) && /3000/.test(w.text)));
  assert.deepEqual(buildProgram([A], HEAD, { ...S, spindleMax: 3000 }), r.lines);
});
test('14.6: G50 в пределах станка не меняется и без плашек; предел не задан — жёлтое «проверка не выполнена»', () => {
  const ok = buildProgramEx([A], { ...HEAD, g50: 2500 }, { ...S, spindleMax: 3000 });
  assert.ok(ok.lines.includes('G50 S2500'));
  assert.equal(ok.warnings.length, 0);
  const none = buildProgramEx([A], HEAD, { ...S, spindleMax: null });
  assert.ok(none.lines.includes('G50 S4000'), 'без паспорта значение не трогаем');
  assert.ok(none.warnings.some((w) => w.level === 'warn' && /проверка не выполнена/i.test(w.text)));
});
test('14.6: clampG50', () => {
  assert.deepEqual(clampG50(4000, 3000), { value: 3000, clamped: true, checked: true });
  assert.deepEqual(clampG50(2000, 3000), { value: 2000, clamped: false, checked: true });
  assert.deepEqual(clampG50(4000, null), { value: 4000, clamped: false, checked: false });
});
test('14.6: ускоренные в м/мин → мм/мин; пустые → null; старые значения в мм/мин (≥ 500) читаются как есть', () => {
  assert.equal(rapidMmMin(15), 15000);
  assert.equal(rapidMmMin(''), null);
  assert.equal(rapidMmMin(null), null);
  assert.equal(rapidMmMin(10000), 10000);
  assert.deepEqual(machineOf({ rapidX: 12, rapidZ: 24 }).rapid, { x: 12000, z: 24000 });
  assert.equal(machineOf({ rapidX: 12, rapidZ: null }).rapid, null);
});
test('14.6: пустые ускоренные — время G00 помечено «не учтено»', () => {
  const exp = expandProgram(parseGcode('G97 S1000\nG00 X30. Z2.\nG01 Z-20. F0.2\nG00 X40.'));
  const sim = simulate(exp, { stock: { d: 30, length: 25, zFace: 0 }, step: 0.1 });
  const sum = summarize(sim, exp, { rapid: machineOf({}).rapid });
  assert.equal(sum.rapidSec, 0);
  assert.ok(sum.notes.some((n) => /G00/.test(n) && /не учтен/i.test(n)), sum.notes.join(' | '));
  const withR = summarize(sim, exp, { rapid: machineOf({ rapidX: 10, rapidZ: 10 }).rapid });
  assert.ok(withR.rapidSec > 0);
});
test('14.6: T1212 при 12 позициях проходит, T1313 — ошибка; число позиций не задано — «проверка не выполнена»', () => {
  const prog = (t) => `${t}\nG00 X30. Z2.\nG01 Z-5. F0.1`;
  const lv = (t, m) => analyze(prog(t), { profile: 'TF', machine: m }).checks.find((c) => c.id === 'turret');
  assert.equal(lv('T1212', { turretPos: 12 }).level, 'ok');
  const bad = lv('T1313', { turretPos: 12 });
  assert.equal(bad.level, 'bad');
  assert.match(bad.items[0].text, /13/);
  const skip = lv('T1212', { turretPos: null });
  assert.equal(skip.level, 'warn');
  assert.match(skip.items[0].text, /проверка не выполнена/i);
});
test('14.6: ходы X и Z — выход за ход красный, в пределах зелёный, не заданы — «проверка не выполнена»', () => {
  const prog = 'G00 X300. Z5.\nG01 Z-120. F0.2';
  const chk = (m) => analyze(prog, { profile: 'TF', machine: m }).checks.find((c) => c.id === 'travel');
  assert.equal(chk({ travelX: 400, travelZ: 500 }).level, 'ok');
  assert.equal(chk({ travelX: 250, travelZ: 500 }).level, 'bad');
  assert.equal(chk({ travelX: 400, travelZ: 100 }).level, 'bad');
  assert.match(chk({}).items[0].text, /проверка не выполнена/i);
  assert.equal(chk({}).level, 'warn');
});
test('14.6: DPI — числа без точки в программе: ровно по параметру, не задан — предупреждение', () => {
  const prog = 'G00 X30 Z2\nG01 Z-20 F0.2';
  const chk = (dpi) => analyze(prog, { profile: 'TF', machine: { dpi } }).checks.find((c) => c.id === 'nodot');
  assert.equal(chk('unknown').level, 'warn');
  assert.match(chk('unknown').items.map((i) => i.text).join(' '), /проверка не выполнена|не определён/i);
  assert.equal(chk('um').level, 'warn', 'микроны: значения читаются не как мм — всё равно замечание');
  assert.equal(chk('mm').level, 'ok');
  assert.equal(analyze('G00 X30. Z2.\nG01 Z-20. F0.2', { profile: 'TF', machine: { dpi: 'unknown' } }).checks.find((c) => c.id === 'nodot'), undefined);
});
test('14.6: Custom Macro B и G10 — пометки зависят от паспорта; номера параметров стойки не зашиты', () => {
  assert.match(rackNotes({ macroB: 'unknown', g10Checked: false }).macro, /не проверен/i);
  assert.equal(rackNotes({ macroB: 'yes', g10Checked: true }).macro, null);
  assert.match(rackNotes({ macroB: 'no' }).macro, /нет|отсутствует/i);
  assert.match(rackNotes({ g10Checked: false }).g10, /не проверен/i);
  assert.equal(rackNotes({ g10Checked: true }).g10, null);
  assert.match(rackNotes({ dpi: 'unknown' }).dpi, /руководств/i);
});
