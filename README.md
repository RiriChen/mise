# Mise: a voice-first macro log for cooking with a scale

You weigh it, say it, and it's logged. Mise tracks **calories and protein** against daily targets. It's built for cooking with fresh ingredients and a kitchen scale, plus packaged foods with labels.

It is a **Progressive Web App (PWA)**: a plain HTML/CSS/JS site you can install on your phone like an app. There's no framework and no build step. Your data lives on your phone.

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

The USDA key is saved on your phone only. Never commit it to the repo.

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
| `js/match.js` | Fuzzy matching: normalizing, token overlap, Levenshtein distance, ranking. |
| `js/db.js` | IndexedDB, the browser's on-device database, wrapped in promises. |
| `js/usda.js` | Calling a REST API, then pulling nutrients out by ID (1008 = kcal, 1003 = protein). |
| `js/voice.js` | Web Speech API for recognition and text-to-speech, plus auto-restart and a pause-while-speaking guard. |
| `js/app.js` | The glue: state, rendering, events, undo/amend, wake lock. |
| `sw.js` + `manifest.webmanifest` | What makes it installable and lets it work offline. |
| `version.js` | The app version, shown in **Settings → About**. Bump it with every push so phones download the new code. |

**Key design choice: avoid AI calls.** Your phrasing is predictable, so a rule-based parser handles it for free, instantly, and offline. Your own food database answers almost every lookup, and USDA is only called the first time you use a new food. An LLM would only be useful later, as a fallback for odd phrasing.

## Talking to it

- `200 grams chicken breast` · `chicken 182 g` · `4 oz salmon` · `1.5 kg potatoes` · `500 mg creatine`
- `half a pound of beef` · `3/4 lb beef` · `1 lb 4 oz ground beef` · `a pound and a half of chicken` · `2 kg 300 g potatoes`
- `2 eggs and 30 grams of oats` uses each food's saved serving size for counts
- `change that to 180` fixes the last item (after `2 eggs`, `change that to 3` means 3 eggs) · `change that to half a pound` · `undo` · `what's my total` · `done cooking`
- **Cooking mode** keeps listening and keeps the screen on. It only logs phrases that contain a number, so normal talk is ignored. While it speaks a confirmation, the mic is paused so it doesn't hear itself.

The starter foods are approximate USDA values per 100 g. Edit them in **Foods** to match what you buy. For packaged foods, add them from the label: enter the serving size in grams and the calories and protein per serving, and the app converts to per-100 g.

## Roadmap (next stages)

1. **Recipes / batch cooking:** log the ingredients into a "pot," weigh the finished dish, then log portions by weight.
2. **Barcode scan:** use Open Food Facts (free, no key) with the camera via `BarcodeDetector`, which works on Android Chrome.
3. **Bluetooth scale:** an HX711 amplifier, a load cell and an ESP32 advertising the standard Weight Scale service (0x181D / 0x2A9D), read in the app with Web Bluetooth. Then "olive oil" logs the weight change automatically.
4. **History:** weekly averages and a protein-hit streak chart.
5. **Sync / backup:** at the moment, use Export JSON. Later this could be a small backend or a file in Google Drive.

## Known limits

- Units are mass and servings only. `cup` and `tbsp` need a per-food conversion: give the food a serving size, like "olive oil, 1 serving = 13.5 g".
- `ml` is treated as grams, which is right for water and milk and close for most liquids.
- On Android, Chrome's speech recognition sends audio to Google. For fully offline recognition, look at Whisper later.
