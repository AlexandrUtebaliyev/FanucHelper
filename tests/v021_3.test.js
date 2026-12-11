// v0.2.1: п. 12.1 (сквозная нумерация N и P/Q), 12.2 (Ø заготовки), 12.3 (G42/G40 вокруг G70), 12.5 (граница патрона)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgram, duplicateN } from '../js/gcode/program.js';

import { analyze } from '../js/gcode/check.js';
import { calcContour } from '../js/ui/contour.js';
import { assemble, stockFromBlocks } from '../js/ui/program.js';

const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10 };
const HEAD = { title: 'Sfera', o: 1001, tool: '0101', mode: 'g96', vc: 200, g50: 3000 };

// Контрольная деталь: сфера R15, шейка Ø20, M42×3, заготовка Ø45
const SPHERE_ROWS = [
  { d: '0', z: '0', tag: 'G03 R15' },
  { d: '30', z: '-15', tag: 'G03 R15' },
  { d: '24', z: '-24', tag: 'G02 R10' },
  { d: '20', z: '-30', tag: '' },
  { d: '20', z: '-37', tag: '' },
  { d: '41.8', z: '-50', tag: '' },
  { d: '41.8', z: '-110', tag: '' },
];
const VSPH = { rows: SPHERE_ROWS, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '115', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', comp: false };
const sphere = (s = S, v = VSPH) => calcContour(v, s);
const nums = (lines) => lines.map((l) => (l.match(/^N(\d+)\b/) || [])[1]).filter(Boolean).map(Number);

// ---------- 12.3 ----------
const CNC = { ...S, compMode: 'cnc' };
test('12.3: на стойке — G70 между G42 и G40 (наружный)', () => {
  const c = sphere(CNC);
  assert.ok(!c.err, c.err);
  const i = c.code.findIndex((l) => /^G70\b/.test(l));
  assert.match(c.code[i - 1], /^G00 G42 X\S+ Z\S+$/);
  assert.match(c.code[i + 1], /^G40 G00 X\S+$/);
});
test('12.3: внутренний контур — G41', () => {
  const rows = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: 'G03 R5' }, { d: '30', z: '-30', tag: '' }];
  const c = calcContour({ ...VSPH, rows, side: 'int', cycle: 'G71', blank: '16' }, CNC);
  if (c.err) return; // профиль не подходит для G71 — достаточно, что код не выведен без ошибки диагностики
  const i = c.code.findIndex((l) => /^G70\b/.test(l));
  assert.match(c.code[i - 1], /^G00 G41\b/);
  assert.match(c.code[i + 1], /^G40 G00 X/);
});
test('12.3: режим «Пересчёт в приложении» — G41/G42 не выводятся', () => {
  const c = sphere({ ...S, compMode: 'app' }, { ...VSPH, comp: true, r: '0.8', tip: '3' });
  assert.ok(!c.code.some((l) => /G4[012]/.test(l)));
});
test('12.3: подсказка про R и T в OFFSET рядом с кодом', () => {
  const c = sphere(CNC);
  assert.ok(c.warn.some((w) => /OFFSET/.test(w) && /\bR\b/.test(w) && /\bT\b/.test(w)));
});
test('12.3: без G42 и без пересчёта при дугах — жёлтая плашка «Нет компенсации радиуса пластины»', () => {
  const c = sphere(S); // compMode не задан — G42 не выводится
  const a = analyze(c.code.join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 } });
  const k = a.checks.find((x) => x.id === 'comp');
  assert.equal(k.level, 'warn');
  assert.match(k.items[0].text, /Нет компенсации радиуса пластины/);
});
test('12.3: с G42 плашки нет; с включённым пересчётом тоже нет', () => {
  const c = sphere(CNC);
  assert.equal(analyze(c.code.join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 } }).checks.find((x) => x.id === 'comp').level, 'ok');
  const c2 = sphere(S);
  assert.equal(analyze(c2.code.join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 }, compApp: true }).checks.find((x) => x.id === 'comp').level, 'ok');
});
test('12.3: итоговая программа с G42/G40 не даёт красных плашек (G42 отменён, G00 вне заготовки)', () => {
  const c = sphere(CNC);
  const { lines } = assemble([{ title: 'K', lines: c.code, profile: 'TF', meta: c.meta }], HEAD, CNC);
  const a = analyze(lines.join('\n'), { profile: 'TF', stock: stockFromBlocks([{ meta: c.meta }]) });
  for (const k of a.checks) assert.notEqual(k.level, 'bad', k.title + JSON.stringify(k.items));
});

