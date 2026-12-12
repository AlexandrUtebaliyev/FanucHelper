// Циклы токарной стойки 0i-TF (система G-кодов A). Возвращают массив строк без номеров N.
import { fmt, word, diaWord, micro, int, pad2, join } from './format.js';
import { threadHeightMicrons, threadDepth } from '../core/thread.js';

// В системах B/C коды циклов другие. Данных для их безопасной генерации нет — не выводим ничего.
export function assertSystemA(gsys) {
  if (gsys && gsys !== 'A') {
    throw new Error('Выбрана система G-кодов ' + gsys + ': генерация циклов пока поддержана только для системы A (см. TODO_DATA.md). Переключите систему в настройках.');
  }
}

const ANGLES = [0, 29, 30, 55, 60, 80];

// G76 — многопроходная нарезка резьбы (два блока). Q и P в микронах, без точки.
export function g76Lines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { P, D, external = true, zStart = 0, zEnd, finishPasses = 2, runout = P, angle = 60, firstCut, minCut = 0.1, finishAllow = 0.05, starts = 1 } = o;
  if (!(P > 0) || !(D > 0)) throw new Error('Не заданы диаметр и шаг резьбы');
  if (!Number.isFinite(zEnd)) throw new Error('Не задана конечная точка резьбы по Z');
  if (!ANGLES.includes(angle)) throw new Error('Угол профиля G76: допустимы ' + ANGLES.join(', '));
  if (!(finishPasses >= 1 && finishPasses <= 99)) throw new Error('Чистовых проходов 1…99');
  const rr = Math.max(0, Math.min(99, Math.round(runout / (0.1 * P))));
  const h = threadDepth(P, external);
  const xFinal = external ? D - 2 * h : D;
  const xStart = external ? D + 2 : D - 2 * h - 2;
  const lead = P * starts;
  const zApproach = zStart + Math.max(3 * lead, 3);
  const kMicro = threadHeightMicrons(P, external);
  const fc = firstCut > 0 ? firstCut : Math.max(0.1, h / 4);
  const lines = [];
  for (let s = 0; s < starts; s++) {
    if (starts > 1) lines.push(`(ZAHOD ${s + 1})`);
    lines.push(join('G00', word('X', xStart, dec), word('Z', zApproach + s * P, dec)));
    lines.push(join('G76', 'P' + pad2(finishPasses) + pad2(rr) + pad2(angle), 'Q' + micro(minCut), word('R', finishAllow, dec)));
    lines.push(join('G76', word('X', xFinal, dec), word('Z', zEnd, dec), 'R0.', 'P' + kMicro, 'Q' + micro(fc), word('F', lead, dec)));
  }
  return lines;
}

// G92 — резьбовой цикл, строка на каждый проход. xs — диаметры проходов.
export function g92Lines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { P, D, external = true, zStart = 0, zEnd, xs, finishPasses = 1, starts = 1 } = o;
  if (!xs || !xs.length) throw new Error('Нет проходов резьбы');
  const h = threadDepth(P, external);
  const xStart = external ? D + 2 : D - 2 * h - 2;
  const lead = P * starts;
  const zApproach = zStart + Math.max(3 * lead, 3);
  const lines = [];
  for (let s = 0; s < starts; s++) {
    if (starts > 1) lines.push(`(ZAHOD ${s + 1})`);
    lines.push(join('G00', word('X', xStart, dec), word('Z', zApproach + s * P, dec)));
    xs.forEach((x, i) => lines.push(i === 0 ? join('G92', word('X', x, dec), word('Z', zEnd, dec), word('F', lead, dec)) : word('X', x, dec)));
    for (let i = 0; i < finishPasses; i++) lines.push(word('X', xs[xs.length - 1], dec));
    lines.push(join('G00', word('X', xStart, dec)));
  }
  return lines;
}

// ---------- G71 / G72 / G73 + G70 ----------
import { buildContour, contourBlocks, checkMonotonic, reverseSegs } from '../core/contour.js';
import { word as _w } from './format.js';
import { splitEnvelope } from '../core/envelope.js';

// Тестовая программа: проверка типа II на стойке (п. 6 правок)
export const TEST_G71_II = ['O9990 (TEST G71 TYPE II)', 'G00 X30. Z2.', 'G71 U1. R0.5', 'G71 P10 Q50 U0. W0. F0.2', 'N10 G00 X20. Z0.', 'N20 G01 Z-10.', 'N30 X10. Z-15.', 'N40 X20. Z-20.', 'N50 Z-30.', 'M30'].join('\n');

// rows — таблица контура; возвращает { lines, warn, segs } или бросает Error (код не выводится)
export function roughingLines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { rows, cycle = 'G71', side = 'ext', holder = 'rear', dd, e, u, w, fRough, fFinish, blank, ns = 10, nf = 60, zApproach = 2 } = o;
  if (!(nf > ns)) throw new Error('Номер N конца контура должен быть больше номера начала');
  if (!(dd > 0) || !(e >= 0)) throw new Error('Задайте глубину прохода Δd > 0 и отвод e ≥ 0');
  if (!(fRough > 0) || !(fFinish > 0)) throw new Error('Задайте подачи: черновую и чистовую');
  if (!(blank > 0)) throw new Error(side === 'int' ? 'Задайте Ø предварительного отверстия' : 'Задайте Ø заготовки');
  const built = buildContour(rows, { holder, side });
  if (built.errors.length) throw new Error(built.errors[0]);
  let segs = built.segs;
  const warn = [];
  const maxD = Math.max(...rows.map((r) => r.d));
  const minD = Math.min(...rows.map((r) => r.d));
  if (side === 'ext' && maxD > blank + 1e-9) warn.push(`Ø контура ${fmt(maxD, 3)} больше заготовки ${fmt(blank, 3)}`);
  if (side === 'int' && minD < blank - 1e-9) warn.push(`Ø контура ${fmt(minD, 3)} меньше отверстия ${fmt(blank, 3)}`);
  const type2 = !!o.type2 && cycle === 'G71';
  if (type2) {
    const mono = checkMonotonic(segs, { mode: 'G71II', side: side === 'int' ? 'int' : 'ext' });
    if (!mono.ok) throw new Error('G71 тип II: контур должен идти только к патрону по Z, а на участке ' + (mono.issues[0].index + 1) + ' Z возвращается назад. Выберите G73');
  } else if (cycle !== 'G73') {
    const mono = checkMonotonic(cycle === 'G72' ? reverseSegs(segs) : segs, { mode: cycle, side: side === 'int' ? 'int' : 'ext' });
    if (!mono.ok) throw new Error(`${mono.issues[0].text}. Для такого профиля G71/G72 не подходят — выберите G73`);
  }
  const finishSegs = typeof o.transform === 'function' ? o.transform(segs) : segs; // ручная компенсация r
  const clear = Math.max(e, 1);
  const startX = side === 'int' ? blank - 2 * clear : blank + 2 * clear;
  const uVal = side === 'int' ? -Math.abs(u ?? 0) : Math.abs(u ?? 0);
  const body = contourBlocks(finishSegs, { dec, holder, mode: cycle === 'G72' ? 'G72' : 'G71', ns, nf, fFinish, startX, startZ: zApproach, type2 });
  const lines = [join('G00', _w('X', startX, dec), _w('Z', zApproach, dec))];
  if (cycle === 'G71') {
    lines.push(join('G71', _w('U', dd, dec), _w('R', e, dec)));
    lines.push(join('G71', 'P' + ns, 'Q' + nf, _w('U', uVal, dec), _w('W', w ?? 0, dec), _w('F', fRough, dec)));
  } else if (cycle === 'G72') {
    lines.push(join('G72', _w('W', dd, dec), _w('R', e, dec)));
    lines.push(join('G72', 'P' + ns, 'Q' + nf, _w('U', uVal, dec), _w('W', w ?? 0, dec), _w('F', fRough, dec)));
  } else {
    const radial = Math.abs(blank - (side === 'int' ? maxD : minD)) / 2 + Math.abs(u ?? 0) / 2;
    const passes = Math.max(1, Math.ceil(radial / dd));
    warn.push('G73: припуск и число проходов рассчитаны ориентировочно (Δi = перепад Ø/2 + припуск, R = Δi/Δd). Проверьте в графике: цикл идёт по эквидистантам контура.');
    lines.push(join('G73', _w('U', side === 'int' ? -radial : radial, dec), _w('W', 0, dec), 'R' + passes));
    lines.push(join('G73', 'P' + ns, 'Q' + nf, _w('U', uVal, dec), _w('W', w ?? 0, dec), _w('F', fRough, dec)));
  }
  lines.push(...body);
  if (o.compG) lines.push(join('G00', o.compG, _w('X', startX, dec), _w('Z', zApproach, dec)));
  lines.push(join('G70', 'P' + ns, 'Q' + nf, _w('F', fFinish, dec)));
  if (o.compG) lines.push(join('G40', 'G00', _w('X', startX, dec)));
  return { lines, warn, segs, startX };
}

// ---------- G75 канавка / отрезка, G74 сверление по оси ----------
// Δi, Δk — в микронах целыми без точки. Δd (отвод на дне) — только 0: формат R второго блока нужно сверить с руководством.
export function g75Lines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { width, d0, dBottom, z, grooveW, dI, dK, e = 0.5, f, anchor = 'left', relief = 0 } = o;
  if (!(width > 0)) throw new Error('Задайте ширину пластины');
  if (!(d0 > dBottom) || !(dBottom >= 0)) throw new Error('Ø начала должен быть больше Ø дна канавки');
  if (!(grooveW >= width - 1e-9)) throw new Error('Ширина канавки меньше ширины пластины');
  if (!(dI > 0) || !(dK > 0)) throw new Error('Задайте шаги Δi и Δk больше 0');
  if (dK >= width) throw new Error('Шаг по Z (Δk) должен быть меньше ширины пластины, иначе останутся гребни');
  if (!(f > 0)) throw new Error('Задайте подачу F');
  if (relief) throw new Error('Отвод на дне Δd: формат R второго блока G75 нужно сверить с руководством — оставьте 0');
  const z1 = z, z2 = z - grooveW; // правый (к торцу) и левый (к патрону) края канавки
  const zStart = anchor === 'left' ? z1 - width : z1;
  const zEnd = anchor === 'left' ? z2 : z2 + width;
  return [
    join('G00', word('X', d0 + 2, dec), word('Z', zStart, dec)),
    join('G75', word('R', e, dec)),
    join('G75', word('X', dBottom, dec), word('Z', zEnd, dec), 'P' + micro(dI), 'Q' + micro(dK), word('F', f, dec)),
    join('G00', word('X', d0 + 2, dec)),
  ];
}

export function g74Lines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { D, depth, peck, e = 1, f, vc, rpm, zStart = 2 } = o;
  if (!(D > 0) || !(depth > 0)) throw new Error('Задайте Ø сверла и глубину');
  if (!(peck > 0)) throw new Error('Задайте клевок Δk больше 0');
  if (!(f > 0)) throw new Error('Задайте подачу F');
  const zEnd = -depth; // п. 14.4: глубина — до кончика сверла; заборный конус 0.3·D (118°) только подсказкой на экране
  const S = rpm > 0 ? rpm : vc > 0 ? Math.round((1000 * vc) / (Math.PI * D)) : 0;
  if (!(S > 0)) throw new Error('Задайте обороты или Vc');
  return [
    join('G97', 'S' + int(S), 'M03'),
    join('G00', word('X', 0, dec), word('Z', zStart, dec)),
    join('G74', word('R', e, dec)),
    join('G74', word('Z', zEnd, dec), 'Q' + micro(peck), word('F', f, dec)),
    join('G00', word('Z', zStart, dec)),
  ];
}

// Огибающая G71 тип I + G73 по карману + два G70 (вместе они дают полный контур) — п. 7 правок.
// Только наружные контуры. G73: Δi = (R верха кармана − R дна) + Δu/2, R = ⌈Δi/Δd⌉.
export function envelopeLines(o) {
  assertSystemA(o.gsys);
  const dec = o.dec ?? 3;
  const { rows, side = 'ext', holder = 'rear', dd, e, u, w, fRough, fFinish, blank, zApproach = 2 } = o;
  if (side !== 'ext') throw new Error('Огибающая + G73 пока только для наружных контуров');
  if (!(dd > 0) || !(e >= 0)) throw new Error('Задайте глубину прохода Δd > 0 и отвод e ≥ 0');
  if (!(fRough > 0) || !(fFinish > 0)) throw new Error('Задайте подачи: черновую и чистовую');
  if (!(blank > 0)) throw new Error('Задайте Ø заготовки');
  const built = buildContour(rows, { holder, side });
  if (built.errors.length) throw new Error(built.errors[0]);
  const sp = splitEnvelope(built.segs);
  if (!sp.pockets.length) throw new Error('В контуре нет карманов — огибающая не нужна, подойдёт обычный G71');
  if (sp.pockets.length > 1) throw new Error('Карманов больше одного: огибающая + G73 пока работает с одним — разбейте контур вручную');
  const pk = sp.pockets[0];
  const clear = Math.max(e, 1), startX = blank + 2 * clear, uVal = Math.abs(u ?? 0);
  const warn = [];
  const di = pk.rTop - pk.rBottom + uVal / 2;
  const passes = Math.max(1, Math.ceil(di / dd - 1e-9));
  const common = { dec, holder, fFinish, startX, startZ: zApproach };
  const lines = [join('G00', _w('X', startX, dec), _w('Z', zApproach, dec))];
  lines.push(join('G71', _w('U', dd, dec), _w('R', e, dec)));
  lines.push(join('G71', 'P10', 'Q20', _w('U', uVal, dec), _w('W', w ?? 0, dec), _w('F', fRough, dec)));
  lines.push(...contourBlocks(sp.env, { ...common, ns: 10, nf: 20 }));
  lines.push(join('G00', _w('X', startX, dec), _w('Z', zApproach, dec)));
  lines.push(join('G73', _w('U', di, dec), _w('W', 0, dec), 'R' + passes));
  lines.push(join('G73', 'P30', 'Q40', _w('U', uVal, dec), _w('W', w ?? 0, dec), _w('F', fRough, dec)));
  lines.push(...contourBlocks(pk.segs, { ...common, ns: 30, nf: 40 }));
  if (o.compG) lines.push(join('G00', o.compG, _w('X', startX, dec), _w('Z', zApproach, dec)));
  lines.push(join('G70', 'P10', 'Q20', _w('F', fFinish, dec)));
  lines.push(join('G70', 'P30', 'Q40', _w('F', fFinish, dec)));
  if (o.compG) lines.push(join('G40', 'G00', _w('X', startX, dec)));
  warn.push('Огибающая: G71 тип I проходит по профилю, где карман заменён прямой Ø' + fmt(pk.rTop * 2, 3) + ', G73 снимает только карман (Δi ' + fmt(di, 3) + ', ' + passes + ' пр.), два G70 вместе чистовые по полному контуру.');
  return { lines, warn, segs: built.segs, startX, pocket: pk };
}
