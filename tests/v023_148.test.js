// v0.2.3, п. 14.8: обновление PWA — версия в одном месте, имя кэша из версии, плашка без автоперезагрузки
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { VERSION } from '../js/version.js';
import { renderSw, assetList } from '../tools/sw-list.js';
import { setupUpdates, watchRegistration, updateText } from '../js/update.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

test('14.8: номер версии — одна константа вида X.Y.Z в js\\version.js', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});
test('14.8: имя кэша в sw.js содержит номер версии из version.js', () => {
  assert.match(sw, new RegExp(`const CACHE = 'fh-v${VERSION.replace(/\./g, '\\.')}-[a-z0-9]+'`));
  assert.ok(sw.includes(`const VERSION = '${VERSION}'`));
});
test('14.8: renderSw подставляет версию в имя кэша и в константу, список файлов и версия берутся из проекта', () => {
  const out = renderSw(sw, assetList(), '9.8.7', 'abc');
  assert.ok(out.includes("const CACHE = 'fh-v9.8.7-abc'"));
  assert.ok(out.includes("const VERSION = '9.8.7'"));
  assert.ok(assetList().includes('./js/version.js'));
});
test('14.8: новый Service Worker не включается сам — нет skipWaiting при установке, есть сообщение SKIP_WAITING', () => {
  const from = sw.indexOf("addEventListener('install'");
  const install = sw.slice(from, sw.indexOf('self.addEventListener(', from + 10));
  assert.ok(!/skipWaiting/.test(install), 'skipWaiting при установке');
  assert.match(sw, /SKIP_WAITING[\s\S]*skipWaiting\(\)/);
  assert.match(sw, /GET_VERSION/);
});
test('14.8: текст плашки «Доступна версия X.Y.Z»', () => {
  assert.equal(updateText('0.3.4'), 'Доступна версия 0.3.4');
  assert.equal(updateText(null), 'Доступна новая версия');
});

const fakes = () => {
  const container = new EventTarget();
  container.controller = {};
  const log = { reloads: 0, shown: [], clicks: null, posted: [] };
  const worker = { postMessage: (m) => log.posted.push(m.type) };
  const banner = { setText: (t) => { log.text = t; } };
  const api = { show: (text, onClick) => { log.shown.push(text); log.click = onClick; return banner; }, reload: () => { log.reloads++; } };
  return { container, log, worker, api };
};

test('14.8: ждущий Service Worker — плашка с версией, перезагрузка только после нажатия и смены контроллера', () => {
  const { container, log, worker, api } = fakes();
  const u = setupUpdates(container, api);
  u.offer(worker);
  assert.equal(log.shown.length, 1);
  assert.deepEqual(log.posted, ['GET_VERSION']);
  container.dispatchEvent(Object.assign(new Event('message'), { data: { type: 'VERSION', version: '0.3.4' } }));
  assert.equal(log.text, 'Доступна версия 0.3.4');
  container.dispatchEvent(new Event('controllerchange'));
  assert.equal(log.reloads, 0, 'без нажатия не перезагружать, чтобы не потерять ввод');
  log.click();
  assert.deepEqual(log.posted, ['GET_VERSION', 'SKIP_WAITING']);
  container.dispatchEvent(new Event('controllerchange'));
  assert.equal(log.reloads, 1);
});
test('14.8: плашка показывается один раз, даже если предложений несколько', () => {
  const { container, log, worker, api } = fakes();
  const u = setupUpdates(container, api);
  u.offer(worker); u.offer(worker);
  assert.equal(log.shown.length, 1);
});
test('14.8: регистрация — уже ждущий worker и новый найденный (installed) предлагают обновление; первая установка — нет', () => {
  const a = fakes();
  const reg = Object.assign(new EventTarget(), { waiting: a.worker, installing: null });
  watchRegistration(reg, a.container, setupUpdates(a.container, a.api));
  assert.equal(a.log.shown.length, 1);

  const b = fakes();
  const w = Object.assign(new EventTarget(), { state: 'installing', postMessage: () => {} });
  const reg2 = Object.assign(new EventTarget(), { waiting: null, installing: w });
  watchRegistration(reg2, b.container, setupUpdates(b.container, b.api));
  reg2.dispatchEvent(new Event('updatefound'));
  w.state = 'installed';
  w.dispatchEvent(new Event('statechange'));
  assert.equal(b.log.shown.length, 1);

  const c = fakes();
  c.container.controller = null;
  const w2 = Object.assign(new EventTarget(), { state: 'installing', postMessage: () => {} });
  const reg3 = Object.assign(new EventTarget(), { waiting: null, installing: w2 });
  watchRegistration(reg3, c.container, setupUpdates(c.container, c.api));
  reg3.dispatchEvent(new Event('updatefound'));
  w2.state = 'installed';
  w2.dispatchEvent(new Event('statechange'));
  assert.equal(c.log.shown.length, 0, 'первая установка: обновления нет');
});
test('14.8: номер версии показан в настройках со ссылкой на CHANGELOG', () => {
  const src = readFileSync(join(root, 'js/ui/settings.js'), 'utf8');
  assert.match(src, /VERSION/);
  assert.match(src, /CHANGELOG\.md/);
});
