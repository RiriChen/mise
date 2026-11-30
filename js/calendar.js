// calendar.js — the month view of your log. Pure functions: no DOM, no database,
// so they're unit-tested under `node --test`.

const z = n => String(n).padStart(2, '0');
export const dayKey = (y, m, d) => `${y}-${z(m + 1)}-${z(d)}`;   // m is 0-based, like Date

/** First and last day keys of a month: the range to load. */
export function monthRange(y, m) {
  return { from: dayKey(y, m, 1), to: dayKey(y, m, new Date(y, m + 1, 0).getDate()) };
}

/** Weeks (Sunday first) of day keys, with null for the padding cells before the 1st and after the last day. */
export function monthGrid(y, m) {
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => dayKey(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Entries → Map(day → { kcal, protein, count }) */
export function summarizeDays(entries) {
  const days = new Map();
  for (const e of entries) {
    const d = days.get(e.day) ?? { kcal: 0, protein: 0, count: 0 };
    d.kcal += e.kcal; d.protein += e.protein; d.count++;
    days.set(e.day, d);
  }
  return days;
}

/** Month summary over the days that have anything logged. Targets: { kcal, protein }. */
export function monthStats(days, targets) {
  const logged = [...days.values()].filter(d => d.count);
  const n = logged.length;
  return {
    daysLogged: n,
    avgKcal: n ? logged.reduce((s, d) => s + d.kcal, 0) / n : 0,
    avgProtein: n ? logged.reduce((s, d) => s + d.protein, 0) / n : 0,
    proteinHits: logged.filter(d => d.protein >= targets.protein).length,
    overDays: logged.filter(d => d.kcal > targets.kcal).length,
  };
}
