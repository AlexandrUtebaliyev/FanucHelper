// Паспорт станка и стойки (п. 14.6). Чистые функции, без DOM. Значения станка не придумываются: пусто = проверка не выполняется.
export const MACHINE_NAME = 'Goodway GLS-3000';

// Что входит в паспорт (ключи настроек): станок и стойка; значения по умолчанию пустые
export const DEFAULT_PASSPORT = {
  machine: ['spindleMax', 'rapidX', 'rapidZ', 'travelX', 'travelZ', 'turretPos', 'chgMode', 'chgX', 'chgZ', 'coolOn', 'coolOff', 'tailOn', 'tailOff', 'catchOn', 'catchOff'],
  rack: ['gsys', 'dpi', 'macroB', 'g71t2Checked', 'g10Checked', 'simVerified'],
};

const pos = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };

// Ускоренная подача: паспорт хранит м/мин; значения ≥ 500 — прежние мм/мин (до v0.2.3), читаются как есть
export const rapidMmMin = (v) => { const n = pos(v); return n === null ? null : n >= 500 ? n : n * 1000; };

// Срез паспорта для расчётов: { rapid, spindleMax, travelX, travelZ, turretPos, dpi }
export function machineOf(s = {}) {
  const x = rapidMmMin(s.rapidX), z = rapidMmMin(s.rapidZ);
  return { rapid: x && z ? { x, z } : null, spindleMax: pos(s.spindleMax), travelX: pos(s.travelX), travelZ: pos(s.travelZ), turretPos: pos(s.turretPos), dpi: s.dpi || 'unknown' };
}

// G50 S не выше предела станка; предел не задан — значение не трогаем, проверка не выполнена
export function clampG50(requested, spindleMax) {
  const max = pos(spindleMax);
  if (max === null) return { value: requested, clamped: false, checked: false };
  return requested > max ? { value: max, clamped: true, checked: true } : { value: requested, clamped: false, checked: true };
}

// Пометки по стойке: Custom Macro B, формат G10, чтение чисел без точки. null — пометка не нужна
export function rackNotes(s = {}) {
  return {
    macro: s.macroB === 'yes' ? null : s.macroB === 'no' ? 'Custom Macro B на стойке отсутствует — макросы G65 не заработают.' : 'Custom Macro B не проверен на стойке — сначала выполните макрос в графике или на холостом ходу.',
    g10: s.g10Checked ? null : 'Формат G10 для коррекций не проверен на станке — сверить по руководству 0i-F.',
    dpi: s.dpi === 'mm' || s.dpi === 'um' ? null : 'Как стойка читает число без точки, не указано — сверить по руководству параметров 0i-F.',
  };
}
