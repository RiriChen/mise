// targets.js — daily calorie and protein goals that can change from day to day.
// Pure functions: no DOM, no database, so they're unit-tested under `node --test`.
//
// Two kinds of change, kept apart so they don't interfere:
//   settings.targetHistory = [{ from: 'YYYY-MM-DD', kcal, protein }, ...]   oldest first
//       "from this day on": carries forward until the next one; earlier days keep theirs
//   settings.targetDays = { 'YYYY-MM-DD': { kcal, protein } }
//       "just this day": a one-off (a training day, a rest day, fixing a past day)
// A day uses its one-off if it has one, otherwise the ongoing goals in effect.
// settings.kcal / .protein mirror the latest ongoing goals (for older code and backups).

/** The ongoing goals on `day`, ignoring one-offs. */
function ongoing(day, settings) {
  const history = settings?.targetHistory;
  if (!history?.length) return { kcal: settings.kcal, protein: settings.protein };
  let pick = history[0];          // before the first recorded change: the earliest goals we know
  for (const t of history) if (t.from <= day) pick = t;
  return { kcal: pick.kcal, protein: pick.protein };
}

/** The goals that apply on `day`. */
export function targetsFor(day, settings) {
  const one = settings?.targetDays?.[day];
  return one ? { kcal: one.kcal, protein: one.protein } : ongoing(day, settings);
}

/** New settings with ongoing goals changed from `day` on. A one-off on `day` itself is replaced; later one-offs stay. */
export function setTargetsFrom(settings, day, { kcal, protein }) {
  const before = settings.targetHistory?.length
    ? settings.targetHistory
    : [{ from: '0000-01-01', kcal: settings.kcal, protein: settings.protein }];   // what every earlier day had
  const history = [...before.filter(t => t.from !== day), { from: day, kcal, protein }]
    .sort((a, b) => a.from.localeCompare(b.from));
  // an entry that repeats the one before it changes nothing: drop it
  const targetHistory = history.filter((t, i) => i === 0 || t.kcal !== history[i - 1].kcal || t.protein !== history[i - 1].protein);
  const { [day]: _replaced, ...targetDays } = settings.targetDays || {};
  const latest = targetHistory.at(-1);
  return { ...settings, kcal: latest.kcal, protein: latest.protein, targetHistory, targetDays };
}

/** New settings with goals for `day` only (past or planned). Matching the ongoing goals removes the one-off. */
export function setTargetsForDay(settings, day, { kcal, protein }) {
  const { [day]: _old, ...targetDays } = settings.targetDays || {};
  const base = ongoing(day, settings);
  if (kcal !== base.kcal || protein !== base.protein) targetDays[day] = { kcal, protein };
  return { ...settings, targetDays };
}

/** The day after 'YYYY-MM-DD'. */
export function nextDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
