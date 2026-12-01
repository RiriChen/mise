# Mise: a voice-first macro log for cooking with a scale

You weigh it, say it, and it's logged. Mise tracks **calories and protein** against daily targets. It's built for cooking with fresh ingredients and a kitchen scale, plus packaged foods with labels.

It is a **Progressive Web App (PWA)**: a plain HTML/CSS/JS site you can install on your phone like an app. There's no framework and no build step. Your data lives on your phone, and if you sign in with Google it syncs across your devices through Firebase.

## Run it

```bash
cd mise
python3 -m http.server 8000      # then open http://localhost:8000
node --test                      # run the parser and matcher tests
```

**Put it on your phone (Pixel / Chrome):** voice needs HTTPS, so host it. The free, easy option is GitHub Pages:

1. Push this folder to a GitHub repo.
2. Go to repo **Settings → Pages → Deploy from branch → main / root**.
3. Open `https://<you>.github.io/<repo>/` in Chrome, then use **⋮ → Add to Home screen / Install app**.
4. Open **Settings** in the app: set your targets, and paste a free USDA key ([sign up here](https://fdc.nal.usda.gov/api-key-signup)).

The USDA key is saved on your phone, and in your private Firebase folder if you use sync. Never commit it to the repo.

## Sync across devices (optional)

Sync uses a free Firebase project: Google sign-in plus a Firestore database. Until `js/firebase-config.js` has a config, the app runs without sync.

1. At [console.firebase.google.com](https://console.firebase.google.com), create a project. Google Analytics isn't needed.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
3. **Authentication → Settings → Authorized domains → Add domain:** `<you>.github.io`.
4. **Build → Firestore Database → Create database.** Pick a nearby location and start in **production mode**.
5. **Firestore → Rules:** paste the contents of `firestore.rules` and publish. Only you can then read or write your own data.
6. **Project settings → Your apps → Web (`</>`):** register an app, then copy the `firebaseConfig` object into `js/firebase-config.js`. These values are public by design; the rules are what protect your data.
7. Push, then open **Settings → Sync → Sign in with Google** on each device.

The first time a device signs in, its foods and log are copied into your account. Foods your account already has (matched by name) aren't duplicated. When you're signed out, the app shows that device's own data again.

**Testing sync locally:** with the [Firebase emulators](https://firebase.google.com/docs/emulator-suite) running (`firebase emulators:start --only auth,firestore --project demo-mise`, which needs Java), open `http://localhost:8000/?emulator`. The app then talks to the emulators instead of a real project.

## How it works

```
 typed / spoken phrase
        │
        ▼
 parser.js ── normalize → number words → units → command or items
        │        "two hundred grams of chicken and 2 eggs"
        │        → [{food:'chicken', grams:200}, {food:'eggs', servings:2}]
        ▼
 match.js ─── find the food in YOUR database (names + aliases, fuzzy)
        │
   found? ──yes──► db.js  save entry (grams × per-100g values) → speak confirmation
        │
        no
        ▼
 "pending" card → Add from label (you type it once)
               → or Look up USDA (one API call), then saved locally forever
```

| File | What it teaches |
|---|---|
| `js/parser.js` | Parsing natural language without an LLM: regex, tokenizing, a small number-word state machine. **Pure functions, unit-tested.** |
| `js/nutrients.js` | The list of optional nutrients (fat, carbs, fiber…). Add a row to track another one. **Pure functions, unit-tested.** |
| `js/batch.js` | Meal-prep batches: totals, and turning a batch into a food per 100 g (cooked weight, or raw when not weighed). **Pure functions, unit-tested.** |
| `js/calendar.js` | Month grid and monthly stats for the Calendar tab. **Pure functions, unit-tested.** |
| `js/match.js` | Fuzzy matching: normalizing, token overlap, Levenshtein distance, ranking. |
| `js/db.js` | IndexedDB, the browser's on-device database, wrapped in promises. |
| `js/cloud.js` | Sync: Google sign-in, and a Firestore-backed store with the same functions as `db.js`. |
| `js/store.js` | Points the app at `db.js` (signed out) or `cloud.js` (signed in). |
| `js/migrate.js` | Plans copying a device's data into the account on first sign-in. **Pure functions, unit-tested.** |
| `js/usda.js` | Calling a REST API, then pulling nutrients out by ID (1008 = kcal, 1003 = protein). |
| `js/voice.js` | Web Speech API for recognition and text-to-speech, plus auto-restart and a pause-while-speaking guard. |
| `js/app.js` | The glue: state, rendering, events, undo/amend, wake lock. |
| `sw.js` + `manifest.webmanifest` | What makes it installable and lets it work offline. |
| `version.js` + `CHANGELOG.md` | The app version, shown in **Settings → About**, and what changed in each one. Bump it with every push so phones download the new code; numbering rules are at the top of the changelog. |

**Key design choice: avoid AI calls.** Your phrasing is predictable, so a rule-based parser handles it for free, instantly, and offline. Your own food database answers almost every lookup, and USDA is only called the first time you use a new food. An LLM would only be useful later, as a fallback for odd phrasing.

## Talking to it

- `200 grams chicken breast` · `chicken 182 g` · `4 oz salmon` · `1.5 kg potatoes` · `500 mg creatine`
- `half a pound of beef` · `3/4 lb beef` · `1 lb 4 oz ground beef` · `a pound and a half of chicken` · `2 kg 300 g potatoes`
- `2 eggs and 30 grams of oats` uses each food's saved serving size for counts
- `change that to 180` fixes the last item (after `2 eggs`, `change that to 3` means 3 eggs) · `change that to half a pound` · `undo` · `what's my total` · `done cooking`
- **Meal prep:** `start a batch called chili` (or the **Start a meal-prep batch** button), then log the ingredients as usual. They go into the batch, not today's totals. Finish with `done, makes 3 servings`, adding `1450 g` if you weighed the cooked dish without the pot. The batch becomes a food you can eat any day: `1 serving chili`, or `480 g chili` if you weighed it. Forgot to start the batch first? Use **Add from today's log**. A newer batch with the same name takes over the plain name; older ones keep their dated names, like *Chili (Nov 30)*. Batches live in the **Meals** tab, not Foods. It shows what's left of each, like "2 of 3 servings left", and moves a batch to **Finished** once it's all eaten, or when you mark it finished yourself. Cooked without logging the ingredients? **Meals → Add a meal by hand** takes a name, servings, and calories and protein (per serving or for the whole batch), plus an optional cooked weight and nutrients.
- **Calendar:** the Calendar tab, or tap the date at the top of Today, shows each day of the month with its calories, a small bar against your target (red when over), and ✓ when you hit protein. Tap a day to open its log.
- **Cooking mode** keeps listening and keeps the screen on. It only logs phrases that contain a number, so normal talk is ignored. While it speaks a confirmation, the mic is paused so it doesn't hear itself.

Calories and protein are required for every food. Fat, saturated and trans fat, cholesterol, sodium, carbs, fiber, sugars and added sugars are optional (**More nutrition** in the food dialog). They're saved per food and on each log entry for later; the app only shows calories and protein for now. USDA lookups fill them in automatically.

The starter foods are approximate USDA values per 100 g. Edit them in **Foods** to match what you buy. For packaged foods, add them from the label: enter the serving size in grams and the calories and protein per serving, and the app converts to per-100 g.

## Roadmap (next stages)

1. **Saved recipes:** reuse a batch's ingredient list next time instead of logging each ingredient (batches are one-off for now).
2. **Barcode scan:** use Open Food Facts (free, no key) with the camera via `BarcodeDetector`, which works on Android Chrome.
3. **Bluetooth scale:** an HX711 amplifier, a load cell and an ESP32 advertising the standard Weight Scale service (0x181D / 0x2A9D), read in the app with Web Bluetooth. Then "olive oil" logs the weight change automatically.
4. **History:** trends over time and a protein-hit streak, beyond the monthly calendar.
5. **Backup:** sync covers devices. Export JSON is still there for a file copy.

## Known limits

- Units are mass and servings only. `cup` and `tbsp` need a per-food conversion: give the food a serving size, like "olive oil, 1 serving = 13.5 g".
- `ml` is treated as grams, which is right for water and milk and close for most liquids.
- On Android, Chrome's speech recognition sends audio to Google. For fully offline recognition, look at Whisper later.
