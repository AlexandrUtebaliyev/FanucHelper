// v0.2.1: п. 12.1 (сквозная нумерация N и P/Q), 12.2 (Ø заготовки), 12.3 (G42/G40 вокруг G70), 12.5 (граница патрона)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgram, duplicateN } from '../js/gcode/program.js';

import { analyze } from '../js/gcode/check.js';
import { calcContour } from '../js/ui/contour.js';
import { stockFromBlocks } from '../js/ui/program.js';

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

// ---------- 12.2 ----------
test('12.2: «В программу» передаёт метаданные блока, сборщик берёт Ø заготовки оттуда', () => {
  const c = sphere();
  assert.deepEqual({ blank: c.meta.blank, blankLen: c.meta.blankLen, side: c.meta.side }, { blank: 45, blankLen: 115, side: 'ext' });
  const st = stockFromBlocks([{ title: 'K', lines: c.code, meta: c.meta }]);
  assert.equal(st.d, 45);
  assert.equal(st.length, 115);
  assert.ok(!st.guessed);
});
test('12.2: без метаданных Ø берётся из точки подвода первого цикла G71/G72/G73 — с пометкой', () => {
  const c = sphere();
  const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, S);
  const a = analyze(lines.join('\n'), { profile: 'TF' });
  const g00 = a.checks.find((x) => x.id === 'g00');
  assert.notEqual(g00.level, 'warn');
  assert.match(g00.note, /точки подвода/);
  const st = stockFromBlocks([{ title: 'K', lines: c.code }]);
  assert.equal(st, null);
});
test('12.2: с известным Ø проверка G00 выполняется без пометки', () => {
  const c = sphere();
  const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, S);
  const g00 = analyze(lines.join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 } }).checks.find((x) => x.id === 'g00');
  assert.equal(g00.level, 'ok');
  assert.ok(!g00.note);
});
test('12.2: Ø заготовки меньше максимального Ø контура — жёлтое предупреждение до отправки', () => {
  const c = sphere(S, { ...VSPH, blank: '40' });
  assert.ok(c.warn.some((w) => /больше заготовки/.test(w)));
});

