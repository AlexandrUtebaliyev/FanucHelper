// Резервная копия (п. 14.7): экспорт, разбор с миграциями схемы, предпросмотр, применение «Заменить» / «Добавить».
// Чистые функции: хранилище передаётся как { read(key, def), write(key, value) }. Битый файл ничего не меняет.
export const SCHEMA_VERSION = 2;
const APP = 'FanucHelper';
const KEYS = { settings: {}, favs: [], recent: [] };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = (n) => String(n).padStart(2, '0');
export const backupFileName = (d = new Date()) => `fanuchelper-backup-${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}.json`;

export function exportBackup(read, now = new Date()) {
  const data = {};
  for (const [k, def] of Object.entries(KEYS)) data[k] = read(k, def);
  return { app: APP, schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), data };
}

// Миграции: ключ — версия, из которой переходим. v1 — сырой дамп localStorage (ключи fh.*, значения-строки JSON)
const parseStr = (s, def) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? def; } catch { return def; } };
const MIGRATIONS = {
  1: (p) => ({ settings: parseStr(p['fh.settings'], {}), favs: parseStr(p['fh.favs'], []), recent: parseStr(p['fh.recent'], []) }),
};

// → { ok, error, data, fromVersion }
export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return { ok: false, error: 'Файл не читается: это не JSON' }; }
  if (!isObj(obj)) return { ok: false, error: 'Это не файл резервной копии FanucHelper' };
  let version, payload;
  if (obj.schemaVersion === undefined) {
    if (!Object.keys(obj).some((k) => k.startsWith('fh.'))) return { ok: false, error: 'Это не файл резервной копии FanucHelper' };
    version = 1; payload = obj;
  } else {
    if (obj.app !== APP) return { ok: false, error: 'Файл создан другим приложением' };
    version = obj.schemaVersion; payload = obj.data;
    if (!Number.isInteger(version) || version < 1) return { ok: false, error: 'Неверная версия схемы файла' };
    if (version > SCHEMA_VERSION) return { ok: false, error: `Файл создан более новой версией приложения (схема ${version}, поддерживается до ${SCHEMA_VERSION}) — обновите приложение` };
    if (!isObj(payload)) return { ok: false, error: 'В файле нет данных' };
  }
  const fromVersion = version;
  while (version < SCHEMA_VERSION) { payload = MIGRATIONS[version](payload); version++; }
  const data = { settings: payload.settings ?? {}, favs: payload.favs ?? [], recent: payload.recent ?? [] };
  if (!isObj(data.settings)) return { ok: false, error: 'Неверный формат настроек в файле' };
  if (!Array.isArray(data.favs) || !Array.isArray(data.recent)) return { ok: false, error: 'Неверный формат избранного или истории в файле' };
  if (data.settings.tools !== undefined && !Array.isArray(data.settings.tools)) return { ok: false, error: 'Неверный формат библиотеки инструментов в файле' };
  return { ok: true, data, fromVersion };
}

export const previewOf = (data) => ({ settings: Object.keys(data.settings).length, tools: (data.settings.tools || []).length, favs: data.favs.length, recent: data.recent.length });

const same = (a, b) => a.screen === b.screen && a.title === b.title;
const union = (cur, inc) => [...cur, ...inc.filter((x) => !cur.some((c) => same(c, x)))];

// mode: 'replace' — данные из файла вместо текущих; 'add' — текущее остаётся, недостающее добавляется
export function applyBackup(data, mode, { read, write }) {
  if (mode === 'replace') {
    write('settings', data.settings); write('favs', data.favs); write('recent', data.recent);
    return;
  }
  const cur = read('settings', {});
  const tools = [...(cur.tools || [])];
  for (const t of data.settings.tools || []) if (!tools.some((x) => String(x.t) === String(t.t))) tools.push(t);
  write('settings', { ...data.settings, ...cur, tools });
  write('favs', union(read('favs', []), data.favs));
  write('recent', union(read('recent', []), data.recent).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 20));
}

export const daysSince = (iso, now = new Date()) => Math.floor((now - new Date(iso)) / 86400000);

// Напоминание в настройках: предупреждение, если копии нет или ей больше 14 дней
export function reminder(iso, now = new Date()) {
  if (!iso) return { text: 'Резервная копия ещё не делалась', warn: true };
  const d = daysSince(iso, now);
  return { text: d <= 0 ? 'Последняя копия: сегодня' : `Последняя копия: ${d} дн. назад`, warn: d > 14 };
}
