# "Which one?": asking once when similar foods tie

Date: 2026-12-03 · Size: small change

## Why
The user saves many near-identical foods (same item, different brands or versions). Today, when a
phrase matches several of them almost equally, `rankFoods` silently takes the one with the higher
`useCount`, so "Greek yogurt" always logs the usual brand even when they ate another.
They want the app to ask, but **not often**: asking too much is a failure even if it works.

## Goals / non-goals
- Goal: a tie between similar foods is settled by the user, once per phrase, then remembered.
- Goal: a wrong remembered pick is fixed in one tap, and that tap updates the memory.
- Non-goal: brand fields, grouping the Foods list, merging foods (approaches B and C, not picked).
- Anti-goal: asking on every log, or blocking other items in the same phrase.

## Approaches
- **A. Ask once when unsure, then remember (picked).** Ask on a tie, remember the answer per phrase, offer a switch chip on the entry.
- B. Brands as variants of one food, with a switch-brand button. More work: new synced field, list grouping.
- C. Merge tool. Only helps exact duplicates; throws away real nutrition differences.

The user picked A, with the condition that it shouldn't ask too often. The answer to that is to ask at most once per phrase.

## Design
- **When it asks:** `rankFoods` returns two or more foods within the existing near-tie margin
  (0.02) of the top score, **and** there's no remembered choice for this phrase that is still one of those
  foods. Saying the brand breaks the tie on its own, so it never asks then.
- **Memory:** `settings.foodChoices = { [normName(phrase)]: foodId }`, stored in the settings
  doc, so it syncs when signed in and is included in the JSON backup. If the remembered food is deleted, or a new
  similar food joins the tie, it asks once more.
- **The question:** a card like the pending "New food" card shows "Which Greek yogurt? (200 g)" with up to
  3 buttons (best first) and Skip. It is spoken too. Nothing is logged for that item until it's answered.
  Other items in the same phrase log as usual. A spoken answer is matched against
  the candidates' names only; anything else is handled as a normal phrase and leaves the card up.
- **After answering:** it logs the chosen food with the original amount, saves the choice, and the
  confirmation names the food.
- **Switch chip:** an entry logged through a remembered choice (or a tie) shows "Not <short name>?".
  Tapping it lists the other tied foods. Picking one recomputes the entry from that food (same grams;
  servings re-converted), moves `adjustEaten` and `useCount`, and updates `foodChoices`.
- **Cooking mode and batches:** the same behaviour. The mic is already listening for the answer.

## Pure logic (tested in tests/parser.test.js)
`match.js`: a function that returns either `{food}` (clear winner or remembered choice) or
`{ask: [foods]}` given phrase, foods and `foodChoices`.

## Left to the builder
The chip's exact styling, the wording of the spoken question, and the label for each candidate: the part of the
name that differs, so "Fage" rather than the full name.
