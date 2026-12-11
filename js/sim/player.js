// Воспроизведение развёрнутой программы (п. 13.4): состояние и шаги, без DOM и без геометрии.
import { passLength } from './expand.js';

export const SIM_LABEL = (verified) => (verified ? 'симуляция, сверено: да' : 'симуляция, сверено: нет');

export const roughPasses = (exp) => exp.passes.filter((p) => p.kind === 'rough');
export const overlayPasses = (exp, k) => roughPasses(exp).slice(0, Math.max(0, k));

export function makePlayer(exp) {
  const first = new Map();
  exp.moves.forEach((m, i) => { if (m.passId !== null && !first.has(m.passId)) first.set(m.passId, i); });
  const passList = exp.passes.map((p) => ({ id: p.id, n: p.n, cycle: p.cycle, kind: p.kind, len: passLength(p), at: first.get(p.id) }));
  const last = Math.max(0, exp.moves.length - 1);
  const pl = {
    cur: 0, mode: 'move', passList,
    step(d) {
      if (pl.mode === 'move') { pl.cur = Math.min(last, Math.max(0, pl.cur + d)); return pl.cur; }
      // по проходам: на начало следующего/предыдущего прохода
      const at = passList.map((p) => p.at).filter((a) => a !== undefined).sort((a, b) => a - b);
      if (d > 0) pl.cur = at.find((a) => a > pl.cur) ?? last;
      else { const prev = at.filter((a) => a < pl.cur); pl.cur = prev.length ? prev[prev.length - 1] : 0; }
      return pl.cur;
    },
    gotoPass(id) { const p = passList.find((x) => x.id === id); if (p && p.at !== undefined) pl.cur = p.at; return pl.cur; },
    // задержка между шагами, мс: sec — время хода по расчёту, speed — ×1…×50, 0 = мгновенно
    delay: (sec, speed) => (speed > 0 ? Math.round((sec * 1000) / speed) : 0),
  };
  return pl;
}
