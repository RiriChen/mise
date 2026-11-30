// foods-seed.js — starter foods loaded on first run so the app works immediately.
// Values are per 100 g, approximate, from USDA FoodData Central (SR Legacy / Foundation).
// Edit them in the Foods tab to match what you actually buy — label values beat generic ones.
// nutrients100 = optional nutrients (fat, carbs, fiber, ...), see nutrients.js.
// servingG = grams for "one" of it ("2 eggs", "1 tbsp oil" via "1 serving olive oil").

// Optional nutrients per 100 g, from USDA FoodData Central SR Legacy (fdcId = the exact item).
// Existing installs get these filled in on startup (fillSeedNutrients in app.js), without
// overwriting anything you entered yourself.
export const SEED_NUTRIENTS = {
  'Chicken breast (raw)': { fdcId: 171077, fat: 2.62, satFat: 0.56, transFat: 0.01, cholesterol: 73, sodium: 45, carbs: 0, fiber: 0, sugars: 0 },
  'Chicken breast (cooked)': { fdcId: 171477, fat: 3.57, satFat: 1.01, cholesterol: 85, sodium: 74, carbs: 0, fiber: 0, sugars: 0 },
  'Chicken thigh (raw, skinless)': { fdcId: 173627, fat: 4.12, satFat: 1.1, transFat: 0.02, cholesterol: 94, sodium: 95, carbs: 0, fiber: 0, sugars: 0 },
  'Ground beef 90/10 (raw)': { fdcId: 174030, fat: 10, satFat: 3.93, transFat: 0.54, cholesterol: 65, sodium: 66, carbs: 0, fiber: 0, sugars: 0 },
  'Salmon, Atlantic (raw)': { fdcId: 175167, fat: 13.4, satFat: 3.05, cholesterol: 55, sodium: 59, carbs: 0, fiber: 0, sugars: 0 },
  'Tofu, firm': { fdcId: 172475, fat: 8.72, satFat: 1.26, transFat: 0, cholesterol: 0, sodium: 14, carbs: 2.78, fiber: 2.3 },
  'Egg, whole': { fdcId: 171287, fat: 9.51, satFat: 3.13, transFat: 0.04, cholesterol: 372, sodium: 142, carbs: 0.72, fiber: 0, sugars: 0.37 },
  'Egg white': { fdcId: 172183, fat: 0.17, satFat: 0, cholesterol: 0, sodium: 166, carbs: 0.73, fiber: 0, sugars: 0.71 },
  'Greek yogurt, nonfat plain': { fdcId: 170894, fat: 0.39, satFat: 0.12, transFat: 0.01, cholesterol: 5, sodium: 36, carbs: 3.6, fiber: 0, sugars: 3.24 },
  'Whole milk': { fdcId: 171265, fat: 3.25, satFat: 1.86, cholesterol: 10, sodium: 43, carbs: 4.8, fiber: 0, sugars: 5.05 },
  'White rice (cooked)': { fdcId: 168878, fat: 0.28, satFat: 0.08, cholesterol: 0, sodium: 1, carbs: 28.2, fiber: 0.4, sugars: 0.05 },
  'White rice (dry)': { fdcId: 168877, fat: 0.66, satFat: 0.18, cholesterol: 0, sodium: 5, carbs: 80, fiber: 1.3, sugars: 0.12 },
  'Rolled oats (dry)': { fdcId: 173904, fat: 6.52, satFat: 1.11, cholesterol: 0, sodium: 6, carbs: 67.7, fiber: 10.1, sugars: 0.99 },
  'Potato (raw)': { fdcId: 170026, fat: 0.09, satFat: 0.03, transFat: 0, cholesterol: 0, sodium: 6, carbs: 17.5, fiber: 2.1, sugars: 0.82 },
  'Sweet potato (raw)': { fdcId: 168482, fat: 0.05, satFat: 0.02, transFat: 0, cholesterol: 0, sodium: 55, carbs: 20.1, fiber: 3, sugars: 4.18 },
  'Broccoli (raw)': { fdcId: 170379, fat: 0.37, satFat: 0.11, transFat: 0, cholesterol: 0, sodium: 33, carbs: 6.64, fiber: 2.6, sugars: 1.7 },
  'Spinach (raw)': { fdcId: 168462, fat: 0.39, satFat: 0.06, transFat: 0, cholesterol: 0, sodium: 79, carbs: 3.63, fiber: 2.2, sugars: 0.42 },
  'Onion (raw)': { fdcId: 170000, fat: 0.1, satFat: 0.04, transFat: 0, cholesterol: 0, sodium: 4, carbs: 9.34, fiber: 1.7, sugars: 4.24 },
  'Banana': { fdcId: 173944, fat: 0.33, satFat: 0.11, transFat: 0, cholesterol: 0, sodium: 1, carbs: 22.8, fiber: 2.6, sugars: 12.2 },
  'Avocado': { fdcId: 171705, fat: 14.7, satFat: 2.13, transFat: 0, cholesterol: 0, sodium: 7, carbs: 8.53, fiber: 6.7, sugars: 0.66 },
  'Olive oil': { fdcId: 171413, fat: 100, satFat: 13.8, cholesterol: 0, sodium: 2, carbs: 0, fiber: 0, sugars: 0 },
  'Butter': { fdcId: 173410, fat: 81.1, satFat: 51.4, transFat: 3.28, cholesterol: 215, sodium: 643, carbs: 0.06, fiber: 0, sugars: 0.06 },
  'Peanut butter': { fdcId: 174294, fat: 49.5, satFat: 9.52, transFat: 0, cholesterol: 0, sodium: 476, carbs: 24, fiber: 5.7, sugars: 6.5 },
};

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
].map(f => {
  const { fdcId, ...nutrients100 } = SEED_NUTRIENTS[f.name] ?? {};
  return { ...f, source: 'seed', useCount: 0, servingG: f.servingG ?? null, servingName: f.servingName ?? '',
    ...(fdcId && { fdcId, nutrients100 }) };
});
