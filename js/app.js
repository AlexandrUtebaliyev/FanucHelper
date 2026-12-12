// Роутинг по hash, инициализация.
import { renderScreen, navHtml, topHtml } from './ui/kit.js';
import { getSettings } from './store.js';
import { setupUpdates, watchRegistration } from './update.js';

const ROUTES = {
  '': () => import('./ui/main.js'),
  taper: () => import('./ui/taper.js'),
  chamfer: () => import('./ui/chamfer.js'),
  thread: () => import('./ui/thread.js'),
  modes: () => import('./ui/modes.js'),
  nose: () => import('./ui/nose.js'),
  bolt: () => import('./ui/bolt.js'),
  tangent: () => import('./ui/tangent.js'),
  transform: () => import('./ui/transform.js'),
  pocket: () => import('./ui/pocket.js'),
  facing: () => import('./ui/facing.js'),
  millmodes: () => import('./ui/millmodes.js'),
  macros: () => import('./ui/macros.js'),
  program: () => import('./ui/program.js'),
  groove: () => import('./ui/groove.js'),
  drill: () => import('./ui/drill.js'),
  tolerance: () => import('./ui/tolerance.js'),
  importcheck: () => import('./ui/importcheck.js'),
  library: () => import('./ui/library.js'),
  probing: () => import('./ui/probing.js'),
  threadmill: () => import('./ui/threadmill.js'),
  contour: () => import('./ui/contour.js'),
  backplot: () => import('./ui/backplot.js'),
  backplotmf: () => import('./ui/backplot.js'),
  sim: () => import('./ui/simView.js'),
  settings: () => import('./ui/settings.js'),
  passport: () => import('./ui/passport.js'),
};

const app = document.getElementById('app');

// Кнопка «Установить» (Chrome/Android): событие приходит только на https или localhost
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-install]').forEach((b) => { b.hidden = false; }); });
window.addEventListener('click', (e) => {
  if (e.target.closest('[data-install]') && installEvt) { installEvt.prompt(); installEvt = null; document.querySelectorAll('[data-install]').forEach((b) => { b.hidden = true; }); }
});
window.addEventListener('appinstalled', () => { installEvt = null; });
export const canInstall = () => !!installEvt;

async function route() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0];
  const ctx = { settings: getSettings(), rerender: route };
  // каждый экран получает свежий контейнер, старые слушатели уходят вместе с ним
  const host = document.createElement('div');
  host.style.cssText = 'flex:1;display:flex;flex-direction:column;min-width:0';
  app.replaceChildren(host);
  const loader = ROUTES[key];
  if (!loader) {
    host.innerHTML = `${topHtml('Не найдено')}<div class="page"><div class="note info">Экрана «${key.replace(/[<>&"]/g, '')}» нет.</div></div>${navHtml('#/')}`;
    return;
  }
  try {
    const mod = (await loader()).default;
    if (mod.render) mod.render(host, ctx);
    else renderScreen(host, mod, ctx);
  } catch (e) {
    host.innerHTML = `${topHtml('Ошибка')}<div class="page"><div class="note bad">${String(e.message).replace(/[<>&]/g, '')}</div></div>`;
  }
  if (installEvt) host.querySelectorAll('[data-install]').forEach((b) => { b.hidden = false; });
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  // п. 14.8: плашка «Доступна версия X.Y.Z → Обновить», автоперезагрузки нет
  const show = (text, onClick) => {
    const b = document.createElement('div');
    b.id = 'upd';
    b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:76px;z-index:99;display:flex;align-items:center;gap:10px;justify-content:space-between;padding:10px 14px;border-radius:12px;background:#1F3A5F;color:#ECEFF3;font-size:14px;box-shadow:0 4px 16px #0008';
    b.innerHTML = '<span></span><button type="button" style="border:0;border-radius:8px;padding:8px 14px;background:#6FB3FF;color:#0E1013;font-weight:700">Обновить</button>';
    b.querySelector('span').textContent = text;
    b.querySelector('button').onclick = onClick;
    document.body.appendChild(b);
    return { setText: (t) => { b.querySelector('span').textContent = t; } };
  };
  const updates = setupUpdates(navigator.serviceWorker, { show, reload: () => location.reload() });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    watchRegistration(reg, navigator.serviceWorker, updates);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => { /* офлайн недоступен (например, file://) */ });
}
