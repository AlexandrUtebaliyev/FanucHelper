// Эталонные программы (п. 14.9): контрольная деталь из п. 12.4 и программа из двух инструментов (п. 14.3).
// Генерация одна для теста и для tests\update-golden.js; статус «проверено на стойке» — в status.json.
import { calcContour } from '../../js/ui/contour.js';
import groove from '../../js/ui/groove.js';
import { buildProgram } from '../../js/gcode/program.js';

const LIB = [
  { t: '0101', name: 'Prohodnoy DNMG', type: 'наружный проходной', shape: 'D', r: '0.8', kr: '93', tip: '3', vc: '200' },
  { t: '0202', name: 'Kanavochny 3 mm', type: 'канавочный/отрезной', r: '0.2', tip: '3', width: '3', vc: '100' },
];
const S = { decimals: 3, gsys: 'A', holder: 'rear', feedMode: 'G99', profile: 'TF', numbering: true, numStep: 10, compMode: 'cnc', tools: LIB, m01: true, coolOn: 'M08', coolOff: 'M09', chgMode: 'g28' };
const HEAD = { title: 'Sfera', o: 1001, tool: '0101', mode: 'g96', vc: 200, g50: 3000 };

// Контрольная деталь: сфера R15, шейка Ø20, M42×3, заготовка Ø45
const SPHERE = [
  { d: '0', z: '0', tag: 'G03 R15' }, { d: '30', z: '-15', tag: 'G03 R15' }, { d: '24', z: '-24', tag: 'G02 R10' },
  { d: '20', z: '-30', tag: '' }, { d: '20', z: '-37', tag: '' }, { d: '41.8', z: '-50', tag: '' }, { d: '41.8', z: '-110', tag: '' },
];
const SHAFT = [{ d: '20', z: '0', tag: '' }, { d: '20', z: '-15', tag: '' }, { d: '30', z: '-15', tag: '' }, { d: '30', z: '-40', tag: '' }, { d: '42', z: '-40', tag: '' }];
const V = (rows, x = {}) => ({ rows, cycle: 'G73', side: 'ext', dd: '1.5', e: '0.5', blank: '45', blankLen: '115', tool: '0101', u: '0.4', w: '0.1', fr: '0.25', ff: '0.1', ns: '10', nf: '60', zApp: '2', comp: true, r: '0.8', tip: '3', ...x });

function contourBlock(title, v) {
  const c = calcContour(v, S);
  if (c.err) throw new Error(title + ': ' + c.err);
  return { title, lines: c.code, profile: 'TF', meta: c.meta };
}
const build = (blocks, head = HEAD) => buildProgram(blocks, head, S);

export const CASES = {
  'sphere-g73': () => build([contourBlock('Sfera G73', V(SPHERE, { cycle: 'G73' }))]),
  'sphere-g71-type2': () => build([contourBlock('Sfera G71 II', V(SPHERE, { cycle: 'G71II', w: '0' }))], { ...HEAD, title: 'Sfera G71 II' }),
  'sphere-envelope': () => build([contourBlock('Sfera ENV', V(SPHERE, { cycle: 'ENV' }))], { ...HEAD, title: 'Sfera ENV' }),
  'two-tools': () => {
    const g = groove.calc({ width: 3, d0: 40, dBottom: 34, z: -20, grooveW: 8, dI: 1.5, dK: 2.5, e: 0.5, f: 0.08, anchor: 'left', relief: 0 }, S);
    return build([contourBlock('Val G71', V(SHAFT, { cycle: 'G71' })), { title: 'Kanavka', lines: g.code, profile: 'TF', meta: { tool: '0202' } }], { ...HEAD, title: 'Val 2 tools', o: 1002 });
  },
};
