// usda.js — USDA FoodData Central lookup. Only called when a food is NOT in your
// database; the result is saved locally, so each new food costs one lookup ever.
//
// Free key: https://fdc.nal.usda.gov/api-key-signup  (1,000 requests/hour)
// The key is stored on your device (Settings), never in the code — don't commit it.
//
// We search "Foundation" and "SR Legacy" data: generic whole foods with values per 100 g.

const BASE = 'https://api.nal.usda.gov/fdc/v1';

import { NUTRIENTS, cleanNutrients } from './nutrients.js';

const ENERGY_IDS = [1008, 2047, 2048]; // Energy (kcal), Atwater general, Atwater specific
const PROTEIN_ID = 1003;

function nutrient(food, ids) {
  for (const id of ids) {
    const n = (food.foodNutrients || []).find(
      x => (x.nutrientId ?? x.nutrient?.id) === id && String(x.unitName ?? x.nutrient?.unitName ?? '').toUpperCase() !== 'KJ'
    );
    const v = n?.value ?? n?.amount;
    if (v != null) return Number(v);
  }
  return null;
}

/** One search result → { fdcId, description, dataType, kcal100, protein100, nutrients100 } (pure, tested) */
export function parseUSDAFood(f) {
  return {
    fdcId: f.fdcId,
    description: f.description,
    dataType: f.dataType,
    kcal100: nutrient(f, ENERGY_IDS),
    protein100: nutrient(f, [PROTEIN_ID]) ?? 0,
    nutrients100: cleanNutrients(Object.fromEntries(NUTRIENTS.map(n => [n.key, nutrient(f, n.usda)]))),
  };
}

/** Returns [{ fdcId, description, dataType, kcal100, protein100, nutrients100 }] */
export async function searchUSDA(query, apiKey, { pageSize = 8 } = {}) {
  if (!apiKey) throw new Error('Add your USDA API key in Settings first');
  const res = await fetch(`${BASE}/foods/search?api_key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, dataType: ['Foundation', 'SR Legacy'], pageSize }),
  });
  if (res.status === 403) throw new Error('USDA rejected the API key');
  if (res.status === 429) throw new Error('USDA rate limit hit — try again in an hour');
  if (!res.ok) throw new Error(`USDA error ${res.status}`);
  const data = await res.json();
  return (data.foods || []).map(parseUSDAFood).filter(f => f.kcal100 != null);
}
