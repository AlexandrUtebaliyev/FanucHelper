// Паспорт станка и стойки (п. 14.6). Значения берутся из паспорта станка и руководств, не по памяти: пусто = проверка не выполняется.
import { navHtml, topHtml, segHtml, toast } from './kit.js';
import { esc } from './highlight.js';
import { parseNum } from '../gcode/format.js';
import { MACHINE_NAME } from '../core/machine.js';
import * as store from '../store.js';

const seg = (k, options, v) => segHtml({ k, options }, { [k]: v });
const item = (title, sub, control) => `<div class="it"><div class="x"><b>${title}</b><span>${sub}</span></div>${control}</div>`;
const num = (k, val, w = 90) => `<input class="inp" data-num="${k}" inputmode="decimal" value="${esc(val ?? '')}" placeholder="—" style="width:${w}px;text-align:right">`;
const txt = (k, val) => `<input class="inp" data-txt="${k}" value="${esc(val ?? '')}" placeholder="—" style="width:70px;text-align:right">`;
const tog = (k, on, a = 'Да', b = 'Нет') => `<button type="button" class="tg ${on ? 'on' : ''}" data-tog="${k}">${on ? a : b}</button>`;
const NUM_KEYS = ['spindleMax', 'rapidX', 'rapidZ', 'travelX', 'travelZ', 'turretPos', 'chgX', 'chgZ'];
const TXT_KEYS = ['coolOn', 'coolOff', 'tailOn', 'tailOff', 'catchOn', 'catchOff'];

export function render(root, ctx) {
  const s = store.getSettings();
  root.innerHTML = `${topHtml('Паспорт станка', MACHINE_NAME, 'gray', '#/settings')}
  <div class="page" style="gap:18px">
    <div class="note info"><div>Значения берите из паспорта станка и руководств, не по памяти. Пустое поле — связанная проверка не выполняется, это показывается жёлтой плашкой «проверка не выполнена». Номера параметров стойки в приложение не зашиты: сверяйте по руководству параметров 0i-F.</div></div>
    <section><h2 class="h2">Станок · ${esc(MACHINE_NAME)}</h2><div class="grp">
      ${item('Максимум оборотов шпинделя', 'об/мин. Верхний предел G50 S: выше генератор не выводит', num('spindleMax', s.spindleMax))}
      ${item('Ускоренная подача X', 'м/мин, по диаметру. Нужна для времени G00 (п. 13.5)', num('rapidX', s.rapidX))}
      ${item('Ускоренная подача Z', 'м/мин. Пусто — время G00 не учтено', num('rapidZ', s.rapidZ))}
      ${item('Ход по X', 'мм, по диаметру, как в программе. Автопроверка наибольшего Ø', num('travelX', s.travelX))}
      ${item('Ход по Z', 'мм. Автопроверка размаха Z программы', num('travelZ', s.travelZ))}
      ${item('Число позиций револьвера', 'Проверка номеров T в библиотеке и в программе', num('turretPos', s.turretPos, 70))}
      ${item('Точка смены инструмента', 'G28 U0 W0 или G00 X Z — в блоках инструмента и в концовке', seg('chgMode', [['g28', 'G28 U0 W0'], ['g00', 'G00 X Z']], s.chgMode || 'g28'))}
      ${s.chgMode === 'g00' ? item('Точка смены X, Z', 'X по диаметру. Без них программа с G00 не соберётся', num('chgX', s.chgX, 70) + ' ' + num('chgZ', s.chgZ, 70)) : ''}
      ${item('M01 между инструментами', 'Условный останов после отвода', tog('m01', s.m01 !== false, 'Вкл', 'Выкл'))}
      ${item('СОЖ включить / выключить', 'По умолчанию M08 / M09 — сверить по паспорту', txt('coolOn', s.coolOn) + ' ' + txt('coolOff', s.coolOff))}
      ${item('Задняя бабка', 'M-коды, если есть. Пусто — не выводятся', txt('tailOn', s.tailOn) + ' ' + txt('tailOff', s.tailOff))}
      ${item('Уловитель деталей', 'M-коды, если есть. Пусто — не выводятся', txt('catchOn', s.catchOn) + ' ' + txt('catchOff', s.catchOff))}
    </div></section>
    <section><h2 class="h2">Стойка · 0i-TF / 0i-MF</h2><div class="grp">
      ${item('Система G-кодов', 'A: G90 — цикл точения, U/W — приращения. B/C: циклы пока не выводятся', seg('gsys', [['A', 'A'], ['B', 'B'], ['C', 'C']], s.gsys))}
      ${item('Число без точки', 'Как стойка читает X30 без точки. Приложение всегда выводит точку; поле нужно для предупреждения в проверке чужой программы', seg('dpi', [['unknown', 'Не указано'], ['mm', 'Как мм'], ['um', 'Как мкм']], s.dpi || 'unknown'))}
      ${item('Custom Macro B', 'Для макросов G65 (модуль 9)', seg('macroB', [['unknown', 'Не проверено'], ['yes', 'Есть'], ['no', 'Нет']], s.macroB || 'unknown'))}
    </div></section>
    <section><h2 class="h2">Проверено на станке</h2><div class="grp">
      ${item('G71 тип II', 'Пока выключено, при выборе типа II показывается предупреждение и тестовая программа, а автопроверка G71 с Z в первом кадре красная', tog('g71t2Checked', s.g71t2Checked))}
      ${item('Формат G10 для коррекций', 'Пока выключено, режим «Коррекции» на экране «Привязка и G10» помечен бетой', tog('g10Checked', s.g10Checked))}
      ${item('Симуляция сверена со стойкой', 'Порядок отводов и подходов между проходами G71/G73 взят из описания цикла, а не со станка. Включайте, только когда сравнили графику стойки на одной детали', tog('simVerified', s.simVerified))}
    </div></section>
  </div>${navHtml('#/settings')}`;
  const redo = () => ctx.rerender();
  root.onclick = (e) => {
    const b = e.target.closest('[data-seg],[data-tog]');
    if (!b) return;
    if (b.dataset.seg) store.setSettings({ [b.dataset.seg]: b.dataset.v });
    else store.setSettings({ [b.dataset.tog]: b.dataset.tog === 'm01' ? !(s.m01 !== false) : !s[b.dataset.tog] });
    redo();
  };
  root.onchange = (e) => {
    const d = e.target.dataset || {};
    if (d.num && NUM_KEYS.includes(d.num)) {
      const raw = e.target.value.trim();
      const v = parseNum(raw);
      if (raw === '') store.setSettings({ [d.num]: null });
      else if (Number.isFinite(v) && v > 0) store.setSettings({ [d.num]: v });
      else { toast('Нужно положительное число'); e.target.value = s[d.num] ?? ''; return; }
      toast('Сохранено');
    } else if (d.txt && TXT_KEYS.includes(d.txt)) {
      const v = e.target.value.trim().toUpperCase();
      if (v === '' && !['coolOn', 'coolOff'].includes(d.txt)) store.setSettings({ [d.txt]: null });
      else if (/^M\d{1,3}$/.test(v)) store.setSettings({ [d.txt]: v });
      else { toast('M-код вида M08'); e.target.value = s[d.txt] ?? ''; return; }
      toast('Сохранено');
    }
  };
}
export default { id: 'passport', render };
