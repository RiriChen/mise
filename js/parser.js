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
//   { type: 'amend', qty: 180, unit: 'g' | 'serving' | null }

const SMALL = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

// grams per unit
export const MASS_UNITS = {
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

/** Lowercase, strip punctuation, split "200g" → "200 g". */
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[’']/g, '')              // what's → whats
    .replace(/[^a-z0-9.\s,]/g, ' ')    // keep letters, digits, dot, comma
    .replace(/(\d)([a-z])/g, '$1 $2')  // 200g → 200 g
    .replace(/\s+/g, ' ')
    .trim();
}

/** "one hundred and fifty grams" → "150 grams", "two and a half scoops" → "2.5 scoops". */
export function wordsToNumbers(text) {
  const t = text.split(' ').filter(Boolean);
  const out = [];
  for (let i = 0; i < t.length; ) {
    const w = t[i];
    // half / half a / a half
    if (w === 'half') { out.push('0.5'); i += (t[i + 1] === 'a' || t[i + 1] === 'an') ? 2 : 1; continue; }
    if ((w === 'a' || w === 'an') && t[i + 1] === 'half') { out.push('0.5'); i += 2; continue; }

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
    out.push(String(total + cur));
    i = j;
  }
  // "2 and 0.5" (from "two and a half") → "2.5"
  return out.join(' ').replace(/(\d+(?:\.\d+)?) and 0\.5\b/g, (_, n) => String(Number(n) + 0.5));
}

function stripFiller(s) {
  return s.split(' ').filter(w => w && !FILLER.has(w)).join(' ');
}

const NUM = '(\\d+(?:\\.\\d+)?)';
const RE_UNDO = /^(undo|scratch that|delete (that|last|it)|remove (that|last|it)|cancel( that)?|never ?mind)$/;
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
  let s = wordsToNumbers(normalize(text)).replace(/,/g, ' , ').replace(/\s+/g, ' ').trim();
  const bare = stripFiller(s.replace(/,/g, '')).trim();
  if (!bare) return [];

  if (RE_UNDO.test(bare)) return [{ type: 'undo' }];
  if (RE_STOP.test(bare)) return [{ type: 'stop' }];
  const am = bare.match(RE_AMEND) || s.replace(/,/g, '').trim().match(RE_AMEND);
  if (am) return [{ type: 'amend', qty: Number(am[1]), unit: unitOf(am[2]) }];
  if (RE_TOTAL.test(bare) && !/\d/.test(bare)) return [{ type: 'total' }];

  return s
    .split(/\s*(?:,|\band\b|\bplus\b|\bwith\b|\bthen\b)\s*/)
    .map(seg => parseItem(seg.trim(), { strict }))
    .filter(Boolean);
}

function round1(x) { return Math.round(x * 10) / 10; }
