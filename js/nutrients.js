// nutrients.js — the optional nutrients a food can carry besides calories and protein.
// Pure functions: no DOM, no database, so they're unit-tested under `node --test`.
//
// Stored per 100 g on each food as `nutrients100: { fat: 3.6, sodium: 74, ... }`, and
// scaled onto each log entry as `nutrients` when it's logged (like kcal and protein).
// A missing key means "unknown", which is not the same as 0.
// The app only shows calories and protein for now; these are kept for later.
//
// To track another nutrient, add a row here: the food dialog, USDA lookups and
// log entries all pick it up. `usda` lists FoodData Central nutrient ids, in preference order.

export const NUTRIENTS = [
  { key: 'fat', label: 'Fat', unit: 'g', usda: [1004] },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', usda: [1258] },
  { key: 'transFat', label: 'Trans fat', unit: 'g', usda: [1257] },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg', usda: [1253] },
  { key: 'sodium', label: 'Sodium', unit: 'mg', usda: [1093] },
  { key: 'carbs', label: 'Carbohydrates', unit: 'g', usda: [1005] },
  { key: 'fiber', label: 'Fiber', unit: 'g', usda: [1079] },
  { key: 'sugars', label: 'Total sugars', unit: 'g', usda: [2000, 1063] },
  { key: 'addedSugars', label: 'Added sugars', unit: 'g', usda: [1235] },
];

const KEYS = new Set(NUTRIENTS.map(n => n.key));
const round = x => Math.round(x * 100) / 100;

/** Keep only known nutrients with real numbers; small negatives (USDA rounding) become 0. Empty → undefined. */
export function cleanNutrients(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (!KEYS.has(k) || v === '' || v == null) continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = round(Math.max(0, n));
  }
  return Object.keys(out).length ? out : undefined;
}

/** Per-100 g values → amounts in `grams` of the food. */
export function scaleNutrients(n100, grams) {
  if (!n100) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(n100)) if (KEYS.has(k)) out[k] = round((v * grams) / 100);
  return Object.keys(out).length ? out : undefined;
}
