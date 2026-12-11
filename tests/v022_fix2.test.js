// v0.2.2, правки к этапу 2 (PROMPT.md, п. 6–8): G71 тип II, огибающая + G73, перегенерация кода
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContour, checkMonotonic } from '../js/core/contour.js';
import { splitEnvelope } from '../js/core/envelope.js';
import { calcContour } from '../js/ui/contour.js';
import { analyze } from '../js/gcode/check.js';
import { numberProgram } from '../js/gcode/program.js';
import { parseGcode } from '../js/gcode/parse.js';
import { expandProgram } from '../js/sim/expand.js';
import { simulate } from '../js/sim/stock.js';
import { TEST_G71_II } from '../js/gcode/cycles.js';

const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: false, numStep: 10, compMode: 'cnc', tools: [] };
const V = (rows, x = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '', tool: '', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', ...x });
const SPHERE = [
  { d: '0', z: '0', tag: 'G03 R15' }, { d: '30', z: '-15', tag: 'G03 R15' }, { d: '24', z: '-24', tag: 'G02 R10' },
  { d: '20', z: '-30', tag: '' }, { d: '20', z: '-37', tag: '' }, { d: '41.8', z: '-50', tag: '' }, { d: '41.8', z: '-110', tag: '' },
];
const MONO = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: '' }, { d: '30', z: '-40', tag: '' }, { d: '42', z: '-40', tag: '' }];
const num = (rows) => rows.map((r) => ({ d: parseFloat(r.d), z: parseFloat(r.z), tag: r.tag }));
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const cycLine = (c, code) => c.code.find((l) => new RegExp('^' + code + ' U').test(l));

test('п.6: монотонность типа II — только Z к патрону', () => {
  const segs = buildContour(num(SPHERE)).segs;
  assert.equal(checkMonotonic(segs, { mode: 'G71II' }).ok, true);
  assert.equal(checkMonotonic(segs, { mode: 'G71' }).ok, false);
  const back = buildContour(num([{ d: '20', z: '0', tag: '' }, { d: '20', z: '-10', tag: '' }, { d: '30', z: '-5', tag: '' }])).segs;
  assert.equal(checkMonotonic(back, { mode: 'G71II' }).ok, false);
});
test('п.6: сфера + G71 тип II — первый кадр с X0. и Z, цикл G71, нет аварии монотонности', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G71II', w: '0' }), S);
  assert.ok(!c.err, c.err);
  assert.ok(cycLine(c, 'G71'));
  const first = c.code.find((l) => /^N10 /.test(l));
  assert.match(first, /X0\./); assert.match(first, /Z0\./);
  assert.equal(c.type2, true);
});
test('п.6: тип II — подсказка про припуск Δw и плашка «может отсутствовать на стойке», пока флаг выключен', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G71II', w: '0' }), S);
  assert.ok(c.warn.some((w) => /припуск по Z может зарезать стенку кармана/.test(w)));
  assert.ok(c.warn.some((w) => /тип II может отсутствовать на стойке/i.test(w)));
  assert.equal(c.testProgram, TEST_G71_II);
  const ok = calcContour(V(SPHERE, { cycle: 'G71II', w: '0' }), { ...S, g71t2Checked: true });
  assert.ok(!ok.warn.some((w) => /может отсутствовать/i.test(w)));
});
test('п.6: тестовая программа содержит контур V-кармана и пояснение PS0064', () => {
  assert.match(TEST_G71_II, /G71 P10 Q50/);
  assert.match(TEST_G71_II, /N10 G00 X20\. Z0\./);
});
test('п.6: тип II и контур, возвращающийся по Z, — красная ошибка', () => {
  const rows = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-10', tag: '' }, { d: '30', z: '-5', tag: '' }];
  const c = calcContour(V(rows, { cycle: 'G71II' }), S);
  assert.ok(c.err && /Z/.test(c.err));
});
test('п.6: тип I на контуре с карманом — ошибка и предложение «Тип II» / «Огибающая + G73»', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G71' }), S);
  assert.ok(c.err);
  assert.deepEqual(c.suggest, ['G71II', 'ENV']);
  assert.ok(!c.code, 'на экране не остаётся код G73');
});
test('п.6: автопроверка — первый кадр G71 с Z: красная, пока флаг выключен, и ок при включённом', () => {
  const text = 'G00 X44. Z2.\nG71 U1.5 R0.5\nG71 P10 Q20 U0.4 W0. F0.25\nN10 G00 X18. Z0.\nN20 G01 X30.\nG70 P10 Q20';
  assert.equal(analyze(text, { profile: 'TF' }).checks.find((x) => x.id === 'g71first').level, 'bad');
  assert.equal(analyze(text, { profile: 'TF', g71t2: true }).checks.find((x) => x.id === 'g71first').level, 'ok');
});
test('п.6 / 13.1: слои типа II заходят в V-карман; ход над карманом — G00', () => {
  const t = `G00 X30. Z2.
G71 U1. R0.5
G71 P10 Q50 U0. W0. F0.2
N10 G00 X20. Z0.
N20 G01 Z-10.
N30 X10. Z-15.
N40 X20. Z-20.
N50 Z-30.
G00 X30. Z2.`;
  const e = expandProgram(parseGcode(t), { stock: { d: 30 } });
  const inV = e.moves.filter((m) => m.kind === 'rough' && m.cycle === 'G71' && m.type === 'G01' && m.from.z <= -10 && m.to.z >= -20 && m.to.z < m.from.z && m.from.x < 20);
  assert.ok(inV.length > 0, 'ни один слой не вошёл в карман');
  const sim = simulate(e, { stock: { d: 30, length: 32 }, step: 0.05 });
  assert.ok(sim.stats.reduce((a, s) => a + s.area, 0) > 0);
  for (const m of e.moves) if (m.kind === 'rapid') assert.equal(m.type, 'G00');
});
test('п.7: огибающая контрольной детали — вершина → экватор Ø30 → прямая Ø30 → конус; монотонна', () => {
  const segs = buildContour(num(SPHERE)).segs;
  const sp = splitEnvelope(segs);
  assert.equal(sp.pockets.length, 1);
  near(sp.pockets[0].rTop, 15); near(sp.pockets[0].rBottom, 10);
  assert.equal(checkMonotonic(sp.env, { mode: 'G71' }).ok, true);
  const flat = sp.env.find((s) => s.type === 'line' && Math.abs(s.p.y - 15) < 1e-6 && Math.abs(s.q.y - 15) < 1e-6);
  assert.ok(flat && flat.p.x === -15);
});
test('п.7: Ø45, Δd 1.5, Δu 0.4 — для кармана Ø30 → Ø20 G73 получает U5.2 R4, G71 тип I на огибающей', () => {
  const c = calcContour(V(SPHERE, { cycle: 'ENV' }), S);
  assert.ok(!c.err, c.err);
  assert.ok(c.code.some((l) => /^G73 U5\.2 W0\. R4$/.test(l)), c.code.join('\n'));
  assert.ok(cycLine(c, 'G71'));
  assert.equal(c.code.filter((l) => /^G70 /.test(l)).length, 2);
  const a = analyze(['G00 X49. Z2.', ...c.code].join('\n'), { profile: 'TF', stock: { d: 45, zFace: 0 }, g71t2: false });
  assert.equal(a.checks.find((x) => x.id === 'g71first').level, 'ok');
});
test('п.7: P/Q всех контуров и обоих G70 подставляются по сквозной нумерации', () => {
  const c = calcContour(V(SPHERE, { cycle: 'ENV' }), S);
  const out = numberProgram([['O1', 'N5 G00 X10.'], c.code], { numbering: true, step: 10 }).flat();
  const pq = out.filter((l) => /G7[013] .*P\d+ Q\d+/.test(l)).map((l) => l.match(/P(\d+) Q(\d+)/).slice(1).map(Number));
  assert.equal(pq.length, 4);
  for (const [p, q] of pq) {
    assert.ok(out.some((l) => l.startsWith('N' + p + ' ')), 'нет N' + p);
    assert.ok(out.some((l) => l.startsWith('N' + q + ' ')), 'нет N' + q);
  }
  assert.deepEqual(pq[0], pq[2]); assert.deepEqual(pq[1], pq[3]);
});
test('п.7: сравнение трёх вариантов — проходы, путь, время, воздух; огибающая лучше G73 по всему контуру', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G73', blankLen: '112' }), S);
  assert.deepEqual(c.compare.map((x) => x.id), ['G73', 'G71II', 'ENV']);
  for (const x of c.compare) { assert.ok(x.passes > 0 && x.path > 0 && x.sec > 0); assert.ok(x.airPct >= 0); }
  const g73 = c.compare[0], env = c.compare[2];
  assert.ok(env.path < g73.path, `${env.path} < ${g73.path}`);
  assert.equal(c.compare.find((x) => x.current).id, 'G73');
});
test('п.8: смена G73 → G71 меняет первую строку цикла на G71 U.. R..', () => {
  const a = calcContour(V(MONO, { cycle: 'G73' }), S);
  const b = calcContour(V(MONO, { cycle: 'G71' }), S);
  assert.ok(cycLine(a, 'G73') && !cycLine(a, 'G71'));
  assert.ok(/^G71 U1\.5 R0\.5$/.test(cycLine(b, 'G71')));
  assert.ok(!cycLine(b, 'G73'));
  assert.equal(b.tag, 'G71');
});
test('п.8: наружный/внутренний, параметры и строки сразу меняют код', () => {
  const a = calcContour(V(MONO, { cycle: 'G71', dd: '1.5' }), S).code.join('|');
  assert.notEqual(a, calcContour(V(MONO, { cycle: 'G71', dd: '2' }), S).code.join('|'));
  assert.notEqual(a, calcContour(V(MONO.slice(0, 4), { cycle: 'G71' }), S).code.join('|'));
});
test('п.8: сфера не заставляет цикл становиться G73', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G71II', w: '0' }), S);
  assert.equal(c.tag, 'G71');
  assert.ok(!c.warn.some((w) => /автоматически переключён на G73/.test(w)));
});
test('п.6: тип II — F чистовая стоит уже на первой дуге контура (иначе G70 пойдёт без подачи)', () => {
  const c = calcContour(V(SPHERE, { cycle: 'G71II', w: '0' }), S);
  const i = c.code.findIndex((l) => /^N10 /.test(l));
  assert.match(c.code[i + 1], /^G03 .*F0\.1$/);
});
