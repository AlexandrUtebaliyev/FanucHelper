// v0.2.2, п. 14.5: G73, G76, G90, G92, G98, G99 трактуются только по выбранному профилю; автоопределение их не использует
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode } from '../js/gcode/parse.js';
import { analyze, detectProfile } from '../js/gcode/check.js';

const SAME = ['G73 P10 Q20 U1. W0.5 R3', 'G73 X10. Z-20. R2. Q3. F100.'];

test('14.5: программа только из G90, G73, G76 (и G92, G98, G99) — профиль «не определён»', () => {
  assert.equal(detectProfile('G90\nG73 X10. Z-20. R2. Q3.\nG76 P010060 Q50 R0.05'), null);
  assert.equal(detectProfile('G90 G98\nG92 X0. Z0.\nG99 G73 P10 Q20 U1. W0.5 R3'), null);
  assert.equal(detectProfile(''), null);
});
test('14.5: настоящие признаки профиля по-прежнему определяют TF и MF', () => {
  assert.equal(detectProfile('T0101\nG71 U1.5 R0.5\nG00 X10. W-2.'), 'TF');
  assert.equal(detectProfile('G90 G54\nT1 M06\nG43 Z50. H1\nG81 X0. Y0. Z-5. R2.'), 'MF');
  assert.equal(detectProfile('G90 G73 P10 Q20 U1. W0.5 R3\nT0101'), 'TF', 'G73/G90 не мешают, T0101 решает');
});
test('14.5: ничья признаков TF и MF — «не определён»', () => {
  assert.equal(detectProfile('T0101\nG54'), null);
});
test('14.5: analyze без профиля и с неопределённым текстом не гадает — undetermined', () => {
  const a = analyze('G90\nG73 X10. Z-20. R2. Q3.');
  assert.equal(a.undetermined, true);
  assert.equal(a.profile, null);
  assert.deepEqual(a.checks, []);
  assert.equal(analyze('G90\nG73 X10. Z-20. R2. Q3.', { profile: 'MF' }).undetermined, undefined);
});
test('14.5: один и тот же G73 разбирается по-разному: TF — цикл профиля, MF — сверление', () => {
  const tf = parseGcode('G00 X50. Z2.\nN10 G00 X20.\nN20 G01 Z-10.\nG73 P10 Q20 U1. W0.5 R3', { profile: 'TF' });
  assert.ok(tf.cycles.some((c) => c.code === 'G73' && c.p === 10), 'TF: цикл G73 с P/Q');
  assert.ok(!tf.moves.some((m) => m.type === 'CYCLE'));
  const mf = parseGcode('G90 G54\nG00 X0. Y0. Z50.\nG98 G73 X10. Y10. Z-20. R2. Q3. F100.\nG80', { profile: 'MF' });
  assert.ok(mf.moves.some((m) => m.type === 'CYCLE' && m.code === 'G73'), 'MF: сверление G73');
  assert.ok(!mf.cycles.some((c) => c.code === 'G73'));
});
test('14.5: G76 — резьбовой цикл на TF и чистовое растачивание на MF', () => {
  const tf = parseGcode('G00 X30. Z5.\nG76 P010060 Q50 R0.05\nG76 X28. Z-20. P975 Q300 F1.5', { profile: 'TF' });
  assert.ok(tf.cycles.some((c) => c.code === 'G76'));
  assert.ok(!tf.moves.some((m) => m.type === 'CYCLE'));
  const mf = parseGcode('G90 G54\nG00 X0. Y0. Z50.\nG98 G76 X10. Y10. Z-20. R2. Q0.2 F100.\nG80', { profile: 'MF' });
  assert.ok(mf.moves.some((m) => m.type === 'CYCLE' && m.code === 'G76'));
  assert.ok(!mf.cycles.some((c) => c.code === 'G76'));
});
test('14.5: G90 — цикл точения на TF и абсолютные координаты на MF', () => {
  const tf = parseGcode('G00 X40. Z2.\nG90 X30. Z-20. F0.2', { profile: 'TF' });
  assert.ok(tf.cycles.some((c) => c.code === 'G90'));
  const mf = parseGcode('G90 G54\nG00 X10. Y10. Z5.\nG01 X20. Y20. F100.', { profile: 'MF' });
  assert.equal(mf.cycles.length, 0);
  assert.equal(mf.moves[mf.moves.length - 1].to.x, 20, 'абсолютный X');
});
test('14.5: G92 — резьбовой цикл на TF; на MF — установка координат, не перемещение и не цикл', () => {
  const tf = parseGcode('G00 X30. Z5.\nG92 X28. Z-20. F1.5', { profile: 'TF' });
  assert.ok(tf.cycles.some((c) => c.code === 'G92'));
  const mf = parseGcode('G90\nG00 X10. Y10. Z5.\nG92 X0. Y0. Z0.\nG01 X5. Y5. F100.', { profile: 'MF' });
  assert.equal(mf.cycles.length, 0);
  assert.equal(mf.moves.length, 2, 'G92 не создаёт перемещения: только G00 и G01');
  assert.equal(mf.moves.filter((m) => m.type === 'G92').length, 0);
});
test('14.5: G98/G99 — подача на TF, возврат в плоскость на MF', () => {
  const tf = parseGcode('G98\nG00 X30. Z5.\nG01 Z-10. F100.\nG99\nG01 Z-20. F0.1', { profile: 'TF' });
  assert.equal(tf.moves[1].feedMode, 'G98');
  assert.equal(tf.moves[2].feedMode, 'G99');
  const mf = parseGcode('G90 G54\nG00 X0. Y0. Z50.\nG99 G81 X10. Y10. Z-5. R2. F100.\nG98 X20. Y10.\nG80', { profile: 'MF' });
  const cyc = mf.moves.filter((m) => m.type === 'CYCLE');
  assert.deepEqual(cyc.map((m) => m.retract), ['G99', 'G98']);
});
test('14.5: проверки профиля — G98 последнего кадра цикла только на MF, не на TF', () => {
  const tf = analyze('G98\nG00 X30. Z5.\nG01 Z-10. F100.', { profile: 'TF' });
  assert.equal(tf.checks.find((c) => c.id === 'g98'), undefined);
  const mf = analyze('G90 G54\nG00 X0. Y0. Z50.\nG99 G81 X10. Y10. Z-5. R2. F100.\nG80', { profile: 'MF' });
  assert.ok(mf.checks.find((c) => c.id === 'g98'));
});
