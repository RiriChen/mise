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

// ---------- "which one?": similar foods that tie ----------
// When a phrase matches several foods almost equally (same yogurt, different brands), the app
// asks once and remembers the answer per phrase in settings.foodChoices:
//   { [normName(phrase)]: { id, among: [ids that tied then] } }
// It asks again only if the remembered food is gone or a new food joins the tie.

const TIE = 0.02, MAX_CHOICES = 3;
const sameId = (a, b) => String(a) === String(b);

/** { food, alts } when settled (alts = the other tied foods, for a switch), or { ask: foods }. */
export function pickFood(query, foods, choices = {}) {
  const ranked = rankFoods(query, foods);
  if (!ranked.length) return { food: null, alts: [] };
  // tied: scores within TIE, or another version of the same item: same name before any bracket
  // or comma, and its own words cover everything said. So "greek yogurt" puts the plain one next
  // to Fage and Chobani, and "rice" asks cooked or dry; but "butter" never asks about peanut
  // butter, and "grilled chicken" never asks about raw chicken (it doesn't say "grilled").
  const base = f => normName(String(f.name).split(/[(,]/)[0]);
  const said = normName(query).split(' ');
  const topBase = base(ranked[0].food);
  const sameItem = f => base(f) === topBase &&
    said.every(w => foodVocab([f.name, ...(f.aliases || [])]).has(w));
  const tied = ranked.filter((r, i) => i === 0 || ranked[0].score - r.score <= TIE || sameItem(r.food))
    .slice(0, MAX_CHOICES).map(r => r.food);
  if (tied.length === 1) return { food: tied[0], alts: [] };
  const memo = choices?.[normName(query)];
  const food = memo && tied.find(f => sameId(f.id, memo.id));
  const known = food && tied.every(f => (memo.among || []).some(id => sameId(id, f.id)));
  if (!known) return { ask: tied };
  return { food, alts: tied.filter(f => f !== food) };
}

/** A new foodChoices object with this phrase settled on `food`; `tied` are the foods it was picked from. */
export function rememberChoice(choices, query, food, tied) {
  return { ...(choices || {}), [normName(query)]: { id: food.id, among: tied.map(f => f.id) } };
}

/** What tells the foods apart: the words their names don't share ("Fage", "Chobani"). */
export function choiceLabels(foods) {
  const words = foods.map(f => String(f.name).split(/[\s(),]+/).filter(Boolean));
  const same = i => words.every(w => w[i] !== undefined && w[i].toLowerCase() === words[0][i].toLowerCase());
  let lead = 0;
  while (lead < Math.min(...words.map(w => w.length)) && same(lead)) lead++;
  const rev = words.map(w => [...w].reverse());
  let tail = 0;
  while (tail < Math.min(...words.map(w => w.length)) - lead &&
         rev.every(w => w[tail].toLowerCase() === rev[0][tail].toLowerCase())) tail++;
  return foods.map((f, i) => {
    const label = words[i].slice(lead, words[i].length - tail).join(' ');
    return label || f.name;
  });
}

// words people add around an answer: "the Chobani one", "I had Fage please"
const ANSWER_FILLER = /\b(one|that|this|it|please|i|had|ate|want|pick|use|go|with|the)\b/g;

/** The candidate a spoken or typed answer names, or null if it names none (or several equally). */
export function answerChoice(text, candidates) {
  const q = String(text).toLowerCase().replace(ANSWER_FILLER, ' ').trim();
  if (!q) return null;
  const labels = choiceLabels(candidates);
  const scored = candidates
    .map((food, i) => ({ food, score: Math.max(similarity(q, labels[i]), similarity(q, food.name)) }))
    .sort((a, b) => b.score - a.score);
  if (scored[0].score < MATCH_THRESHOLD) return null;
  if (scored[1] && scored[0].score - scored[1].score <= TIE) return null;
  return scored[0].food;
}

// ---------- Foods tab search ----------
// Not the logging matcher: that one has to settle on one food from a whole phrase, so it only
// takes strong whole-word matches. Search should show anything you might mean while you type:
// "chick" → chicken, "gr yog fa" → Greek yogurt (Fage), "berry" → strawberries.

/** Foods for a search box, best first: name match, then the start of words, then inside words, then typos. */
export function searchFoods(query, foods) {
  const q = normName(query);
  if (!q) return [];
  const qw = q.split(' ');
  const words = s => normName(s).split(' ').filter(Boolean);
  const startsAll = ws => qw.every(w => ws.some(x => x.startsWith(w)));
  const fuzzy = new Map(rankFoods(query, foods).map(r => [r.food, r.score]));
  const tier = food => {
    const name = normName(food.name);
    if (name === q) return 5;
    if (name.startsWith(q)) return 4;
    const nameWords = words(food.name);
    if (startsAll(nameWords)) return 3;
    const all = [...nameWords, ...(food.aliases || []).flatMap(words)];
    if (startsAll(all)) return 2;
    // inside a word ("berry" in strawberries), but not for 1–2 letters: "fa" shouldn't find "nonfat"
    if (qw.every(w => all.some(x => x.startsWith(w) || (w.length >= 3 && x.includes(w))))) return 1;
    return fuzzy.has(food) ? 0.5 : 0;                                 // misspelled: "brocoli"
  };
  return foods
    .map(food => ({ food, t: tier(food) }))
    .filter(r => r.t > 0)
    .sort((a, b) => b.t - a.t || (b.food.useCount || 0) - (a.food.useCount || 0) ||
      a.food.name.localeCompare(b.food.name, undefined, { sensitivity: 'base' }))
    .map(r => r.food);
}
