# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Mise is a voice-first calorie and protein logger for cooking with a kitchen scale. It's a PWA written in plain HTML/CSS/ES modules. There's no framework, no bundler, no build step and no dependencies. All user data lives on the device in IndexedDB.

## Commands

```bash
python3 -m http.server 8000                      # serve at http://localhost:8000 (npm start does the same)
node --test                                      # run all tests (npm test)
node --test --test-name-pattern="quantity last"  # run one test by name
```

Voice recognition needs a secure origin: `https://` or `http://localhost`. The service worker is skipped on `file:`. The app is deployed as static files (GitHub Pages, from the repo root).

## Architecture

Each phrase, typed or spoken, goes through this path:

`voice.js` (or the text box) → `app.js handleText()` → `parser.js parse()` → intents → `match.js matchFood()` against the user's local food DB → `db.js putEntry()` → spoken confirmation

- **`parser.js`, `match.js`, `migrate.js`, `nutrients.js`, `batch.js` and `calendar.js` are pure.** They have no DOM, no IndexedDB and no network access, so they run under `node --test` (`tests/parser.test.js`). Keep them that way. Parsing-sensitive logic belongs in these files, with a test for it.
- **The parser is rule-based, not an LLM, on purpose.** It's free, instant and works offline. The pipeline is: normalize (also turns `3/4`, `1 1/2`, `½` into decimals) → number words and fraction words to digits (`wordsToNumbers`) → `combineMass` (joins "1 lb 4 oz" and "a pound and a half" into one amount, which must run before the split on "and") → command regexes (undo / stop / amend / total) → split on `, and plus with then` → `parseItem`. An item is either `{food, grams}` (mass units, where `ml` counts as grams) or `{food, servings}`. Servings are converted using the food's `servingG` in `app.js logItems`.
- **Strict mode** (`parse(text, {strict:true})`) is used in cooking mode, which listens continuously. It drops segments without a number, so background talk doesn't get logged.
- **How matching works:** the phrase is scored against the food's name and aliases with `similarity()`. Results below `MATCH_THRESHOLD` (0.7) are dropped. Near-ties go to the food with the higher `useCount`. When nothing matches, the item becomes a "pending" card. From there the user can add the food from its label, or do one USDA lookup (`usda.js`), and the food is then saved locally for good.
- **Data model** (`db.js`, IndexedDB `mise` v1): the stores are `foods` (values per 100 g), `entries` (indexed by `day` 'YYYY-MM-DD') and `kv` (`settings`, `seeded`). Each entry stores **snapshot** `kcal`/`protein` computed when it was logged. Editing a food later doesn't change past entries. `amendLast` recomputes the entry from the current food. Any schema change needs a `VERSION` bump plus handling in `onupgradeneeded`. Also keep `exportAll`/`importAll` (JSON backup) in sync with it.
- **Seed foods** (`foods-seed.js`) are loaded only once, on first run, which is gated by the `kv.seeded` flag. Editing the seed list doesn't affect existing installs.
- **Storage goes through `store.js`**, never `db.js` directly. Signed out, it forwards to `db.js` (this device's IndexedDB, numeric autoincrement ids). Signed in, it forwards to the cloud store from `cloud.js`: Firestore `users/{uid}/foods|entries` and `users/{uid}/meta/settings`, with ids as UUID strings. Compare ids as `String(id)`, because both kinds exist.
- **The cloud store never awaits server writes.** It updates in-memory maps right away and calls `setDoc` without awaiting, because offline the promise doesn't resolve until reconnect. Reads come from `onSnapshot` listeners: all foods, the settings doc, and entries for the day being viewed. Remote changes call `onChange`, which re-renders.
- **First sign-in per account per device** runs `migrateLocalData` (flag `migrated:{uid}` in local kv). It uploads local data with new UUIDs and skips foods the account already has by `normName`. Signing out shows the device's own data again; it isn't kept in sync.
- **Firebase setup:** `js/firebase-config.js` (`null` means no sync) and `firestore.rules`. The SDK is loaded from gstatic by dynamic `import()`, only when configured. Its version appears in both `cloud.js` and `sw.js`, and a test checks they match. `?emulator` in the URL switches to the local emulators (`firebase.json`, project `demo-mise`) and exposes `__miseEmulatorSignIn(email)` for tests.
- **Optional nutrients:** `nutrients.js` `NUTRIENTS` is the single list (key, label, unit, USDA nutrient ids). It drives the food dialog inputs (`n_<key>`), `usda.js parseUSDAFood`, and `food.nutrients100` (per 100 g; a missing key means unknown, not 0). `makeEntry` snapshots `entry.nutrients` scaled to grams. The UI only shows kcal and protein. Starter foods carry SR Legacy values in `SEED_NUTRIENTS`; `fillSeedNutrients()` in `app.js` adds them to existing seed foods missing `nutrients100`, at startup, on store switch and after remote changes.
- **Meal-prep batches:** `state.batch` (`{name, day, items}`) is kept in local kv `batch`, so it stays on one device and isn't synced. While it's set, `logItems` puts entries into `batch.items` instead of `db.putEntry`. Their undo ids are `'batch:<id>'`, and undo and amend (`lastLoggedId`) handle both kinds. `completeBatch` saves `finishBatch()`'s food (`source: 'batch'`, `food.batch` holds day, servings, cookedG, rawG and ingredients). The new batch takes the plain alias from older batches of the same name, and same-day duplicates get "#2". A batch that wasn't weighed (`cookedG` null) is per 100 g raw, so `logItems` refuses gram amounts for it and only servings work. Parser intents: `batchStart`, `batchDone` (checked after `stop`, so "done cooking" still stops) and `batchCancel`.
- **Meals entered by hand:** `manualMeal()` in batch.js creates them (`batch.manual`, no ingredients). Without a cooked weight, the values are stored against a nominal 100 g per serving (`rawG`). Unweighed meals (`!batch.cookedG`, by hand or batch) only accept servings: logItems and amendLast refuse grams, and entries get `servingsOnly` so the log shows "1 serving" rather than the meaningless grams. New meals go through `saveMealFood()`, which handles the "#2" names and moving the alias from older meals.
- **Meals tab and leftovers:** batch foods (`food.batch` set) are listed in Meals, never in Foods. `food.batch.eatenG` is a running count, not computed from entries. Anything that adds, removes or resizes an entry must call `adjustEaten(foodId, ±grams)`: logItems, the delete button, undo, amend and move-to-batch. `batchLeft()` treats a batch as finished when 95% is eaten, or when `finishedAt` is set by hand. Finished batches don't match logging, because logItems checks the best match over all foods first, so a phrase can't fall through to a similar ingredient.
- **Daily targets change over time:** `targets.js targetsFor(day, settings)` gives the goals for any day. Always use it rather than `settings.kcal`/`.protein`, which only mirror the latest ongoing goals. There are two kinds of change, kept apart. `settings.targetHistory` (`[{from, kcal, protein}]`) holds "from this day on" changes, which carry forward; Settings' own fields write it from today via `setTargetsFrom`. `settings.targetDays` (`{day: {kcal, protein}}`) holds "just this day" one-offs, written by `setTargetsForDay`. A one-off wins on its day, and a later "from" change carries past one-offs without removing them. The ✎ on the readout (the viewed day) and Settings → "Set targets for a specific day" (any date) both open `#goalDlg`. Old settings without a history act as one goal for all days.
- **Calendar tab:** `renderCalendar()` loads a month with `db.entriesBetween(from, to)`. That's an IndexedDB key range locally and a Firestore `day >=`/`<=` range query in the cloud, which costs one read per entry each time it opens. Each day is judged against its own targets. `showView()` switches tabs. `render()` re-renders the calendar when it's the visible view, so remote changes show up.
- **Theme:** Settings → Appearance (System, Light or Dark) is stored per device in `localStorage['mise-theme']`, not synced. It sets `documentElement.style.colorScheme`, which every `light-dark()` color follows, plus the `theme-color` meta. An inline script in `index.html` applies it before the first paint, and `applyTheme()` in `app.js` does the same on change, so keep the two in step.
- **Layout:** `showView()` shows the day arrows (`#dayNav`) only on Today. Other tabs get `#viewTitle`. Settings is one `#settingsForm` of grouped rows (`.group-h` headings outside `.group` panels). Fields in `SETTING_FIELDS` save on `change`, with no Save button. The theme radios and the file import live in the same form but are handled separately. Voice commands are in the `#helpDlg` sheet. Switches are `input[type=checkbox][role=switch]`.
- **Echo guard in `voice.js`:** `speak()` pauses recognition while text-to-speech is playing, so the app doesn't log its own confirmation. Cooking mode restarts recognition when Chrome ends the session on silence.
- An entry logged as a count ("2 eggs") stores `servings`. A bare amend ("change that to 3") reuses it, unless the number is 20 or more, which is read as grams.
- **Undo** is an in-memory stack in `app.js state.undo`, with one array of entry ids per logged phrase. It doesn't survive a reload.

## Releases

Every push to `main` is a release, and Pages deploys it within about a minute. Follow this standard (adopted at 1.10.0):

- **Version numbers:**
  - **patch** (1.10.0 → 1.10.1): a fix or adjustment to something that exists, such as a bug, wording, styling, or removing something
  - **minor** (→ 1.11.0): something new to do, see or record (feature, screen, voice command, setting, data field), or a redesign that moves things
  - **major** (→ 2.0.0): only when old data or backups break, or for a rebuild
- **Each release, in one commit:**
  1. Bump `version.js` (version and the ship date) and `package.json` together. A test checks they match.
  2. Add a plain-language entry at the top of `CHANGELOG.md`, which Settings → What's changed opens.
  3. End the commit subject with `(x.y.z)`.
  4. Tag the commit `vX.Y.Z`, then push the commit and the tag.
- Never renumber a shipped version. Phones name their offline cache after it.

## Gotchas

- **`sw.js` serves app files cache-first.** After changing any shipped file, bump `version` (and `date`) in `version.js` (see Releases), or installed phones keep the old code. That file is the single version source: `sw.js` names its cache after it, and Settings → About displays it. `package.json` must carry the same version, and a test checks this. Add new files to the `SHELL` list in `sw.js` too. The install step must fetch with `cache: 'reload'`: GitHub Pages sends `max-age=600`, so a plain `addAll` can cache the previous version's files under the new version's name.
- The USDA API key is entered in Settings and stored in IndexedDB. Never hardcode it or commit it.
- `skills/` is a separate cloned git repo (Anthropic's skills collection). It isn't part of the app. Ignore it unless asked.
- `*:Zone.Identifier` files are Windows download metadata. They aren't source files.
