// targets.js — daily calorie and protein goals that can change from day to day.
// Pure functions: no DOM, no database, so they're unit-tested under `node --test`.
//
// settings.targetHistory = [{ from: 'YYYY-MM-DD', kcal, protein }, ...], oldest first.
// A change starts on the day it's made and carries forward until the next change;
// earlier days keep the goals they had. settings.kcal / .protein hold the latest goals.

/** The goals that applied on `day`. */
export function targetsFor(day, settings) {
  const history = settings?.targetHistory;
  if (!history?.length) return { kcal: settings.kcal, protein: settings.protein };
  let pick = history[0];          // before the first recorded change: the earliest goals we know
  for (const t of history) if (t.from <= day) pick = t;
  return { kcal: pick.kcal, protein: pick.protein };
}

/** New settings with goals changed from `day` on. Days before keep theirs. */
export function setTargetsFrom(settings, day, { kcal, protein }) {
  const before = settings.targetHistory?.length
    ? settings.targetHistory
    : [{ from: '0000-01-01', kcal: settings.kcal, protein: settings.protein }];   // what every earlier day had
  const history = [...before.filter(t => t.from !== day), { from: day, kcal, protein }]
    .sort((a, b) => a.from.localeCompare(b.from));
  // an entry that repeats the one before it changes nothing: drop it
  const targetHistory = history.filter((t, i) => i === 0 || t.kcal !== history[i - 1].kcal || t.protein !== history[i - 1].protein);
  const latest = targetHistory.at(-1);
  return { ...settings, kcal: latest.kcal, protein: latest.protein, targetHistory };
}
