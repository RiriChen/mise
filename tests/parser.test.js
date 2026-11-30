// Run with:  node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, wordsToNumbers, normalize } from '../js/parser.js';
import { matchFood } from '../js/match.js';
import { SEED_FOODS } from '../js/foods-seed.js';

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
  assert.deepEqual(one('change that to 180'), { type: 'amend', qty: 180, unit: null });
  assert.deepEqual(one('make it 2 hundred grams'.replace('2 hundred', 'two hundred')), { type: 'amend', qty: 200, unit: 'g' });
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
