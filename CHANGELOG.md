# Changelog

What changed in each version of Mise, newest first. The version shows in **Settings → About**.

**How versions are numbered** (major.minor.patch):

- **Patch** (1.10.0 → 1.10.1): fixes or adjusts something that already exists, such as a bug, wording, styling, or removing something. Nothing new to learn.
- **Minor** (1.10.0 → 1.11.0): something new you can do, see or record (a feature, screen, voice command, setting or data field), or a redesign that moves things around.
- **Major** (1.x → 2.0.0): only for a change that breaks older data or backups, or a rebuild from scratch.

Each release is one push, tagged `vX.Y.Z` in git. Some early versions used the wrong number for their kind of change. They're marked below but keep their numbers, because phones name their offline copy after the version.

## 1.12.1 (Dec 5, 2026)
- Search in the Foods tab finds foods from part of a word: "chick" finds chicken, "yog" finds yogurt, "gr yog fa" finds Greek yogurt (Fage). It searches names and "also called" names, and still works with typos.

## 1.12.0 (Dec 3, 2026)
- When something you say matches several versions of the same food (brands like Fage and Chobani, or cooked and dry rice), Mise asks **"Which one?"** once. Tap or say your pick. After that it uses your pick, says which one it logged, and only asks again if you add or delete a version.
- Picked the wrong one? Tap **"Not Fage?"** under the entry to switch it. The calories are fixed and that becomes your new pick.

## 1.11.0 (Dec 3, 2026)
- The Foods tab is sorted A–Z with letter headings. Switch to **Most used** at the top; the choice is remembered on each device.
- Fixed: a longer name that contains a known food no longer gets logged as that food. "Mango coconut sticky rice drink" was logged as white rice, and "brown rice", "banana bread" and "chicken thigh" had the same problem. Now you get the "New food" card to add it once. Describing words still work ("grilled chicken breast", "large eggs").

## 1.10.1 (Nov 30, 2026)
- Spoken confirmations say just the item and amount ("150 grams white rice"). Calories and protein show on screen instead, with units ("4.1 g protein", not "4 protein"). "What's my total" still reads out the numbers.

## 1.10.0 (Nov 30, 2026)
- Set targets for one specific day, such as a training day, a rest day or a past day you want to fix: the ✎ on Today's display, or **Settings → Set targets for a specific day** for any date, including future ones.
- Choose **Just this day** (other days are untouched) or **From this day on**.

## 1.9.0 (Nov 30, 2026)
- Calorie and protein targets are recorded per day. A change in Settings starts today and carries forward; earlier days keep the targets they had.
- Today's readout, "what's my total" and the calendar judge each day against its own targets.

## 1.8.0 (Nov 30, 2026)
- Redesign: calories and protein side by side in a shorter display, lists in rounded panels, dialogs open as bottom sheets on phones, a two-way Per serving / Per 100 g switch, and the calendar legend as chips.

## 1.7.1 (Nov 30, 2026)
- The Calendar tab no longer shows the month summary (days logged, averages, protein hits).

## 1.7.0 (Nov 30, 2026)
- Redesign: each tab has its own header, the tab bar has icons, and Settings is grouped like a phone's settings. Settings save as you change them, and the voice commands moved to a **What you can say** sheet.

## 1.6.1 (Nov 30, 2026)
- New **Appearance** setting: System, Light or Dark. *(A new setting: by the standard above this would have been 1.7.0.)*

## 1.6.0 (Nov 30, 2026)
- New **Calendar** tab: each day's calories, a bar against your target (red when over) and a ✓ when you hit protein. Tap a day to open it.

## 1.5.0 (Nov 30, 2026)
- **Add a meal by hand** in Meals, for when you cooked without logging the ingredients: name, servings, and calories and protein per serving or for the whole batch.

## 1.4.0 (Nov 30, 2026)
- New **Meals** tab for meal-prep batches, with what's left of each ("2 of 3 servings left"). A batch moves to Finished when it's all eaten.

## 1.3.0 (Nov 30, 2026)
- **Meal-prep batches:** "start a batch called chili", log the ingredients, then "done, makes 3 servings". Log portions on any day.

## 1.2.0 (Nov 30, 2026)
- Foods can store fat, carbs, fiber, sugars, sodium and more (optional), and log entries record them. The app still shows calories and protein.

## 1.1.1 (Nov 30, 2026)
- The USDA key shows as dots in Settings, with a Show button.

## 1.1.0 (Nov 30, 2026)
- **Sync:** sign in with Google to keep foods, log and settings the same on all your devices. Works offline.

## 1.0.3 (Nov 30, 2026)
- Fixed: updates could get stuck on the old version.

## 1.0.2 (Nov 30, 2026)
- The version shows in **Settings → About**, and a **Reload** bar appears when an update is ready. *(New: by the standard above this would have been a minor release.)*

## 1.0.1 (Nov 30, 2026)
- Weights said in two parts ("1 lb 4 oz", "a pound and a half"), fractions ("3/4 lb", "half a pound") and milligrams. "Change it to 1 lb" now means 454 g. *(New abilities: by the standard above this would have been a minor release.)*

## 1.0.0 (Nov 30, 2026)
- First version: voice and typed logging, your own food list, USDA lookup, and calorie and protein targets.
