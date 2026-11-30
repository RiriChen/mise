// batch.js — meal-prep batches: cook once, eat it over several days.
// Pure functions: no DOM, no database, so they're unit-tested under `node --test`.
//
//   start a batch → ingredients you log go into the batch instead of today's totals
//   done, makes 3 servings [, 1450 g cooked] → the batch becomes a food you log from any day
//
// A finished batch is a normal food (source 'batch') with values per 100 g, so it syncs
// and matches like any other. The basis is the cooked weight when you weighed the pot
// (then "480 g chili" is exact), otherwise the raw ingredient weight (then only servings
// make sense, because cooking changes the weight).

import { NUTRIENTS } from './nutrients.js';

const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;

export function newBatch(name, day) {
  return { name: String(name || '').trim() || 'Meal prep', day, items: [] };
}

/** Sum of the ingredients. A nutrient counts as known only if every ingredient has it. */
export function batchTotals(items) {
  const t = { grams: 0, kcal: 0, protein: 0, nutrients: {} };
  for (const i of items) { t.grams += i.grams; t.kcal += i.kcal; t.protein += i.protein; }
  for (const { key } of NUTRIENTS) {
    if (items.length && items.every(i => i.nutrients?.[key] != null)) {
      t.nutrients[key] = items.reduce((s, i) => s + i.nutrients[key], 0);
    }
  }
  return t;
}

/**
 * Turn a batch into a food.
 * @param batch      { name, day, items }
 * @param servings   how many portions it makes (optional if cookedG given)
 * @param cookedG    weight of the finished dish (optional if servings given)
 * @param dateLabel  short date for the name, e.g. "Dec 1"
 * @returns food object, or { error: 'empty' | 'amount' }
 */
export function finishBatch(batch, { servings = null, cookedG = null }, dateLabel) {
  if (!batch?.items?.length) return { error: 'empty' };
  if (!(servings > 0) && !(cookedG > 0)) return { error: 'amount' };
  const t = batchTotals(batch.items);
  const basisG = cookedG > 0 ? cookedG : t.grams;
  const per100 = v => (v / basisG) * 100;
  const nutrients100 = Object.fromEntries(Object.entries(t.nutrients).map(([k, v]) => [k, r2(per100(v))]));
  const alias = batch.name.toLowerCase();
  return {
    name: `${titleCase(batch.name)} (${dateLabel})`,
    aliases: [alias],
    kcal100: r2(per100(t.kcal)),       // 2 decimals: these get multiplied back up to whole servings
    protein100: r2(per100(t.protein)),
    ...(Object.keys(nutrients100).length && { nutrients100 }),
    servingG: servings > 0 ? r1(basisG / servings) : null,
    servingName: 'serving',
    source: 'batch',
    useCount: 0,
    batch: {
      day: batch.day,
      servings: servings > 0 ? servings : null,
      cookedG: cookedG > 0 ? cookedG : null,      // null: values are per 100 g of raw ingredients
      rawG: r1(t.grams),
      totalKcal: r1(t.kcal),
      totalProtein: r1(t.protein),
      ingredients: batch.items.map(i => ({ name: i.name, grams: i.grams })),
    },
  };
}

/**
 * A meal entered by hand, for when you cooked without logging the ingredients.
 * @param name, servings          required
 * @param kcal, protein           required; per serving, or for the whole batch when perServing is false
 * @param nutrients               optional { fat, carbs, ... } on the same basis
 * @param cookedG                 optional weight of the finished dish: lets portions be logged in grams
 * @returns food object, or { error: 'name' | 'servings' | 'kcal' }
 *
 * Without a weight, the values are stored against a nominal 100 g per serving, and like an
 * unweighed batch it can only be logged in servings (the 100 g never shows).
 */
export function manualMeal({ name, servings, kcal, protein = 0, nutrients = {}, perServing = true, cookedG = null }, day, dateLabel) {
  if (!String(name || '').trim()) return { error: 'name' };
  if (!(servings > 0)) return { error: 'servings' };
  if (kcal == null || !(kcal >= 0)) return { error: 'kcal' };
  const times = perServing ? servings : 1;                 // → whole-batch totals
  const weighed = cookedG > 0;
  const basisG = weighed ? cookedG : servings * 100;
  const per100 = v => r2(((v * times) / basisG) * 100);
  const n100 = Object.fromEntries(Object.entries(nutrients).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, per100(Number(v))]));
  return {
    name: `${titleCase(String(name).trim())} (${dateLabel})`,
    aliases: [String(name).trim().toLowerCase()],
    kcal100: per100(kcal),
    protein100: per100(protein || 0),
    ...(Object.keys(n100).length && { nutrients100: n100 }),
    servingG: r1(basisG / servings),
    servingName: 'serving',
    source: 'batch',
    useCount: 0,
    batch: {
      day,
      servings,
      cookedG: weighed ? cookedG : null,
      rawG: weighed ? null : basisG,       // nominal when not weighed, so leftovers still count down
      totalKcal: r1(kcal * times),
      totalProtein: r1((protein || 0) * times),
      ingredients: [],
      manual: true,
    },
  };
}

function titleCase(s) { return s.replace(/\b\w/g, c => c.toUpperCase()); }

// ---------- leftovers ----------
// food.batch.eatenG counts the grams logged from a finished batch (the app adjusts it when
// portions are logged, deleted, undone or changed). food.batch.finishedAt is set when you
// mark it finished by hand, e.g. you threw the rest away.

/** Grams the batch's per-100 g values refer to: the cooked weight, or the raw total when not weighed. */
export const batchBasisG = food => food.batch?.cookedG || food.batch?.rawG || 0;

/** How much of a batch is left. All eaten (within 5%, since portions never add up exactly) counts as finished. */
export function batchLeft(food) {
  const b = food?.batch;
  if (!b) return null;
  const basisG = batchBasisG(food), eatenG = b.eatenG || 0;
  const leftG = Math.max(0, basisG - eatenG);
  return {
    basisG,
    eatenG,
    leftG,
    leftServings: food.servingG ? leftG / food.servingG : null,
    finished: !!b.finishedAt || leftG <= basisG * 0.05,
    byHand: !!b.finishedAt,
  };
}

export const isFinishedBatch = food => !!food?.batch && batchLeft(food).finished;
