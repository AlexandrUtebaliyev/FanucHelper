// v0.2.1: п. 12.1 (сквозная нумерация N и P/Q), 12.2 (Ø заготовки), 12.3 (G42/G40 вокруг G70), 12.5 (граница патрона)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProgram, duplicateN } from '../js/gcode/program.js';

import { analyze } from '../js/gcode/check.js';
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

// ---------- 12.1 ----------
test('12.1: ни один N в программе не повторяется (нумерация выключена и включена)', () => {
  const c = sphere();
  assert.ok(!c.err, c.err);
  for (const numbering of [false, true]) {
    const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, { ...S, numbering });
    assert.deepEqual(duplicateN(lines), [], 'numbering=' + numbering);
    const ns = nums(lines);
    assert.equal(new Set(ns).size, ns.length);
  }
});
test('12.1: P/Q цикла и G70 указывают на реальные кадры; ns раньше nf; первая строка G00 X0., последняя Z-110.', () => {
  const c = sphere();
  for (const numbering of [false, true]) {
    const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, { ...S, numbering });
    const cyc = lines.filter((l) => /\bG7[0-3]\b.*\bP\d+.*\bQ\d+/.test(l));
    assert.equal(cyc.length, 2); // G73 P Q и G70 P Q
    for (const l of cyc) {
      const p = +l.match(/\bP(\d+)/)[1], q = +l.match(/\bQ(\d+)/)[1];
      const ip = lines.findIndex((x) => new RegExp(`^N${p}\\s`).test(x)), iq = lines.findIndex((x) => new RegExp(`^N${q}\\s`).test(x));
      assert.ok(ip >= 0 && iq > ip, l);
      assert.match(lines[ip], /^N\d+ G00 X0\.$/);
      assert.match(lines[iq], /^N\d+ Z-110\.$/);
    }
  }
});
test('12.1: два контура в одной программе — свои номера, G70 каждого указывает на свой', () => {
  const c = sphere();
  const lines = buildProgram([{ title: 'A', lines: c.code, profile: 'TF' }, { title: 'B', lines: c.code, profile: 'TF' }], HEAD, S);
  assert.deepEqual(duplicateN(lines), []);
  const g70 = lines.filter((l) => /^(N\d+ )?G70 /.test(l));
  assert.equal(g70.length, 2);
  assert.notEqual(g70[0].match(/P\d+/)[0], g70[1].match(/P\d+/)[0]);
});
test('12.1: шапка с нумерацией не пересекается с контуром (старая коллизия N10)', () => {
  const c = sphere();
  const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, { ...S, numbering: true });
  assert.equal(lines.filter((l) => /^N10\b/.test(l)).length, 1);
  assert.equal(lines.filter((l) => /^N60\b/.test(l)).length, 1);
});
test('12.1: автопроверка — повтор N красная', () => {
  const a = analyze('N10 G00 X10.\nN20 G01 Z-5. F0.1\nN10 G00 X20.', { profile: 'TF' });
  const c = a.checks.find((x) => x.id === 'dupn');
  assert.equal(c.level, 'bad');
});
test('12.1: автопроверка — P/Q на несуществующий кадр красная', () => {
  const t = 'G00 X44. Z2.\nG71 U1.5 R0.5\nG71 P10 Q99 U0.4 W0.1 F0.25\nN10 G00 X18.\nN20 G01 Z-5.\nG70 P10 Q99';
  const c = analyze(t, { profile: 'TF', stock: { d: 42, zFace: 0 } }).checks.find((x) => x.id === 'pq');
  assert.equal(c.level, 'bad');
  assert.ok(c.items.length >= 1);
});
test('12.1: автопроверка — посторонняя строка внутри ns…nf красная', () => {
  const t = 'G00 X44. Z2.\nG71 U1.5 R0.5\nG71 P10 Q30 U0.4 W0.1 F0.25\nN10 G00 X18.\nM08\nN30 G01 Z-5.\nG70 P10 Q30';
  const c = analyze(t, { profile: 'TF', stock: { d: 42, zFace: 0 } }).checks.find((x) => x.id === 'foreign');
  assert.equal(c.level, 'bad');
  assert.equal(c.items[0].line, 5);
});
test('12.1: правильная программа — все три проверки зелёные', () => {
  const c = sphere();
  const lines = buildProgram([{ title: 'K', lines: c.code, profile: 'TF' }], HEAD, S);
  const a = analyze(lines.join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 } });
  for (const id of ['dupn', 'pq', 'foreign']) assert.equal(a.checks.find((x) => x.id === id).level, 'ok', id);
});

