// v0.2.3, п. 14.7: резервная копия JSON — schemaVersion, миграции, предпросмотр, «Заменить»/«Добавить», напоминание
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMA_VERSION, exportBackup, parseBackup, previewOf, applyBackup, backupFileName, daysSince, reminder } from '../js/data/backup.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { read: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d), write: (k, v) => m.set(k, JSON.stringify(v)), dump: () => Object.fromEntries([...m].map(([k, v]) => [k, JSON.parse(v)])) };
};
const TOOLS = [{ t: '0101', name: 'DNMG', type: 'наружный проходной', shape: 'D', r: '0.8', kr: '93' }, { t: '0202', name: 'VBMT', shape: 'V', r: '0.4', kr: '93' }];
const FULL = {
  settings: { profile: 'TF', gsys: 'A', spindleMax: 3000, turretPos: 12, tools: TOOLS },
  favs: [{ screen: 'taper', title: 'Конус' }],
  recent: [{ screen: 'thread', title: 'Резьба', ts: 1 }, { screen: 'taper', title: 'Конус', ts: 2 }],
};
const NOW = new Date('2026-12-12T10:00:00Z');

test('14.7: имя файла fanuchelper-backup-ГГГГ-ММ-ДД.json', () => {
  assert.equal(backupFileName(NOW), 'fanuchelper-backup-2026-12-12.json');
});
test('14.7: экспорт содержит schemaVersion, настройки (с паспортом и инструментами), избранное и историю', () => {
  const b = exportBackup(mem(FULL).read, NOW);
  assert.equal(b.schemaVersion, SCHEMA_VERSION);
  assert.equal(b.app, 'FanucHelper');
  assert.equal(b.exportedAt, NOW.toISOString());
  assert.deepEqual(b.data.settings.tools, TOOLS);
  assert.equal(b.data.settings.turretPos, 12);
  assert.equal(b.data.favs.length, 1);
  assert.equal(b.data.recent.length, 2);
});
test('14.7: экспорт → импорт («Заменить») даёт те же данные', () => {
  const text = JSON.stringify(exportBackup(mem(FULL).read, NOW));
  const r = parseBackup(text);
  assert.equal(r.ok, true);
  const target = mem({ settings: { profile: 'MF', tools: [] }, favs: [], recent: [] });
  applyBackup(r.data, 'replace', target);
  assert.deepEqual(target.dump(), FULL);
});
test('14.7: предпросмотр — сколько настроек, инструментов, избранного и записей истории', () => {
  const p = previewOf(parseBackup(JSON.stringify(exportBackup(mem(FULL).read, NOW))).data);
  assert.deepEqual([p.tools, p.favs, p.recent], [2, 1, 2]);
  assert.ok(p.settings >= 5);
});
test('14.7: «Добавить» — текущие настройки сохраняются, новые инструменты, избранное и история добавляются без повторов', () => {
  const target = mem({ settings: { profile: 'MF', tools: [TOOLS[0]] }, favs: [{ screen: 'taper', title: 'Конус' }, { screen: 'bolt', title: 'Окружность' }], recent: [{ screen: 'taper', title: 'Конус', ts: 2 }] });
  applyBackup(parseBackup(JSON.stringify(exportBackup(mem(FULL).read, NOW))).data, 'add', target);
  const d = target.dump();
  assert.equal(d.settings.profile, 'MF', 'текущее значение не затирается');
  assert.deepEqual(d.settings.tools.map((t) => t.t), ['0101', '0202']);
  assert.equal(d.favs.length, 2);
  assert.equal(d.recent.length, 2);
  assert.equal(d.settings.turretPos, 12, 'ключ, которого не было, добавляется');
});
test('14.7: файл с schemaVersion на единицу меньше (старый формат) мигрирует', () => {
  const legacy = { 'fh.settings': JSON.stringify(FULL.settings), 'fh.favs': JSON.stringify(FULL.favs), 'fh.recent': JSON.stringify(FULL.recent), 'fh.blocks': '[]' };
  const r = parseBackup(JSON.stringify(legacy));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.fromVersion, 1);
  assert.deepEqual(r.data, FULL);
  const v1 = parseBackup(JSON.stringify({ app: 'FanucHelper', schemaVersion: SCHEMA_VERSION - 1, data: { 'fh.settings': JSON.stringify(FULL.settings), 'fh.favs': '[]', 'fh.recent': '[]' } }));
  assert.equal(v1.ok, true);
  assert.equal(v1.data.settings.spindleMax, 3000);
});
test('14.7: неверный JSON, чужая или более новая схема — ошибка, данные не меняются', () => {
  const target = mem(FULL);
  const before = JSON.stringify(target.dump());
  for (const bad of ['{не json', '[]', '"x"', 'null', JSON.stringify({ app: 'Other', schemaVersion: 2, data: {} }), JSON.stringify({ app: 'FanucHelper', schemaVersion: SCHEMA_VERSION + 1, data: {} }), JSON.stringify({ app: 'FanucHelper', schemaVersion: SCHEMA_VERSION, data: { settings: 5 } })]) {
    const r = parseBackup(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(r.error);
    if (r.ok) applyBackup(r.data, 'replace', target);
  }
  assert.equal(JSON.stringify(target.dump()), before);
});
test('14.7: напоминание — «последняя копия: N дней назад», предупреждение при > 14 днях и если копии не было', () => {
  assert.equal(daysSince('2026-12-02T10:00:00Z', NOW), 10);
  assert.deepEqual(reminder('2026-12-02T10:00:00Z', NOW), { text: 'Последняя копия: 10 дн. назад', warn: false });
  assert.equal(reminder('2026-11-20T10:00:00Z', NOW).warn, true);
  assert.match(reminder('2026-11-20T10:00:00Z', NOW).text, /22 дн/);
  assert.deepEqual(reminder(null, NOW), { text: 'Резервная копия ещё не делалась', warn: true });
  assert.equal(reminder('2026-12-12T09:00:00Z', NOW).text, 'Последняя копия: сегодня');
});
