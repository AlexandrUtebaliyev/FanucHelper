// localStorage с try/catch. В node (тесты) localStorage нет — возвращаются значения по умолчанию.
const PFX = 'fh.';
export function load(key, def) {
  try {
    const s = localStorage.getItem(PFX + key);
    return s == null ? def : JSON.parse(s);
  } catch { return def; }
}
export function save(key, val) {
  try { localStorage.setItem(PFX + key, JSON.stringify(val)); return true; } catch { return false; }
}

export const DEFAULT_SETTINGS = {
  profile: 'TF',        // TF | MF
  gsys: 'A',            // A | B | C
  holder: 'rear',       // rear | front
  decimals: 3,
  feedMode: 'G99',      // TF: G99 | G98
  progNo: 1001,
  compMode: 'cnc',      // компенсация радиуса пластины: cnc — G41/G42 на стойке, app — пересчёт в приложении (п. 3.4)
  chuckMargin: 3,       // запас до кулачков, мм
  chuckZ: null,         // граница патрона по Z (отрицательное число), null = не задана
  g71t2Checked: false,  // G71 тип II проверен на станке тестовой программой (п. 6 правок)
  simVerified: false,   // симуляция по проходам сверена со стойкой (п. 13, ставится вручную)
  rapidX: null,         // паспорт: ускоренная подача по X, м/мин; пусто — время G00 не учтено (прежние значения ≥ 500 читаются как мм/мин)
  rapidZ: null,         // паспорт: ускоренная подача по Z, м/мин
  machineName: 'Goodway GLS-3000', // профиль станка (п. 14.6), значения пустые
  travelX: null, travelZ: null, // ходы станка, мм (X — по диаметру); пусто — проверка не выполняется
  tailOn: null, tailOff: null, catchOn: null, catchOff: null, // M-коды задней бабки и уловителя, если есть
  dpi: 'unknown',       // как стойка читает число без точки: mm | um | unknown
  macroB: 'unknown',    // Custom Macro B: yes | no | unknown
  g10Checked: false,    // формат G10 для коррекций проверен на станке
  chgMode: 'g28',       // точка смены инструмента: g28 — G28 U0. W0., g00 — G00 X.. Z.. из chgX/chgZ (п. 14.3, паспорт станка 14.6)
  chgX: null, chgZ: null,
  m01: true,            // M01 между инструментами
  coolOn: 'M08',        // M-коды СОЖ: по умолчанию M08/M09, сверить по паспорту станка
  coolOff: 'M09',
  turretPos: null,      // число позиций револьвера (паспорт станка, п. 14.6); null — проверка T не выполняется
  holderW: 25,          // условная ширина державки для проверки зарезов, мм
  simStep: 0.05,        // шаг растра заготовки в симуляции, мм
  spindleMax: null,     // паспорт: максимум оборотов шпинделя, об/мин (верхний предел G50 S); пусто — не ограничивается
  refTrim: false,       // G28 U0 W0 / G28 X0 Y0 в шапке и концовке (опционально)
  numbering: false, numStep: 10,
  homeXY: false,        // MF: G28 X0 Y0 в концовке
  anchor: 'left',       // G75: точка привязки пластины left | right
  tools: [],            // {t, name, type, shape, r, kr, tip, width, dia, holderW, spindle, vc, f} — п. 14.2
};
export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...load('settings', {}) });
export const setSettings = (patch) => save('settings', { ...getSettings(), ...patch });

// История и избранное
export const getRecent = () => load('recent', []);
export function pushRecent(item) {
  const list = getRecent().filter((r) => !(r.screen === item.screen && r.title === item.title));
  list.unshift({ ...item, ts: Date.now() });
  save('recent', list.slice(0, 20));
}
export const getFavs = () => load('favs', []);
export function toggleFav(item) {
  const list = getFavs();
  const i = list.findIndex((r) => r.screen === item.screen && r.title === item.title);
  if (i >= 0) list.splice(i, 1); else list.unshift(item);
  save('favs', list);
  return i < 0;
}

// Блоки программы (сборщик)
export const getBlocks = () => load('blocks', []);
export const setBlocks = (b) => save('blocks', b);
export function addBlock(block) {
  const b = getBlocks();
  b.push({ id: Date.now() + '' + Math.floor(Math.random() * 1000), ...block });
  setBlocks(b);
}

// Значения полей экрана
export const getScreenValues = (id) => load('scr.' + id, null);
export const setScreenValues = (id, v) => save('scr.' + id, v);
