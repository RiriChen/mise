// Run with:  node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, wordsToNumbers, normalize } from '../js/parser.js';
import { matchFood, searchFoods, pickFood, choiceLabels, rememberChoice, answerChoice } from '../js/match.js';
import { SEED_FOODS } from '../js/foods-seed.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const one = (text, opts) => parse(text, opts)[0];

test('number words become digits', () => {
  assert.equal(wordsToNumbers('two hundred grams'), '200 grams');
  assert.equal(wordsToNumbers('one hundred and fifty grams rice'), '150 grams rice');
  assert.equal(wordsToNumbers('a hundred grams'), '100 grams');
  assert.equal(wordsToNumbers('twenty five g'), '25 g');
  assert.equal(wordsToNumbers('two and a half scoops'), '2.5 scoops');
  assert.equal(wordsToNumbers('half an avocado'), '0.5 avocado');
  assert.equal(wordsToNumbers('a banana'), '1 banana');
});

test('normalize splits glued units', () => {
  assert.equal(normalize('200g Chicken!'), '200 g chicken');
  assert.equal(normalize('1.5kg potato'), '1.5 kg potato');
});

test('quantity first, mass units', () => {
  assert.deepEqual(one('200 grams chicken breast'), { type: 'item', food: 'chicken breast', grams: 200 });
  assert.deepEqual(one('add 200g of chicken breast'), { type: 'item', food: 'chicken breast', grams: 200 });
  assert.deepEqual(one('4 oz salmon'), { type: 'item', food: 'salmon', grams: 113.4 });
  assert.deepEqual(one('one hundred and fifty grams of cooked rice'), { type: 'item', food: 'cooked rice', grams: 150 });
});

test('quantity last', () => {
  assert.deepEqual(one('chicken breast 182 grams'), { type: 'item', food: 'chicken breast', grams: 182 });
  assert.deepEqual(one('eggs 3'), { type: 'item', food: 'eggs', servings: 3 });
});

test('counts and servings', () => {
  assert.deepEqual(one('two eggs'), { type: 'item', food: 'eggs', servings: 2 });
  assert.deepEqual(one('1.5 scoops whey'), { type: 'item', food: 'whey', servings: 1.5 });
  assert.deepEqual(one('a banana'), { type: 'item', food: 'banana', servings: 1 });
});

test('several items in one phrase', () => {
  const r = parse('2 eggs and 30 grams of oats, plus a banana');
  assert.equal(r.length, 3);
  assert.deepEqual(r.map(x => x.food), ['eggs', 'oats', 'banana']);
  assert.equal(r[1].grams, 30);
});

test('commands', () => {
  assert.deepEqual(one('undo'), { type: 'undo' });
  assert.deepEqual(one('scratch that'), { type: 'undo' });
  assert.deepEqual(one("what's my total"), { type: 'total' });
  assert.deepEqual(one('how much protein is left'), { type: 'total' });
  assert.deepEqual(one('change that to 180'), { type: 'amend', qty: 180 });
  assert.deepEqual(one('make it two hundred grams'), { type: 'amend', grams: 200 });
  assert.deepEqual(one('change it to 1 lb'), { type: 'amend', grams: 453.6 });
  assert.deepEqual(one('change that to half a pound'), { type: 'amend', grams: 226.8 });
  assert.deepEqual(one('change that to 1 lb 4 oz'), { type: 'amend', grams: 567 });
  assert.deepEqual(one('change that to 3 servings'), { type: 'amend', servings: 3 });
  assert.deepEqual(one('done cooking'), { type: 'stop' });
});

test('strict mode ignores chatter without a quantity', () => {
  assert.equal(parse('I need to grab the chicken', { strict: true }).length, 0);
  assert.equal(parse('chicken', { strict: false }).length, 1);
  assert.equal(parse('150 g chicken', { strict: true }).length, 1);
});

test('matches against the seed database', () => {
  const foods = SEED_FOODS.map((f, i) => ({ ...f, id: i + 1 }));
  const name = q => matchFood(q, foods)?.name ?? null;
  assert.equal(name('chicken breast'), 'Chicken breast (raw)');
  assert.equal(name('grilled chicken'), 'Chicken breast (cooked)');
  assert.equal(name('eggs'), 'Egg, whole');
  assert.equal(name('egg whites'), 'Egg white');
  assert.equal(name('brocoli'), 'Broccoli (raw)');         // misheard / misspelled
  assert.equal(name('cooked white rice'), 'White rice (cooked)');
  assert.equal(name('olive oil'), 'Olive oil');
  assert.equal(name('whey protein'), null);                // unknown → triggers label/USDA flow
  assert.equal(name('turkey bacon'), null);
});

test('a short alias inside a longer phrase does not swallow it', () => {
  const foods = SEED_FOODS.map((f, i) => ({ ...f, id: i + 1 }));
  const name = q => matchFood(q, foods)?.name ?? null;
  // extra words that name a different food → no match, so it goes to the label/USDA flow
  assert.equal(name('mango coconut sticky rice drink from heytea'), null);
  assert.equal(name('brown rice'), null);
  assert.equal(name('banana bread'), null);
  assert.equal(name('egg fried rice'), null);
  assert.equal(name('chicken noodle soup'), null);
  assert.equal(name('chicken thigh skin on'), null);
  // extra words that only describe size, cooking or amount still match
  assert.equal(name('grilled chicken breast'), 'Chicken breast (cooked)');
  assert.equal(name('scrambled eggs'), 'Egg, whole');
  assert.equal(name('large eggs'), 'Egg, whole');
  assert.equal(name('some rice'), 'White rice (cooked)');
  assert.equal(name('fresh broccoli'), 'Broccoli (raw)');
  // once saved, the drink matches itself, with or without the shop
  const drink = { id: 99, name: 'Mango coconut sticky rice drink (Heytea)', kcal100: 60, protein100: 0.5 };
  const withDrink = [...foods, drink];
  assert.equal(matchFood('mango coconut sticky rice drink from heytea', withDrink)?.id, 99);
  assert.equal(matchFood('mango sticky rice drink', withDrink)?.id, 99);
});

test('fractions', () => {
  assert.equal(normalize('3/4 lb beef'), '0.75 lb beef');
  assert.equal(normalize('1 1/2 lb salmon'), '1.5 lb salmon');
  assert.equal(normalize('½ lb beef'), '0.5 lb beef');
  assert.equal(normalize('1½ kg potatoes'), '1.5 kg potatoes');
  assert.equal(wordsToNumbers('a quarter pound'), '0.25 pound');
  assert.equal(wordsToNumbers('a quarter of a pound'), '0.25 pound');
  assert.equal(wordsToNumbers('three quarters of a pound'), '0.75 pound');
  assert.equal(wordsToNumbers('one and a quarter pounds'), '1.25 pounds');
});

test('weights in every common unit', () => {
  const g = t => one(t).grams;
  assert.equal(g('1.2 kilos potatoes'), 1200);
  assert.equal(g('half a kilo of rice'), 500);
  assert.equal(g('1lb chicken'), 453.6);
  assert.equal(g('half a pound of beef'), 226.8);
  assert.equal(g('quarter pound beef'), 113.4);
  assert.equal(g('3/4 lb beef'), 340.2);
  assert.equal(g('six ounces of chicken'), 170.1);
  assert.equal(g('salmon 6 oz'), 170.1);
  assert.equal(g('one and a half pounds chicken'), 680.4);
  assert.equal(g('500 mg creatine'), 0.5);
  assert.equal(g('350 milligrams salt'), 0.4);
});

test('weights said in two parts', () => {
  assert.deepEqual(one('1 lb 4 oz ground beef'), { type: 'item', food: 'ground beef', grams: 567 });
  assert.deepEqual(one('one pound four ounces of chicken'), { type: 'item', food: 'chicken', grams: 567 });
  assert.deepEqual(one('1 pound and 4 ounces chicken'), { type: 'item', food: 'chicken', grams: 567 });
  assert.deepEqual(one('2 kg 300 g potatoes'), { type: 'item', food: 'potatoes', grams: 2300 });
  assert.deepEqual(one('a pound and a half of chicken'), { type: 'item', food: 'chicken', grams: 680.4 });
  assert.deepEqual(one('a kilo and a half potatoes'), { type: 'item', food: 'potatoes', grams: 1500 });
  assert.deepEqual(parse('1 lb 4 oz beef and 2 eggs').map(x => x.grams ?? x.servings), [567, 2]);
  // two separate foods are not merged
  assert.deepEqual(parse('200 g chicken and 4 oz salmon').map(x => x.grams), [200, 113.4]);
});

test('version.js is valid and matches package.json', () => {
  const ctx = { self: {} };
  vm.runInNewContext(readFileSync(new URL('../version.js', import.meta.url), 'utf8'), ctx);
  const { version, date } = ctx.self.MISE_VERSION;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('first sign-in copies this device into the account without duplicates', async () => {
  const { planMigration } = await import('../js/migrate.js');
  let n = 0;
  const newId = () => `id${++n}`;
  const localFoods = [
    { id: 1, name: 'Egg, whole', kcal100: 143 },
    { id: 2, name: 'Whey protein', kcal100: 400 },
  ];
  const localEntries = [
    { id: 7, foodId: 1, day: '2026-11-30', grams: 100 },
    { id: 8, foodId: 2, day: '2026-11-30', grams: 30 },
  ];
  // empty account: everything goes up with new ids, entries follow their foods
  const fresh = planMigration({ localFoods, localEntries, remoteFoods: [], newId });
  assert.deepEqual(fresh.foods.map(f => [f.id, f.name]), [['id1', 'Egg, whole'], ['id2', 'Whey protein']]);
  assert.deepEqual(fresh.entries.map(e => [e.id, e.foodId]), [['id3', 'id1'], ['id4', 'id2']]);

  // account already has eggs (second device): reuse it, don't upload a second copy
  n = 0;
  const second = planMigration({ localFoods, localEntries, remoteFoods: [{ id: 'cloud-egg', name: 'Egg, Whole' }], newId });
  assert.deepEqual(second.foods.map(f => f.name), ['Whey protein']);
  assert.deepEqual(second.entries.map(e => e.foodId), ['cloud-egg', 'id1']);
});

test('service worker caches the same Firebase SDK version the app loads', () => {
  const sdk = file => readFileSync(new URL(file, import.meta.url), 'utf8').match(/gstatic\.com\/firebasejs\/([\d.]+)/)[1];
  assert.equal(sdk('../sw.js'), sdk('../js/cloud.js'));
});

test('optional nutrients: cleaning and scaling', async () => {
  const { cleanNutrients, scaleNutrients, NUTRIENTS } = await import('../js/nutrients.js');
  assert.deepEqual(cleanNutrients({ fat: '3.5', carbs: '', fiber: null, sugars: -0.4, bogus: 5, sodium: 'abc' }), { fat: 3.5, sugars: 0 });
  assert.equal(cleanNutrients({}), undefined);
  assert.equal(cleanNutrients({ fat: '' }), undefined);                       // blank = unknown, not 0
  assert.deepEqual(cleanNutrients({ fiber: 0 }), { fiber: 0 });               // a real 0 is kept
  assert.deepEqual(scaleNutrients({ fat: 10, sodium: 476 }, 32), { fat: 3.2, sodium: 152.32 });
  assert.equal(scaleNutrients(undefined, 100), undefined);
  assert.equal(new Set(NUTRIENTS.map(n => n.key)).size, NUTRIENTS.length);
});

test('USDA results carry the optional nutrients', async () => {
  const { parseUSDAFood } = await import('../js/usda.js');
  const r = parseUSDAFood({
    fdcId: 2646170, description: 'Chicken, breast, boneless, skinless, raw', dataType: 'Foundation',
    foodNutrients: [
      { nutrientId: 1003, value: 22.5, unitName: 'G' }, { nutrientId: 2047, value: 106, unitName: 'KCAL' },
      { nutrientId: 1004, value: 1.93, unitName: 'G' }, { nutrientId: 1005, value: -0.428, unitName: 'G' },
      { nutrientId: 1093, value: 65.8, unitName: 'MG' }, { nutrientId: 1253, value: 72.7, unitName: 'MG' },
      { nutrientId: 1063, value: 0, unitName: 'G' },
    ],
  });
  assert.equal(r.kcal100, 106);
  assert.deepEqual(r.nutrients100, { fat: 1.93, cholesterol: 72.7, sodium: 65.8, carbs: 0, sugars: 0 });
});

test('every starter food has USDA nutrients that agree with it', async () => {
  const { NUTRIENTS } = await import('../js/nutrients.js');
  const keys = new Set(NUTRIENTS.map(n => n.key));
  for (const f of SEED_FOODS) {
    assert.ok(f.fdcId && f.nutrients100, `${f.name} has nutrients`);
    for (const k of Object.keys(f.nutrients100)) assert.ok(keys.has(k), `${f.name}: unknown nutrient ${k}`);
    // energy from fat + carbs + protein should be in the same ballpark as the stated calories
    // (fiber counts about 2 kcal/g, not 4)
    const { fat = 0, carbs = 0, fiber = 0 } = f.nutrients100;
    const est = 9 * fat + 4 * (carbs - fiber) + 2 * fiber + 4 * f.protein100;
    assert.ok(Math.abs(est - f.kcal100) / f.kcal100 < 0.2, `${f.name}: ${est} vs ${f.kcal100} kcal`);
  }
});

test('meal-prep batch commands', () => {
  assert.deepEqual(one('start a batch'), { type: 'batchStart', name: '' });
  assert.deepEqual(one('start a batch called chicken rice bowls'), { type: 'batchStart', name: 'chicken rice bowls' });
  assert.deepEqual(one('make a batch of chili'), { type: 'batchStart', name: 'chili' });
  assert.deepEqual(one('new meal prep 3 bean chili'), { type: 'batchStart', name: '3 bean chili' });
  assert.deepEqual(one('done, makes 3 servings'), { type: 'batchDone', servings: 3 });
  assert.deepEqual(one('done makes three servings and it weighs 1450 grams'), { type: 'batchDone', servings: 3, cookedG: 1450 });
  assert.deepEqual(one('batch done 1 kg 450 g'), { type: 'batchDone', cookedG: 1450 });
  assert.deepEqual(one('makes 4'), { type: 'batchDone', servings: 4 });
  assert.deepEqual(one('done'), { type: 'batchDone' });
  assert.deepEqual(one('cancel batch'), { type: 'batchCancel' });
  assert.deepEqual(one('done cooking'), { type: 'stop' });              // still stops cooking mode
});

test('finishing a batch makes a food you can eat from for days', async () => {
  const { newBatch, batchTotals, finishBatch } = await import('../js/batch.js');
  const b = newBatch('chicken rice bowls', '2026-11-30');
  b.items.push(
    { name: 'Chicken breast (raw)', grams: 600, kcal: 720, protein: 135, nutrients: { fat: 15.72, carbs: 0 } },
    { name: 'White rice (dry)', grams: 300, kcal: 1095, protein: 21.4, nutrients: { fat: 1.98, carbs: 240 } },
    { name: 'Olive oil', grams: 27, kcal: 238.7, protein: 0, nutrients: { carbs: 0 } },   // fat unknown here
  );
  const t = batchTotals(b.items);
  assert.equal(Math.round(t.kcal), 2054);
  assert.deepEqual(Object.keys(t.nutrients), ['carbs']);                // fat unknown for one ingredient → unknown

  // even split, no weighing: per serving = a third of everything
  const even = finishBatch(b, { servings: 3 }, 'Nov 30');
  assert.equal(even.name, 'Chicken Rice Bowls (Nov 30)');
  assert.deepEqual(even.aliases, ['chicken rice bowls']);
  assert.equal(Math.round((even.kcal100 * even.servingG) / 100), 685);
  assert.equal(even.batch.cookedG, null);

  // weighed after cooking: grams of the cooked dish are exact
  const weighed = finishBatch(b, { servings: 3, cookedG: 1450 }, 'Nov 30');
  assert.equal(weighed.servingG, 483.3);
  assert.equal(Math.round((weighed.kcal100 * 480) / 100), 680);         // a 480 g container
  assert.equal(weighed.nutrients100.carbs, 16.55);

  assert.deepEqual(finishBatch(b, {}, 'Nov 30'), { error: 'amount' });
  assert.deepEqual(finishBatch(newBatch('x', 'd'), { servings: 2 }, 'd'), { error: 'empty' });
});

test('batch leftovers', async () => {
  const { batchLeft, isFinishedBatch } = await import('../js/batch.js');
  const weighed = { servingG: 483.3, batch: { cookedG: 1450, rawG: 1030, eatenG: 0 } };
  assert.equal(batchLeft(weighed).leftServings, 1450 / 483.3);
  weighed.batch.eatenG = 480 + 485;                                     // two uneven containers
  assert.equal(Math.round(batchLeft(weighed).leftG), 485);
  assert.equal(isFinishedBatch(weighed), false);
  weighed.batch.eatenG += 470;                                          // 15 g left in the pot: close enough
  assert.equal(isFinishedBatch(weighed), true);

  const unweighed = { servingG: 250, batch: { cookedG: null, rawG: 500, eatenG: 250 } };   // per raw weight
  assert.equal(batchLeft(unweighed).leftServings, 1);
  assert.equal(isFinishedBatch({ ...unweighed, batch: { ...unweighed.batch, finishedAt: 1 } }), true);  // marked by hand
  assert.equal(isFinishedBatch({ name: 'Egg' }), false);                // not a batch
});

test('meals entered by hand (cooked without logging ingredients)', async () => {
  const { manualMeal, batchLeft } = await import('../js/batch.js');
  // per serving, no weight: servings only
  const chili = manualMeal({ name: 'chili', servings: 4, kcal: 650, protein: 40, nutrients: { fat: 25, fiber: '' } }, '2026-11-30', 'Nov 30');
  assert.equal(chili.name, 'Chili (Nov 30)');
  assert.equal(Math.round((chili.kcal100 * chili.servingG) / 100), 650);
  assert.equal(Math.round((chili.nutrients100.fat * chili.servingG) / 100), 25);
  assert.equal(chili.nutrients100.fiber, undefined);                    // blank stays unknown
  assert.equal(chili.batch.cookedG, null);
  assert.equal(batchLeft(chili).leftServings, 4);
  assert.equal(chili.batch.totalKcal, 2600);
  // whole-batch totals with a cooked weight: grams work
  const curry = manualMeal({ name: 'curry', servings: 3, kcal: 2100, protein: 150, perServing: false, cookedG: 1500 }, '2026-11-30', 'Nov 30');
  assert.equal(curry.kcal100, 140);
  assert.equal(curry.servingG, 500);
  assert.equal(Math.round((curry.kcal100 * curry.servingG) / 100), 700);
  assert.deepEqual(manualMeal({ name: '', servings: 2, kcal: 1 }, 'd', 'd'), { error: 'name' });
  assert.deepEqual(manualMeal({ name: 'x', servings: 0, kcal: 1 }, 'd', 'd'), { error: 'servings' });
  assert.deepEqual(manualMeal({ name: 'x', servings: 2, kcal: null }, 'd', 'd'), { error: 'kcal' });
});

test('calendar month grid and day totals', async () => {
  const { monthGrid, monthRange, summarizeDays } = await import('../js/calendar.js');
  // November 2026 starts on a Sunday and has 30 days
  const nov = monthGrid(2026, 10);
  assert.equal(nov[0][0], '2026-11-01');
  assert.equal(nov.flat().filter(Boolean).length, 30);
  assert.ok(nov.every(w => w.length === 7));
  // February 2027 starts on a Monday: one padding cell
  assert.deepEqual(monthGrid(2027, 1)[0].slice(0, 2), [null, '2027-02-01']);
  assert.deepEqual(monthRange(2028, 1), { from: '2028-02-01', to: '2028-02-29' });   // leap year
  const days = summarizeDays([
    { day: '2026-11-29', kcal: 1800, protein: 160 }, { day: '2026-11-29', kcal: 500, protein: 10 },
    { day: '2026-11-30', kcal: 2700, protein: 120 },
  ]);
  assert.deepEqual(days.get('2026-11-29'), { kcal: 2300, protein: 170, count: 2 });
});

test('daily goals that change over time', async () => {
  const { targetsFor, setTargetsFrom } = await import('../js/targets.js');
  let s = { kcal: 2500, protein: 150 };                                   // no history yet: one goal for all days
  assert.deepEqual(targetsFor('2026-11-01', s), { kcal: 2500, protein: 150 });

  s = setTargetsFrom(s, '2026-11-30', { kcal: 2200, protein: 170 });      // cut starts today
  assert.deepEqual(targetsFor('2026-11-29', s), { kcal: 2500, protein: 150 });   // yesterday keeps its goals
  assert.deepEqual(targetsFor('2026-11-30', s), { kcal: 2200, protein: 170 });
  assert.deepEqual(targetsFor('2026-12-05', s), { kcal: 2200, protein: 170 });   // carries forward
  assert.equal(s.kcal, 2200);

  s = setTargetsFrom(s, '2026-11-30', { kcal: 2300, protein: 170 });      // changed again the same day: replaces
  assert.equal(s.targetHistory.length, 2);
  assert.equal(targetsFor('2026-11-30', s).kcal, 2300);

  s = setTargetsFrom(s, '2026-12-02', { kcal: 2800, protein: 180 });      // a training day
  s = setTargetsFrom(s, '2026-12-03', { kcal: 2300, protein: 170 });      // back to normal
  assert.deepEqual(['2026-12-01', '2026-12-02', '2026-12-03'].map(d => targetsFor(d, s).kcal), [2300, 2800, 2300]);

  const same = setTargetsFrom(s, '2026-12-04', { kcal: 2300, protein: 170 });   // no real change: nothing added
  assert.equal(same.targetHistory.length, s.targetHistory.length);
});

test('goals for one specific day, past or planned', async () => {
  const { targetsFor, setTargetsFrom, setTargetsForDay, nextDay } = await import('../js/targets.js');
  assert.equal(nextDay('2026-11-30'), '2026-12-01');
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
  assert.equal(nextDay('2028-02-28'), '2028-02-29');
  const kcal = (s, days) => days.map(d => targetsFor(d, s).kcal);

  let s = { kcal: 2300, protein: 170 };
  s = setTargetsForDay(s, '2026-12-07', { kcal: 2800, protein: 180 });      // next Monday: training day
  assert.deepEqual(kcal(s, ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-20']), [2300, 2800, 2300, 2300]);
  assert.deepEqual(targetsFor('2026-12-07', s), { kcal: 2800, protein: 180 });

  s = setTargetsForDay(s, '2026-11-20', { kcal: 3000, protein: 150 });      // fix a past day
  assert.deepEqual(kcal(s, ['2026-11-19', '2026-11-20', '2026-11-21']), [2300, 3000, 2300]);

  // a one-day goal inside a later "from this day on" change keeps that change after it
  s = setTargetsFrom(s, '2026-12-10', { kcal: 2100, protein: 170 });
  s = setTargetsForDay(s, '2026-12-12', { kcal: 2700, protein: 180 });
  assert.deepEqual(kcal(s, ['2026-12-11', '2026-12-12', '2026-12-13']), [2100, 2700, 2100]);

  // setting a day back to what it would have been anyway leaves no trace
  const before = Object.keys(s.targetDays).length;
  s = setTargetsForDay(s, '2026-12-15', { kcal: 2100, protein: 170 });
  assert.equal(Object.keys(s.targetDays).length, before);

  // a later "from this day on" change carries past the one-offs, which stay as they were
  s = setTargetsFrom(s, '2026-11-01', { kcal: 2000, protein: 160 });
  assert.deepEqual(kcal(s, ['2026-10-31', '2026-11-01', '2026-11-20', '2026-11-21', '2026-12-07', '2026-12-08']), [2300, 2000, 3000, 2000, 2800, 2000]);
  // ...but the 12-10 change after it still takes over from then on
  assert.deepEqual(kcal(s, ['2026-12-11', '2026-12-12', '2026-12-13']), [2100, 2700, 2100]);
  // and setting "from" a day that had a one-off replaces that one-off
  s = setTargetsFrom(s, '2026-12-07', { kcal: 2400, protein: 170 });
  assert.equal(targetsFor('2026-12-07', s).kcal, 2400);
});

test('similar foods: ask once, then remember', () => {
  const fage = { id: 1, name: 'Greek yogurt (Fage)', kcal100: 59, protein100: 10 };
  const chobani = { id: 2, name: 'Greek yogurt (Chobani)', kcal100: 60, protein100: 10 };
  const milk = { id: 'u3', name: 'Whole milk', kcal100: 61, protein100: 3.2 };
  const siggi = { id: 4, name: 'Greek yogurt (Siggi)', kcal100: 70, protein100: 11 };
  const foods = [fage, chobani, milk];
  const ids = r => r.map(f => f.id).sort();

  assert.deepEqual(ids(pickFood('greek yogurt', foods).ask), [1, 2]);
  const named = pickFood('chobani greek yogurt', foods);
  assert.equal(named.ask, undefined);
  assert.equal(named.food.id, 2);
  assert.equal(pickFood('whole milk', foods).food.id, 'u3');
  assert.deepEqual(pickFood('whole milk', foods).alts, []);
  assert.equal(pickFood('turkey bacon', foods).food, null);

  // answered once → remembered, with the other one offered as a switch
  const c = rememberChoice({}, 'Greek yogurt', fage, [fage, chobani]);
  const again = pickFood('greek yogurt', foods, c);
  assert.equal(again.food.id, 1);
  assert.deepEqual(again.alts.map(f => f.id), [2]);
  assert.equal(pickFood('greek yogurts', foods, c).food.id, 1);       // same phrase after normalizing

  // remembered food deleted → asks again (here only one is left, so no question)
  assert.equal(pickFood('greek yogurt', [chobani, siggi], c).ask.length, 2);
  // a new similar food joins → asks once more
  assert.equal(pickFood('greek yogurt', [...foods, siggi], c).ask.length, 3);

  // cloud ids are strings
  const a = { ...fage, id: 'a' }, b = { ...chobani, id: 'b' };
  const cs = rememberChoice({}, 'greek yogurt', b, [a, b]);
  assert.equal(pickFood('greek yogurt', [a, b], cs).food.id, 'b');

  assert.deepEqual(choiceLabels([fage, chobani]), ['Fage', 'Chobani']);
  assert.deepEqual(choiceLabels([{ name: 'Fage 0% Greek yogurt' }, { name: 'Chobani Greek yogurt' }]), ['Fage 0%', 'Chobani']);
  assert.deepEqual(choiceLabels([{ name: 'Oat milk' }, { name: 'Oat milk' }]), ['Oat milk', 'Oat milk']);
  assert.deepEqual(choiceLabels([{ name: 'Greek yogurt, nonfat plain' }, fage]), ['nonfat plain', 'Fage']);

  assert.equal(answerChoice('fage', [fage, chobani]).id, 1);
  assert.equal(answerChoice('the chobani one', [fage, chobani]).id, 2);
  assert.equal(answerChoice('200 g chicken', [fage, chobani]), null);
  assert.equal(answerChoice('greek yogurt', [fage, chobani]), null);    // still a tie
});

test('similar foods: other versions of the same item count, different foods do not', () => {
  const seed = SEED_FOODS.map((f, i) => ({ ...f, id: i + 1 }));
  const fage = { id: 101, name: 'Greek yogurt (Fage)', kcal100: 54, protein100: 10 };
  const chobani = { id: 102, name: 'Greek yogurt (Chobani)', kcal100: 63, protein100: 11 };
  const foods = [...seed, fage, chobani];
  const asked = q => (pickFood(q, foods).ask || []).map(f => f.name).sort();
  assert.deepEqual(asked('greek yogurt'), ['Greek yogurt (Chobani)', 'Greek yogurt (Fage)', 'Greek yogurt, nonfat plain']);
  assert.deepEqual(asked('rice'), ['White rice (cooked)', 'White rice (dry)']);
  // said enough to tell them apart, or not the same item: no question
  for (const q of ['cooked rice', 'grilled chicken', 'butter', 'potato', 'peanut butter', 'olive oil', 'fage greek yogurt']) {
    assert.equal(pickFood(q, foods).ask, undefined, q);
  }
});

test('food search finds partial words', () => {
  const foods = [...SEED_FOODS.map((f, i) => ({ ...f, id: i + 1 })),
    { id: 101, name: 'Greek yogurt (Fage)', kcal100: 54, protein100: 10 },
    { id: 102, name: 'Strawberries', kcal100: 32, protein100: 0.7 }];
  const names = q => searchFoods(q, foods).map(f => f.name);
  // the start of a word
  assert.ok(names('chick').length >= 3);
  assert.ok(names('chick').every(n => /chicken/i.test(n)));
  assert.deepEqual(names('yog').sort(), ['Greek yogurt (Fage)', 'Greek yogurt, nonfat plain']);
  assert.ok(names('ri').includes('White rice (cooked)'));
  // several partial words, any order
  assert.deepEqual(names('gr yog fa'), ['Greek yogurt (Fage)']);
  assert.deepEqual(names('breast cook'), ['Chicken breast (cooked)']);
  // inside a word, plurals, aliases, brands in brackets
  assert.deepEqual(names('berry'), ['Strawberries']);
  assert.ok(names('eggs').includes('Egg, whole'));
  assert.ok(names('evoo').includes('Olive oil'));            // alias
  assert.deepEqual(names('fage'), ['Greek yogurt (Fage)']);
  // misspelled whole words still work
  assert.ok(names('brocoli').includes('Broccoli (raw)'));
  // best first: name starting with what you typed beats a match later in the name
  assert.equal(names('butter')[0], 'Butter');
  assert.equal(names('pot')[0], 'Potato (raw)');
  // nothing silly
  assert.deepEqual(names('xyz'), []);
  assert.deepEqual(names('  '), []);
});
