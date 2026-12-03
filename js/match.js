// match.js — finds the food in YOUR database that a phrase refers to.
// Pure functions, testable in Node. No API calls happen here: this is what
// keeps day-to-day logging free and instant.
//
// Scoring (0..1), best of the food's name and aliases:
//   1.00  exact match after normalizing ("Eggs" == "egg")
//   ~0.9  every word of the food name is in the phrase ("grilled chicken breast" → "chicken breast"),
//         but only when the phrase's other words just describe it (size, cooking,
//         amount: MODIFIERS) or are words the food itself uses in its name or aliases.
//         "brown rice" or "mango sticky rice drink" must not land on the alias "rice".
//   ~0.8  every word of the phrase is in the food name ("chicken" → "chicken breast")
//   else  fuzzy: max(word overlap, spelling similarity) for mishearings like "brocoli"
// Ties go to the food you log most often.

const STOP = new Set(['of', 'the', 'a', 'an', 'and', 'with', 'from']);

// Words that describe a food without making it a different food. Not raw/cooked/dry:
// those change the values per gram, so they have to match the food's own words.
const MODIFIERS = new Set(('small medium large big extra jumbo mini little bit piece slice serving ' +
  'some my more few couple leftover homemade fresh frozen plain organic hot cold warm ' +
  'grilled roasted baked boiled steamed poached scrambled sauteed seared sliced chopped diced minced shredded mashed ' +
  'at for in on to').split(' ').map(singular));

function singular(w) {
  if (w.length <= 3 || w.endsWith('ss') || w.endsWith('us')) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('es') && /(ch|sh|x)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

export function normName(s) {
  return String(s)
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !STOP.has(w))
    .map(singular)
    .join(' ');
}

function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** vocab: every word of the food's name and aliases (see foodVocab); omit it to judge `name` alone. */
export function similarity(query, name, vocab) {
  const q = normName(query), n = normName(name);
  if (!q || !n) return 0;
  if (q === n) return 1;
  const qt = q.split(' '), nt = n.split(' ');
  const qs = new Set(qt), ns = new Set(nt);
  const inter = qt.filter(w => ns.has(w)).length;
  if (nt.every(w => qs.has(w))) {
    const known = vocab || ns;
    if (qt.every(w => known.has(w) || MODIFIERS.has(w))) {
      return 0.75 + 0.2 * (qt.filter(w => known.has(w)).length / qt.length);
    }
    // the phrase names something else too ("brown rice", "banana bread"): fall through to fuzzy
  }
  if (qt.every(w => ns.has(w))) return 0.65 + 0.2 * (qt.length / nt.length);
  const jaccard = inter / new Set([...qt, ...nt]).size;
  // spelling similarity is for mishearings ("brocoli"), so every word must be a near miss
  // of some word in the name: "brown rice" is not a misspelling of "raw rice"
  const near = w => nt.some(x => levenshtein(w, x) <= Math.max(1, Math.floor(x.length / 3)));
  const lev = qt.every(near) ? 1 - levenshtein(q, n) / Math.max(q.length, n.length) : 0;
  return Math.max(jaccard * 0.8, lev);
}

export const MATCH_THRESHOLD = 0.7;

function foodVocab(names) {
  return new Set(names.flatMap(n => normName(n).split(' ')).filter(Boolean));
}

/** Returns ranked [{ food, score }] above the threshold. */
export function rankFoods(query, foods) {
  return foods
    .map(food => {
      const names = [food.name, ...(food.aliases || [])];
      const vocab = foodVocab(names);
      return { food, score: Math.max(...names.map(n => similarity(query, n, vocab))) };
    })
    .filter(r => r.score >= MATCH_THRESHOLD)
    .sort((a, b) =>
      Math.abs(b.score - a.score) > 0.02 ? b.score - a.score : (b.food.useCount || 0) - (a.food.useCount || 0)
    );
}

export function matchFood(query, foods) {
  return rankFoods(query, foods)[0]?.food || null;
}
