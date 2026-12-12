import { navHtml, topHtml, segHtml, toast } from './kit.js';
import { esc } from './highlight.js';
import { parseNum } from '../gcode/format.js';
import { TOOL_TYPES, INSERT_SHAPES, normalizeTool, validateTool } from '../core/tools.js';
import { exportBackup, parseBackup, previewOf, applyBackup, backupFileName, reminder } from '../data/backup.js';
import { VERSION, CHANGELOG_URL } from '../version.js';
import * as store from '../store.js';

const fmtN = (n) => (Math.round(n * 100) / 100).toString();
const toolRow = (t, i) => {
  const n = normalizeTool(t);
  const bits = [`r ${esc(t.r ?? '')}`, `T${esc(n.tip)}`, esc(n.type), n.shape ? `${n.shape}${n.ang ? ' ' + n.ang + '°' : ''}` : '', n.kr !== null ? `κr ${fmtN(n.kr)}°` : '', n.aux !== null ? `задн. ${fmtN(n.aux)}°` : '', n.width ? `ширина ${fmtN(n.width)}` : '', n.dia ? `Ø${fmtN(n.dia)}` : '', n.holderW ? `державка ${fmtN(n.holderW)}` : '', n.spindle, n.vc ? `Vc ${fmtN(n.vc)}` : '', n.f ? `f ${fmtN(n.f)}` : ''].filter(Boolean);
  return `<div class="it"><div class="x"><b><span class="mono" style="color:#F5A524">T${esc(t.t)}</span> ${esc(t.name)}</b><span>${bits.join(' · ')}</span></div><button type="button" class="ib" data-deltool="${i}" aria-label="Удалить">×</button></div>`;
};

const seg = (k, options, v) => segHtml({ k, options }, { [k]: v });
const item = (title, sub, control) => `<div class="it"><div class="x"><b>${title}</b><span>${sub}</span></div>${control}</div>`;
const txtInput = (k, val) => `<input class="inp" data-txt="${k}" value="${esc(val ?? '')}" style="width:70px;text-align:right">`;
const numInput = (k, val, w = 110) => `<input class="inp" data-num="${k}" inputmode="decimal" value="${esc(val ?? '')}" style="width:${w}px;text-align:right">`;

export function render(root, ctx) {
  const s = store.getSettings();
  const bkRem = reminder(store.load('lastBackup', null));
  const mf = s.profile === 'MF';
  root.innerHTML = `${topHtml('Настройки', mf ? '0i-MF' : `0i-TF · ${s.gsys}`, 'gray')}
  <div class="page" style="gap:18px">
    <section><h2 class="h2">Профиль</h2><div class="grp">
      ${item('Станок', 'Набор модулей и правила генератора', seg('profile', [['TF', '0i-TF'], ['MF', '0i-MF']], s.profile))}
    </div></section>
    <section><h2 class="h2">Стойка</h2><div class="grp">
      ${item('Паспорт станка и стойки', 'Обороты, ускоренные, ходы, револьвер, точка смены, СОЖ, система G-кодов, флаги «проверено на станке»', '<a class="btn sm" href="#/passport">Открыть</a>')}
      ${item('Резцедержатель', 'Влияет на G02/G03 и эскизы', seg('holder', [['rear', 'Задний'], ['front', 'Передний']], s.holder))}
      ${item('Подача по умолчанию', 'TF: мм/об G99 или мм/мин G98', seg('feedMode', [['G99', 'G99'], ['G98', 'G98']], s.feedMode))}
      ${item('Компенсация радиуса пластины', 'На стойке: G42/G40 вокруг G70, R и T в OFFSET. В приложении: координаты воображаемой вершины (п. 3.4). Оба сразу — нельзя', seg('compMode', [['cnc', 'G41/G42 на стойке'], ['app', 'Пересчёт в приложении']], s.compMode))}
      ${item('Граница патрона Z', '= −(вылет детали из кулачков): вылет измерить от подрезанного торца (Z0) до торца кулачков, например вылет 120 → −120. Пусто — проверка не выполняется', numInput('chuckZ', s.chuckZ ?? ''))}
      ${item('Запас до кулачков, мм', 'Проверка срабатывает, если Z кадра меньше, чем граница + запас', numInput('chuckMargin', s.chuckMargin, 90))}
      ${item('Точка привязки канавочного', 'G75: левая или правая кромка', seg('anchor', [['left', 'Левая'], ['right', 'Правая']], s.anchor))}
    </div></section>
    <section><h2 class="h2">Симуляция</h2><div class="grp">
      ${item('Ширина державки, мм', 'Условный прямоугольник для проверки зарезов пластиной и державкой (п. 13.3); по умолчанию 25', numInput('holderW', s.holderW, 90))}
      ${item('Шаг растра заготовки, мм', 'Меньше — точнее остаток и дольше расчёт; по умолчанию 0.05', numInput('simStep', s.simStep, 90))}
    </div></section>
    <section><h2 class="h2">Вывод G-кода</h2><div class="grp">
      ${item('Знаков после точки', 'X25.123 · хвостовые нули убираются', seg('decimals', [['2', '2'], ['3', '3'], ['4', '4']], String(s.decimals)))}
      ${item('Номер программы', 'O-номер по умолчанию', numInput('progNo', s.progNo, 90))}
      ${item('Нумерация кадров N', 'Номера контуров G71 не затрагиваются', `<button type="button" class="tg ${s.numbering ? 'on' : ''}" data-tog="numbering">${s.numbering ? 'Вкл' : 'Выкл'}</button>`)}
      ${item('Шаг нумерации', '', numInput('numStep', s.numStep, 80))}
      ${item(mf ? 'G28 X0 Y0 в концовке' : 'G28 U0 W0 в шапке', 'Опционально', `<button type="button" class="tg ${s.refTrim ? 'on' : ''}" data-tog="refTrim">${s.refTrim ? 'Вкл' : 'Выкл'}</button>`)}
    </div></section>
    <section>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px"><h2 class="h2" style="margin:0">Инструменты</h2></div>
      <div class="grp">${s.tools.length ? s.tools.map((t, i) => toolRow(t, i)).join('') : '<div class="it"><div class="x"><span>Библиотека пуста</span></div></div>'}</div>
      <div class="card pad" style="margin-top:10px"><div class="mini" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <label>Позиция и коррекция (T0101)<input id="tn" inputmode="numeric"></label><label>Название<input id="tname" class="inp"></label>
        <label>Тип<select id="ttype">${TOOL_TYPES.map((x) => `<option>${x}</option>`).join('')}</select></label>
        <label>Форма пластины<select id="tshape"><option value="">—</option>${Object.entries(INSERT_SHAPES).map(([k, a]) => `<option value="${k}">${k}${a ? ' ' + a + '°' : ' круглая'}</option>`).join('')}</select></label>
        <label>r вершины, мм<input id="tr" inputmode="decimal" list="rlist"><datalist id="rlist"><option>0.2<option>0.4<option>0.8<option>1.2<option>1.6</datalist></label><label>Направление вершины (1–4, 9)<input id="ttip" inputmode="numeric"></label>
        <label>κr державки, ° (93)<input id="tkr" inputmode="decimal"></label><label>Ширина державки, мм<input id="thold" inputmode="decimal" placeholder="${esc(s.holderW)}"></label>
        <label>Ширина пластины (канавочные), мм<input id="twidth" inputmode="decimal"></label><label>Ø сверла, мм<input id="tdia" inputmode="decimal"></label>
        <label>Шпиндель<select id="tspin"><option>M03</option><option>M04</option></select></label><label>Vc по умолчанию, м/мин<input id="tvc" inputmode="decimal"></label>
        <label>f по умолчанию, мм/об<input id="tf" inputmode="decimal"></label>
      </div><div id="tmsg" style="font-size:12px;color:#9AA4B1;margin-top:8px">Задний вспомогательный угол считается сам: 180° − κr − угол пластины.</div>
      <button type="button" class="btn sm" id="addtool" style="margin-top:10px;width:100%">+ Добавить инструмент</button></div>
    </section>
    <section><h2 class="h2">Резервная копия</h2>
      <div class="note ${bkRem.warn ? 'warn' : 'info'}" style="margin-bottom:8px"><b>${esc(bkRem.text)}</b>${bkRem.warn ? ' Сохраните файл: настройки, паспорт, библиотека инструментов, избранное и история хранятся только на этом устройстве.' : ''}</div>
      <div class="btns"><button class="btn sm" type="button" id="exp">Экспорт .json</button>
      <label class="btn sm" style="cursor:pointer">Импорт .json<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
      <div id="bk" style="margin-top:10px"></div></section>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#9AA4B1">Настройки и библиотека хранятся на этом устройстве.</p>
    <p style="margin:0;font-size:12px;color:#9AA4B1">Версия <b class="mono" style="color:#ECEFF3">${esc(VERSION)}</b> · <a href="${esc(CHANGELOG_URL)}" target="_blank" rel="noopener" style="color:#6FB3FF">CHANGELOG.md</a></p>
  </div>${navHtml('#/settings')}`;
  const redo = () => ctx.rerender();
  const storage = { read: (k, d) => store.load(k, d), write: (k, v) => store.save(k, v) };
  let pending = null;
  const drawBk = () => {
    const el = root.querySelector('#bk');
    if (!el) return;
    if (!pending) { el.innerHTML = ''; return; }
    const p = previewOf(pending.data);
    el.innerHTML = `<div class="card pad"><b>${esc(pending.name)}</b><div style="font-size:13px;color:#C7CED8;margin:6px 0">Схема ${pending.fromVersion}${pending.fromVersion < 2 ? ' (старый формат, будет преобразован)' : ''}. Настроек: ${p.settings}, инструментов: ${p.tools}, избранного: ${p.favs}, записей истории: ${p.recent}.</div><div class="btns"><button class="btn sm pri" type="button" data-bk="replace">Заменить</button><button class="btn sm" type="button" data-bk="add">Добавить</button><button class="btn sm" type="button" data-bk="cancel">Отмена</button></div><div style="font-size:12px;color:#9AA4B1;margin-top:6px">«Заменить» — данные файла вместо текущих; «Добавить» — текущие остаются, недостающие инструменты, избранное и история добавляются.</div></div>`;
  };
  root.onclick = (e) => {
    const b = e.target.closest('[data-seg],[data-tog],[data-deltool],[data-bk],#addtool,#exp');
    if (!b) return;
    if (b.dataset.seg) {
      const k = b.dataset.seg;
      const val = k === 'decimals' ? +b.dataset.v : b.dataset.v;
      store.setSettings({ [k]: val });
      redo();
    } else if (b.dataset.tog) { store.setSettings({ [b.dataset.tog]: !s[b.dataset.tog] }); redo(); }
    else if (b.dataset.deltool) { const t = s.tools.slice(); t.splice(+b.dataset.deltool, 1); store.setSettings({ tools: t }); redo(); }
    else if (b.id === 'addtool') {
      const q = (id) => root.querySelector('#' + id).value;
      const rec = { t: q('tn').trim(), name: q('tname'), type: q('ttype'), shape: q('tshape'), r: q('tr'), tip: q('ttip') || '3', kr: q('tkr'), holderW: q('thold'), width: q('twidth'), dia: q('tdia'), spindle: q('tspin'), vc: q('tvc'), f: q('tf') };
      const v = validateTool(rec, { positions: s.turretPos });
      if (!v.ok) { toast(v.errors[0]); return; }
      store.setSettings({ tools: [...s.tools, rec] });
      redo();
    } else if (b.id === 'exp') {
      const now = new Date();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(exportBackup(storage.read, now), null, 1)], { type: 'application/json' }));
      a.download = backupFileName(now);
      a.click();
      store.save('lastBackup', now.toISOString());
      toast('Файл ' + a.download);
      redo();
    } else if (b.dataset.bk) {
      if (b.dataset.bk === 'cancel') { pending = null; drawBk(); return; }
      if (!pending) return;
      if (b.dataset.bk === 'replace' && !window.confirm('Заменить текущие настройки, библиотеку, избранное и историю данными из файла?')) return;
      applyBackup(pending.data, b.dataset.bk, storage);
      pending = null;
      toast('Данные из файла применены');
      redo();
    }
  };
  root.onchange = async (e) => {
    if (e.target.id === 'tkr' || e.target.id === 'tshape') {
      const n = normalizeTool({ t: '1', kr: root.querySelector('#tkr').value, shape: root.querySelector('#tshape').value });
      root.querySelector('#tmsg').textContent = n.aux === null ? 'Задний вспомогательный угол = 180° − κr − угол пластины; заполните κr и форму.' : `Задний вспомогательный угол: ${fmtN(n.aux)}° (180° − κr ${fmtN(n.kr)}° − пластина ${n.ang}°)`;
    }
    const tx = e.target.dataset && e.target.dataset.txt;
    if (tx) {
      const v = e.target.value.trim().toUpperCase();
      if (/^M\d{1,3}$/.test(v)) { store.setSettings({ [tx]: v }); toast('Сохранено'); } else { toast('M-код вида M08'); e.target.value = s[tx] || ''; }
    }
    const n = e.target.dataset && e.target.dataset.num;
    if (n) {
      const v = parseNum(e.target.value);
      store.setSettings({ [n]: Number.isFinite(v) ? v : (['chuckZ', 'rapidX', 'rapidZ', 'turretPos', 'chgX', 'chgZ'].includes(n) ? null : s[n]) });
      toast('Сохранено');
    }
    if (e.target.id === 'imp' && e.target.files[0]) {
      const r = parseBackup(await e.target.files[0].text());
      if (!r.ok) { pending = null; drawBk(); root.querySelector('#bk').innerHTML = `<div class="note bad"><b>${esc(r.error)}</b> Текущие данные не изменены.</div>`; return; }
      pending = { ...r, name: e.target.files[0].name };
      drawBk();
    }
  };
}
export default { id: 'settings', render };
