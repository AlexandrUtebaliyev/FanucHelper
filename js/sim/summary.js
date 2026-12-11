// Сводка эффективности (п. 13.6): проходы, доля пути и времени «по воздуху». Чистые функции.
import { moveTime } from './timing.js';

export const AIR_HINT_LIMIT = 30;
export const AIR_HINT = 'G73 повторит профиль эквидистантами, много проходов пойдёт по воздуху (п. 12.6). Быстрее сначала проточить цилиндр G71/G90, а G73 оставить для участка с карманом.';
const WORK = new Set(['rough', 'finish', 'feed']);

export function summarize(sim, exp, opts = {}) {
  let len = 0, air = 0, tSum = 0, tAir = 0, tRapid = 0;
  const notes = new Set();
  const perMove = sim.stats.map((s, i) => {
    const m = exp.moves[i];
    const t = moveTime(m, opts);
    if (t.note) notes.add(t.note);
    if (m.type === 'G00') { tRapid += t.sec; return { ...s, sec: t.sec }; }
    if (WORK.has(m.kind)) {
      len += s.len; air += s.air; tSum += t.sec;
      tAir += s.len > 0 ? t.sec * (s.air / s.len) : 0;
    }
    return { ...s, sec: t.sec };
  });
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
  const out = { passes: exp.passes.length, len, air, workSec: tSum, airSec: tAir, rapidSec: tRapid, airPathPct: pct(air, len), airTimePct: pct(tAir, tSum), perMove, notes: [...notes] };
  if (out.airPathPct > AIR_HINT_LIMIT && exp.passes.some((p) => p.cycle === 'G73')) out.hint = AIR_HINT;
  return out;
}

// Итоги по проходам: длина, воздух, площадь, время
export function passTable(exp, summary) {
  return exp.passes.map((p) => {
    let len = 0, air = 0, area = 0, sec = 0;
    exp.moves.forEach((m, i) => {
      const s = summary.perMove[i];
      if (m.passId !== p.id || !s) return;
      if (WORK.has(m.kind)) { len += s.len; air += s.air; area += s.area; }
      sec += s.sec;
    });
    return { id: p.id, cycle: p.cycle, n: p.n, kind: p.kind, len, air, airPct: len > 0 ? Math.round((air / len) * 1000) / 10 : 0, area, sec };
  });
}
