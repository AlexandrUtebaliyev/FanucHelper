// Библиотека инструментов (п. 14.2): поля, задний вспомогательный угол, проверка. Чистые функции, без DOM.
export const INSERT_SHAPES = { C: 80, D: 55, V: 35, T: 60, W: 80, S: 90, R: null };
export const TOOL_TYPES = ['наружный проходной', 'расточной', 'резьбовой', 'канавочный/отрезной', 'сверло', 'центровка'];
const LEGACY_TYPE = { проходной: 'наружный проходной', канавочный: 'канавочный/отрезной' };
const TURNING = ['наружный проходной', 'расточной'];

const num = (v) => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const orNull = (n) => (Number.isFinite(n) ? n : null);

// Задний вспомогательный угол, градусы; вручную не вводится
export const auxAngle = ({ kr, ang }) => (Number.isFinite(kr) && Number.isFinite(ang) ? 180 - kr - ang : null);

// Позиция револьвера из слова T: 1212 → 12, 0101 → 1, «1» → 1
export function toolPosition(t) {
  const n = parseInt(String(t), 10);
  if (!Number.isFinite(n)) return NaN;
  return n >= 100 ? Math.floor(n / 100) : n;
}

// Запись библиотеки по слову T программы: T0101 → инструмент 0101 или 1
export function findTool(tools, T) {
  if (!Array.isArray(tools) || T === null || T === undefined || T === '') return null;
  const n = parseInt(T, 10);
  return tools.find((x) => [n, Math.floor(n / 100)].includes(parseInt(x.t, 10)) && String(x.t).padStart(4, '0').length) || null;
}

// Запись библиотеки (строки из формы) → числовая запись с вычисленными полями
export function normalizeTool(raw) {
  const shape = raw.shape && raw.shape in INSERT_SHAPES ? raw.shape : null;
  const ang = shape ? INSERT_SHAPES[shape] : orNull(num(raw.ang));
  const kr = orNull(num(raw.kr));
  return {
    t: String(raw.t ?? ''), name: raw.name || '', type: LEGACY_TYPE[raw.type] || raw.type || TOOL_TYPES[0],
    shape, ang, kr, r: orNull(num(raw.r)), tip: parseInt(raw.tip, 10) || 3,
    width: orNull(num(raw.width)), dia: orNull(num(raw.dia)), holderW: orNull(num(raw.holderW)),
    spindle: raw.spindle || 'M03', vc: orNull(num(raw.vc)), f: orNull(num(raw.f)),
    aux: auxAngle({ kr, ang }), pos: toolPosition(raw.t),
  };
}

// → { ok, errors, warnings }. positions — число позиций револьвера из паспорта станка (пусто — не проверяется)
export function validateTool(raw, { positions = null } = {}) {
  const t = normalizeTool(raw), errors = [], warnings = [];
  if (!String(raw.t ?? '').trim()) errors.push('Укажите номер T');
  else if (!(t.pos >= 1)) errors.push('Номер T не распознан: позиция должна быть 1 или больше');
  else if (Number.isFinite(Number(positions)) && Number(positions) > 0) {
    if (t.pos > Number(positions)) errors.push(`Позиция ${t.pos} больше числа позиций револьвера (${positions})`);
  } else warnings.push('Число позиций револьвера не задано — проверка не выполнена');
  if (raw.r !== undefined && raw.r !== '' && !(t.r >= 0)) errors.push('Радиус r не может быть отрицательным');
  if (raw.tip !== undefined && raw.tip !== '' && ![1, 2, 3, 4, 9].includes(parseInt(raw.tip, 10))) errors.push('Направление вершины: 1–4 или 9');
  if (raw.spindle && !['M03', 'M04'].includes(raw.spindle)) errors.push('Шпиндель: M03 или M04');
  if (t.type === 'сверло' && !(t.dia > 0)) errors.push('Для сверла укажите Ø');
  if (t.type === 'канавочный/отрезной' && !(t.width > 0)) errors.push('Для канавочного укажите ширину пластины');
  if (TURNING.includes(t.type) && (t.kr === null || t.ang === null) && t.shape !== 'R') warnings.push('Нет κr или формы пластины — проверки углов (п. 12.4, 13.3) не выполняются');
  return { ok: !errors.length, errors, warnings };
}
