// foods-seed.js — starter foods loaded on first run so the app works immediately.
// Values are per 100 g, approximate, from USDA FoodData Central (SR Legacy / Foundation).
// Edit them in the Foods tab to match what you actually buy — label values beat generic ones.
// servingG = grams for "one" of it ("2 eggs", "1 tbsp oil" via "1 serving olive oil").

export const SEED_FOODS = [
  { name: 'Chicken breast (raw)', aliases: ['chicken breast', 'chicken', 'raw chicken breast'], kcal100: 120, protein100: 22.5 },
  { name: 'Chicken breast (cooked)', aliases: ['cooked chicken breast', 'cooked chicken', 'grilled chicken', 'roasted chicken'], kcal100: 165, protein100: 31 },
  { name: 'Chicken thigh (raw, skinless)', aliases: ['chicken thigh', 'thigh', 'chicken thighs'], kcal100: 121, protein100: 19.7 },
  { name: 'Ground beef 90/10 (raw)', aliases: ['ground beef', 'beef', 'lean ground beef'], kcal100: 176, protein100: 20 },
  { name: 'Salmon, Atlantic (raw)', aliases: ['salmon'], kcal100: 208, protein100: 20.4 },
  { name: 'Tofu, firm', aliases: ['tofu', 'firm tofu'], kcal100: 144, protein100: 17.3 },
  { name: 'Egg, whole', aliases: ['egg', 'eggs', 'large egg', 'whole egg'], kcal100: 143, protein100: 12.6, servingG: 50, servingName: 'large egg' },
  { name: 'Egg white', aliases: ['egg whites', 'egg white'], kcal100: 52, protein100: 10.9, servingG: 33, servingName: 'large egg white' },
  { name: 'Greek yogurt, nonfat plain', aliases: ['greek yogurt', 'yogurt'], kcal100: 59, protein100: 10.3, servingG: 170, servingName: 'cup' },
  { name: 'Whole milk', aliases: ['milk'], kcal100: 61, protein100: 3.2, servingG: 244, servingName: 'cup' },
  { name: 'White rice (cooked)', aliases: ['rice', 'cooked rice', 'white rice'], kcal100: 130, protein100: 2.7 },
  { name: 'White rice (dry)', aliases: ['dry rice', 'uncooked rice', 'raw rice'], kcal100: 365, protein100: 7.1 },
  { name: 'Rolled oats (dry)', aliases: ['oats', 'oatmeal', 'rolled oats'], kcal100: 379, protein100: 13.2 },
  { name: 'Potato (raw)', aliases: ['potato', 'potatoes'], kcal100: 77, protein100: 2 },
  { name: 'Sweet potato (raw)', aliases: ['sweet potato', 'sweet potatoes'], kcal100: 86, protein100: 1.6 },
  { name: 'Broccoli (raw)', aliases: ['broccoli'], kcal100: 34, protein100: 2.8 },
  { name: 'Spinach (raw)', aliases: ['spinach'], kcal100: 23, protein100: 2.9 },
  { name: 'Onion (raw)', aliases: ['onion', 'onions'], kcal100: 40, protein100: 1.1 },
  { name: 'Banana', aliases: ['banana', 'bananas'], kcal100: 89, protein100: 1.1, servingG: 118, servingName: 'medium banana' },
  { name: 'Avocado', aliases: ['avocado'], kcal100: 160, protein100: 2, servingG: 136, servingName: 'avocado, flesh' },
  { name: 'Olive oil', aliases: ['olive oil', 'oil', 'evoo'], kcal100: 884, protein100: 0, servingG: 13.5, servingName: 'tbsp' },
  { name: 'Butter', aliases: ['butter'], kcal100: 717, protein100: 0.9, servingG: 14, servingName: 'tbsp' },
  { name: 'Peanut butter', aliases: ['peanut butter', 'pb'], kcal100: 588, protein100: 25, servingG: 32, servingName: '2 tbsp' },
].map(f => ({ ...f, source: 'seed', useCount: 0, servingG: f.servingG ?? null, servingName: f.servingName ?? '' }));
