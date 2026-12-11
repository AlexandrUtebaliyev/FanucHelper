// v0.2.1: п. 12.1 (сквозная нумерация N и P/Q), 12.2 (Ø заготовки), 12.3 (G42/G40 вокруг G70), 12.5 (граница патрона)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgram, duplicateN } from '../js/gcode/program.js';

import { analyze, worst } from '../js/gcode/check.js';
import { calcContour } from '../js/ui/contour.js';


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

// ---------- 12.5 ----------
test('12.5: граница не задана — проверка «не выполнена» (жёлтая, skipped)', () => {
  const k = analyze('G00 X50. Z2.\nG01 Z-100. F0.2', { profile: 'TF', stock: { d: 45 } }).checks.find((x) => x.id === 'chuck');
  assert.equal(k.level, 'warn');
  assert.equal(k.skipped, true);
  assert.match(k.items[0].text, /проверка не выполнена/);
});
test('12.5: запас до кулачков: срабатывает при Z < граница + запас', () => {
  const t = 'G00 X50. Z2.\nG01 Z-118. F0.2';
  const bad = analyze(t, { profile: 'TF', stock: { d: 45 }, chuckZ: -120, chuckMargin: 3 }).checks.find((x) => x.id === 'chuck');
  assert.equal(bad.level, 'bad');
  const ok = analyze(t, { profile: 'TF', stock: { d: 45 }, chuckZ: -120, chuckMargin: 1 }).checks.find((x) => x.id === 'chuck');
  assert.equal(ok.level, 'ok');
  const ok2 = analyze('G00 X50. Z2.\nG01 Z-110. F0.2', { profile: 'TF', stock: { d: 45 }, chuckZ: -120, chuckMargin: 3 }).checks.find((x) => x.id === 'chuck');
  assert.equal(ok2.level, 'ok');
});
test('12.5: запас по умолчанию 3', () => {
  const bad = analyze('G00 X50. Z2.\nG01 Z-118. F0.2', { profile: 'TF', stock: { d: 45 }, chuckZ: -120 }).checks.find((x) => x.id === 'chuck');
  assert.equal(bad.level, 'bad');
});
test('worst: пропущенные проверки не отменяют зелёный итог, но worst остаётся warn', () => {
  const a = analyze('G00 X50. Z2.\nG01 Z-10. F0.2', { profile: 'TF', stock: { d: 45 } });
  assert.equal(worst(a.checks), 'warn');
});
