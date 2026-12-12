// Обновление PWA (п. 14.8): плашка «Доступна версия X.Y.Z → Обновить» без автоперезагрузки.
// Логика не зависит от DOM: плашку показывает api.show, перезагрузку делает api.reload.
export const updateText = (v) => (v ? `Доступна версия ${v}` : 'Доступна новая версия');

// container — navigator.serviceWorker; api: { show(text, onClick) → { setText }, reload() }
export function setupUpdates(container, api) {
  let banner = null, updating = false;
  container.addEventListener('message', (e) => {
    if (banner && e.data && e.data.type === 'VERSION') banner.setText(updateText(e.data.version));
  });
  // перезагрузка только после нажатия «Обновить»: иначе первая установка и чужие смены контроллера сбросили бы ввод
  container.addEventListener('controllerchange', () => { if (updating) api.reload(); });
  return {
    offer(worker) {
      if (banner) return;
      banner = api.show(updateText(null), () => { updating = true; worker.postMessage({ type: 'SKIP_WAITING' }); });
      worker.postMessage({ type: 'GET_VERSION' });
    },
  };
}

// Новая версия готова, когда worker дошёл до installed и страница уже под управлением старого (иначе это первая установка)
export function watchRegistration(reg, container, updates) {
  if (reg.waiting && container.controller) updates.offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (!w) return;
    w.addEventListener('statechange', () => { if (w.state === 'installed' && container.controller) updates.offer(w); });
  });
}
