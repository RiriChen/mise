// parser.js — turns a typed or spoken phrase into a list of intents.
//
// Pure functions: no DOM, no database. That means they run in the browser
// AND under `node --test`, so you can unit-test the hardest part of the app.
//
// Pipeline:  raw text → normalize → number words to digits → split units
//            → command? (undo / total / amend / stop) → split into items → parse each item
//
// Output intents:
//   { type: 'item',  food: 'chicken breast', grams: 200 }            mass given
//   { type: 'item',  food: 'egg', servings: 2 }                       count / serving given
//   { type: 'undo' } | { type: 'total' } | { type: 'stop' }
//   { type: 'batchStart', name } | { type: 'batchCancel' }               meal prep (batch.js)
//   { type: 'batchDone', servings?, cookedG? }                         "done, makes 3 servings, 1450 g"
//   { type: 'amend', grams: 227 } | { type: 'amend', servings: 3 }   "change that to half a pound" / "3 servings"
//   { type: 'amend', qty: 180 }                                       no unit: the app reuses the entry's unit

const SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

// grams per unit
export const MASS_UNITS = {
  mg: 0.001, milligram: 0.001, milligrams: 0.001,
  g: 1, gs: 1, gm: 1, gms: 1, gram: 1, grams: 1, gramme: 1, grammes: 1,
  kg: 1000, kgs: 1000, kilo: 1000, kilos: 1000, kilogram: 1000, kilograms: 1000,
  oz: 28.3495, ounce: 28.3495, ounces: 28.3495,
  lb: 453.592, lbs: 453.592, pound: 453.592, pounds: 453.592,
  // ml is treated as grams (true for water/milk, close enough for most liquids)
  ml: 1, milliliter: 1, milliliters: 1, millilitre: 1, millilitres: 1,
};
// these all mean "use the food's saved serving size"
export const SERVING_UNITS = new Set([
  'serving', 'servings', 'scoop', 'scoops', 'slice', 'slices', 'piece', 'pieces',
  'portion', 'portions', 'each', 'x', 'bar', 'bars', 'can', 'cans', 'packet', 'packets',
]);

// words that carry no meaning for logging
const FILLER = new Set([
  'i', 'had', 'have', 'ate', 'add', 'added', 'log', 'logged', 'track', 'of', 'some',
  'please', 'um', 'uh', 'umm', 'like', 'just', 'the', 'okay', 'ok', 'hey', 'so',
]);

const UNICODE_FRAC = { '½': ' 1/2', '¼': ' 1/4', '¾': ' 3/4', '⅓': ' 1/3', '⅔': ' 2/3', '⅛': ' 1/8' };
const fmt = x => String(Math.round(x * 1000) / 1000);

/** Lowercase, strip punctuation, fractions to decimals, split "200g" → "200 g". */
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[½¼¾⅓⅔⅛]/g, c => UNICODE_FRAC[c])
    .replace(/(\d+)\s+(\d+)\/(\d+)/g, (_, w, n, d) => fmt(+w + n / d))  // 1 1/2 → 1.5
    .replace(/(\d+)\/(\d+)/g, (_, n, d) => fmt(n / d))                    // 3/4 → 0.75
    .replace(/[’']/g, '')              // what's → whats
    .replace(/[^a-z0-9.\s,]/g, ' ')    // keep letters, digits, dot, comma
    .replace(/(\d)([a-z])/g, '$1 $2')  // 200g → 200 g
    .replace(/\s+/g, ' ')
    .trim();
}

// fraction words: "half a pound", "a quarter of a pound", "three quarters", "a third"
const DENOM = { half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4 };

/** "one hundred and fifty grams" → "150 grams", "two and a half scoops" → "2.5 scoops". */
export function wordsToNumbers(text) {
  const t = text.split(' ').filter(Boolean);
  const out = [];
  const skipOfA = j => { if (t[j] === 'of') j++; if (t[j] === 'a' || t[j] === 'an') j++; return j; };
  for (let i = 0; i < t.length; ) {
    const w = t[i];
    // half / half a / a half / a quarter of a
    if (w in DENOM) { out.push(fmt(1 / DENOM[w])); i = skipOfA(i + 1); continue; }
    if ((w === 'a' || w === 'an') && t[i + 1] in DENOM) { out.push(fmt(1 / DENOM[t[i + 1]])); i = skipOfA(i + 2); continue; }

    const aScale = (w === 'a' || w === 'an') && (t[i + 1] === 'hundred' || t[i + 1] === 'thousand');
    if (!(w in SMALL || w in TENS || aScale)) {
      out.push(w === 'a' || w === 'an' ? '1' : w);   // "a banana" → "1 banana"
      i++;
      continue;
    }

    // accumulate a multi-word number
    let total = 0, cur = 0, last = 'none', j = i;
    if (aScale) { cur = 1; last = 'small'; j++; }
    while (j < t.length) {
      const x = t[j];
      if (x in SMALL && (last === 'none' || last === 'scale' || (last === 'tens' && SMALL[x] < 10))) {
        cur += SMALL[x]; last = 'small';
      } else if (x in TENS && (last === 'none' || last === 'scale')) {
        cur += TENS[x]; last = 'tens';
      } else if (x === 'hundred' && (last === 'small' || last === 'tens')) {
        cur *= 100; last = 'scale';
      } else if (x === 'thousand' && last !== 'none') {
        total += cur * 1000; cur = 0; last = 'scale';
      } else if (x === 'and' && last === 'scale' && (t[j + 1] in SMALL || t[j + 1] in TENS)) {
        // "one hundred AND fifty" — skip the and
      } else break;
      j++;
    }
    const n = total + cur;
    if (t[j] in DENOM) { out.push(fmt(n / DENOM[t[j]])); i = skipOfA(j + 1); continue; }  // "three quarters"
    out.push(String(n));
    i = j;
  }
  // "2 and 0.5" (from "two and a half") → "2.5", "1 and 0.25" → "1.25"
  return out.join(' ').replace(/(\d+(?:\.\d+)?) and (0\.\d+)\b/g, (_, n, f) => fmt(Number(n) + Number(f)));
}

const UNIT_RE = () => Object.keys(MASS_UNITS).sort((a, b) => b.length - a.length).join('|');
const N = '(\\d+(?:\\.\\d+)?)';

/**
 * Join weights spoken in two parts into one amount, before the phrase is split on "and":
 *   "1 pound and 0.5 chicken" (from "a pound and a half") → "1.5 pound chicken"
 *   "1 lb 4 oz beef" / "1 pound and 4 ounces" / "2 kg 300 g"  → "567 g beef" / ... / "2300 g"
 */
export function combineMass(text) {
  const u = UNIT_RE();
  return text
    .replace(new RegExp(`\\b${N} (${u}) and (0\\.\\d+)\\b`, 'g'), (_, n, unit, f) => `${fmt(Number(n) + Number(f))} ${unit}`)
    .replace(new RegExp(`\\b${N} (${u}) (?:and )?${N} (${u})\\b`, 'g'), (m, n1, u1, n2, u2) =>
      MASS_UNITS[u1] > MASS_UNITS[u2] ? `${fmt(n1 * MASS_UNITS[u1] + n2 * MASS_UNITS[u2])} g` : m);
}

function stripFiller(s) {
  return s.split(' ').filter(w => w && !FILLER.has(w)).join(' ');
}

const NUM = '(\\d+(?:\\.\\d+)?)';
const RE_UNDO = /^(undo|scratch that|delete (that|last|it)|remove (that|last|it)|cancel( that)?|never ?mind)$/;
// meal-prep batches (see batch.js)
const RE_BATCH_START = /^(?:start|begin|new|make|making)(?: a| an| new| another)? (?:batch|meal prep|prep batch|recipe)(?: (?:called|named|for|of))?(?: (.+))?$/;
const RE_BATCH_CANCEL = /^(?:cancel|discard|scrap|delete|throw away)(?: this| that)? (?:batch|meal prep|recipe)$/;
const RE_BATCH_DONE = /^(?:(?:batch|meal prep|recipe) )?(?:done|finish|finished|complete|completed)\b|^(?:it )?makes\b|^(?:cooked|total|finished) weight\b|^(?:it )?weighs\b/;
const SERVING_WORDS = '(?:servings?|portions?|meals?|containers?|people)';

/** "done makes 3 servings 1450 g" → { type: 'batchDone', servings: 3, cookedG: 1450 } */
function batchDone(s) {
  const out = { type: 'batchDone' };
  const mass = s.match(new RegExp(`(\\d+(?:\\.\\d+)?) (${UNIT_RE()})\\b`));
  if (mass) out.cookedG = round1(Number(mass[1]) * MASS_UNITS[mass[2]]);
  const sv = s.match(new RegExp(`(\\d+(?:\\.\\d+)?) ${SERVING_WORDS}\\b`)) || s.match(/\bmakes (\d+(?:\.\d+)?)\b(?: (\w+))?/);
  if (sv && !(sv[2] && sv[2] in MASS_UNITS)) out.servings = Number(sv[1]);
  return out;
}

const RE_STOP = /^(stop listening|done cooking|stop cooking|im done|that s it|thats it|stop)$/;
const RE_TOTAL = /\b(total|totals|remaining|left|status|how much|how many|where am i)\b/;
const RE_AMEND = new RegExp(
  `^(?:change|make|actually|no|correction|fix)(?:\\s+(?:that|it|last|the last one|last one))?(?:\\s+to)?\\s+${NUM}(?:\\s+([a-z]+))?$`
);

function unitOf(word) {
  if (!word) return null;
  if (word in MASS_UNITS) return 'g';
  if (SERVING_UNITS.has(word)) return 'serving';
  return null;
}

/** Parse one item segment like "200 g chicken breast" or "chicken breast 200 grams". */
export function parseItem(seg, { strict = false } = {}) {
  const s = stripFiller(seg);
  if (!s) return null;
  const words = s.split(' ');

  const build = (qty, unitWord, foodWords) => {
    const food = foodWords.join(' ').trim();
    if (!food || /^\d/.test(food)) return null;
    if (unitWord && unitWord in MASS_UNITS) return { type: 'item', food, grams: round1(qty * MASS_UNITS[unitWord]) };
    return { type: 'item', food, servings: qty };
  };

  // 1) quantity first:  "200 g chicken", "2 eggs", "1.5 scoops whey"
  if (/^\d/.test(words[0])) {
    const qty = Number(words[0]);
    const u = unitOf(words[1]);
    return u ? build(qty, words[1], words.slice(2)) : build(qty, null, words.slice(1));
  }
  // 2) quantity last:  "chicken breast 200 grams", "eggs 2"
  const n = words.length;
  if (n >= 2 && unitOf(words[n - 1]) && /^\d/.test(words[n - 2])) {
    return build(Number(words[n - 2]), words[n - 1], words.slice(0, n - 2));
  }
  if (n >= 2 && /^\d/.test(words[n - 1])) {
    return build(Number(words[n - 1]), null, words.slice(0, n - 1));
  }
  // 3) bare food: "banana" → one serving (ignored in strict/cooking mode to avoid logging chatter)
  if (strict) return null;
  return build(1, null, words);
}

/** Main entry point. Returns an array of intents (possibly empty). */
export function parse(text, { strict = false } = {}) {
  let s = combineMass(wordsToNumbers(normalize(text))).replace(/,/g, ' , ').replace(/\s+/g, ' ').trim();
  const bare = stripFiller(s.replace(/,/g, '')).trim();
  if (!bare) return [];

  const start = normalize(text).replace(/,/g, '').replace(/\s+/g, ' ').trim().match(RE_BATCH_START);
  if (start) return [{ type: 'batchStart', name: (start[1] || '').trim() }];
  if (RE_BATCH_CANCEL.test(bare)) return [{ type: 'batchCancel' }];

  if (RE_UNDO.test(bare)) return [{ type: 'undo' }];
  if (RE_STOP.test(bare)) return [{ type: 'stop' }];
  if (RE_BATCH_DONE.test(bare)) return [batchDone(bare)];   // after stop: "done cooking" still stops
  const am = bare.match(RE_AMEND) || s.replace(/,/g, '').trim().match(RE_AMEND);
  if (am) {
    const qty = Number(am[1]), u = am[2];
    if (u in MASS_UNITS) return [{ type: 'amend', grams: round1(qty * MASS_UNITS[u]) }];
    if (SERVING_UNITS.has(u)) return [{ type: 'amend', servings: qty }];
    return [{ type: 'amend', qty }];
  }
  if (RE_TOTAL.test(bare) && !/\d/.test(bare)) return [{ type: 'total' }];

  return s
    .split(/\s*(?:,|\band\b|\bplus\b|\bwith\b|\bthen\b)\s*/)
    .map(seg => parseItem(seg.trim(), { strict }))
    .filter(Boolean);
}

function round1(x) { return Math.round(x * 10) / 10; }
