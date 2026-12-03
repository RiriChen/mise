// app.js — wires the UI to the parser, matcher, database and voice.
//
// Flow for every phrase (typed or spoken):
//   parse(text) → intents
//     item   → matchFood() in YOUR database → entry saved → spoken confirmation
//              not found → "pending" card: add from label, or one USDA lookup (then saved forever)
//     undo / amend / total / stop → handled here

import * as db from './store.js';
import { startFirebase, signIn, signOut, migrateLocalData, createCloudStore } from './cloud.js';
import { firebaseConfig } from './firebase-config.js';
import { parse } from './parser.js';
import { rankFoods, pickFood, choiceLabels, rememberChoice, answerChoice } from './match.js';
import { searchUSDA } from './usda.js';
import { Voice, speak, voiceSupported } from './voice.js';
import { SEED_FOODS, SEED_NUTRIENTS } from './foods-seed.js';
import { NUTRIENTS, cleanNutrients, scaleNutrients } from './nutrients.js';
import { newBatch, batchTotals, finishBatch, manualMeal, batchLeft, isFinishedBatch } from './batch.js';
import { monthGrid, monthRange, summarizeDays } from './calendar.js';
import { targetsFor, setTargetsFrom, setTargetsForDay, nextDay } from './targets.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = x => Math.round(x);
const r1 = x => Math.round(x * 10) / 10;

const DEFAULT_SETTINGS = { kcal: 2500, protein: 150, usdaKey: '', speak: true, wakeLock: true };

const state = {
  day: dayStr(),
  foods: [],
  entries: [],
  settings: { ...DEFAULT_SETTINGS },
  undo: [],          // stack of arrays of entry ids (one array per logged phrase)
  pending: [],       // parsed items whose food isn't in the database yet
  ask: [],           // items where similar foods tied: [{ item, candidates }], waiting for "which one?"
  batch: null,       // meal-prep batch being cooked: { name, day, items } (batch.js); kept on this device
  user: null,        // { uid, email } when signed in to sync
  sync: { configured: false, pending: false, offline: false, error: '' },
  cooking: false,
  wakeLock: null,
};

function dayStr(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function shiftDay(day, delta) {
  const [y, m, d] = day.split('-').map(Number);
  return dayStr(new Date(y, m - 1, d + delta));
}

// ---------- startup ----------
let ready = false;   // true once the first render is done

async function init() {
  if (!(await db.getKV('seeded'))) {
    for (const f of SEED_FOODS) await db.putFood({ ...f });
    await db.setKV('seeded', true);
  }
  navigator.storage?.persist?.().catch(() => {});
  await setupSync();
  await fillSeedNutrients();
  await loadSettings();
  state.batch = (await db.getKV('batch')) || null;
  await refresh();
  bindUI();
  showVersion();
  renderSync();
  ready = true;
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // A new service worker takes over as soon as it installs (skipWaiting), but this page
    // is still running the old code until it reloads, so offer the reload.
    const hadController = !!navigator.serviceWorker.controller;   // false on the very first visit
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) $('#updateBar').hidden = false;
    });
    // updateViaCache 'none': check sw.js AND version.js against the server, not the 10-minute HTTP cache
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}

// Starter foods saved before nutrients existed get them now. Only fills what's missing,
// so values you entered yourself are kept. Cheap enough to check on every startup.
async function fillSeedNutrients() {
  for (const food of await db.allFoods()) {
    const seed = food.source === 'seed' && !food.nutrients100 && SEED_NUTRIENTS[food.name];
    if (!seed) continue;
    const { fdcId, ...n } = seed;
    await db.putFood({ ...food, fdcId: food.fdcId ?? fdcId, nutrients100: cleanNutrients(n) });
  }
}

async function loadSettings() {
  state.settings = { ...DEFAULT_SETTINGS, ...((await db.getKV('settings')) || {}) };
}

// ---------- sync (cloud.js) ----------
// Signed out: data lives in this device's IndexedDB (db.js).
// Signed in: data lives in the Google account's Firestore folder, cached on every device.
const EMULATOR = new URLSearchParams(location.search).has('emulator');   // local testing only
const EMULATOR_CONFIG = { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-mise', appId: 'demo' };
let cloudStore = null;
let switching = Promise.resolve();

async function setupSync() {
  const config = EMULATOR ? EMULATOR_CONFIG : firebaseConfig;
  if (!config) return;
  state.sync.configured = true;
  let gotFirstUser;
  const firstUser = new Promise(r => { gotFirstUser = r; });
  try {
    await startFirebase(config, {
      emulator: EMULATOR,
      // sign-in changes are queued so two can't interleave
      onUser: user => { switching = switching.then(() => switchUser(user)).then(gotFirstUser, gotFirstUser); },
    });
  } catch (err) {
    console.error(err);
    state.sync.error = 'Couldn’t load sync, so this device’s data is shown. Check your connection and reopen the app.';
    return;
  }
  // a signed-in user is restored from the device; don't hang forever if that stalls
  await Promise.race([firstUser, new Promise(r => setTimeout(r, 6000))]);
}

async function switchUser(user) {
  if ((user?.uid ?? null) === (state.user?.uid ?? null)) return;
  cloudStore?.close();
  cloudStore = null;
  state.user = user ? { uid: user.uid, email: user.email } : null;
  if (user) {
    try {
      const copied = await migrateLocalData(user.uid);
      if (copied && (copied.foods || copied.entries)) {
        toast(`Copied ${copied.foods} foods and ${copied.entries} log entries from this device to your account`);
      }
    } catch (err) {
      console.error(err);
      toast('Couldn’t copy this device’s data to your account. It will retry next time you sign in.');
    }
    cloudStore = createCloudStore(user.uid, {
      onChange: () => ready && reloadAll(),
      onStatus: s => { Object.assign(state.sync, s); renderSync(); },
      onError: err => { console.error(err); toast(`Sync problem: ${err.code || err.message}`); },
    });
  }
  db.useStore(cloudStore);
  await fillSeedNutrients();
  state.undo = [];
  state.pending = [];
  state.ask = [];
  if (ready) await reloadAll();
}

async function reloadAll() {
  await fillSeedNutrients();   // also after server updates: the first, cached copy can be stale
  await loadSettings();
  await refresh();
  renderSync();
}

function renderSync() {
  const card = $('#syncCard');
  if (!card) return;
  const { configured, error, pending, offline } = state.sync;
  let text;
  if (!configured) text = 'Sync isn’t set up yet, so your foods and log are saved on this device only.';
  else if (error) text = error;
  else if (!state.user) text = 'Sign in to keep your foods, log and settings in sync across your devices. The first time, this device’s data is copied to your account.';
  else if (offline) text = `Signed in as ${state.user.email}. Offline: changes are saved here and will sync when you’re back online.`;
  else if (pending) text = `Signed in as ${state.user.email}. Syncing…`;
  else text = `Signed in as ${state.user.email}. All changes synced.`;
  $('#syncText').textContent = text;
  $('#signInBtn').hidden = !configured || !!error || !!state.user;
  $('#signOutBtn').hidden = !state.user;
}

// ---------- theme ----------
// 'system' follows the phone; 'light' / 'dark' override it. Per device, in localStorage, and
// applied before first paint by the inline script in index.html (keep the two in step).
const THEME_KEY = 'mise-theme';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function getTheme() {
  try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; }
}

function applyTheme(choice = getTheme()) {
  document.documentElement.style.colorScheme = choice === 'system' ? '' : choice;
  const dark = choice === 'system' ? darkQuery.matches : choice === 'dark';
  document.querySelector('meta[name=theme-color]').content = dark ? '#141517' : '#e9eaec';
}

function setTheme(choice) {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {}
  applyTheme(choice);
}

// ---------- version / updates ----------
const APP_VERSION = globalThis.MISE_VERSION ?? { version: '?', date: '' };

function showVersion() {
  $('#appVersion').textContent = APP_VERSION.version;
  $('#appVersionDate').textContent = APP_VERSION.date
    ? `· updated ${new Date(`${APP_VERSION.date}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : '';
}

async function checkForUpdate() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return toast('Updates work once the app is installed from the web');
  toast('Checking…');
  try { await reg.update(); } catch { return toast('Couldn’t reach the server. Are you offline?'); }
  if (reg.installing || reg.waiting) toast('Downloading the new version…');
  else toast(`You’re on the latest version (${APP_VERSION.version})`);
}

async function refresh() {
  [state.foods, state.entries] = await Promise.all([db.allFoods(), db.entriesForDay(state.day)]);
  state.entries.sort((a, b) => b.ts - a.ts);
  render();
}

// ---------- rendering ----------
function render() {
  renderDay();
  renderTotals();
  renderEntries();
  renderAsk();
  renderPending();
  renderBatch();
  renderMeals();
  renderFoods();
  if (currentView === 'calendar') renderCalendar();   // e.g. a portion logged on another device
}

function renderDay() {
  const today = dayStr();
  const label = state.day === today ? 'Today' : state.day === shiftDay(today, -1) ? 'Yesterday' : 'Log';
  $('#dayLabel').textContent = label;
  const [y, m, d] = state.day.split('-').map(Number);
  $('#dayDate').textContent = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  $('#nextDay').disabled = state.day >= today;
}

function totals() {
  return state.entries.reduce((t, e) => ({ kcal: t.kcal + e.kcal, protein: t.protein + e.protein }), { kcal: 0, protein: 0 });
}

function renderTotals() {
  const t = totals(), s = targetsFor(state.day, state.settings);   // the goals for the day being viewed
  $('#kcalEaten').textContent = r0(t.kcal);
  $('#kcalTarget').textContent = s.kcal;
  $('#protEaten').textContent = r0(t.protein);
  $('#protTarget').textContent = s.protein;
  setBar('#kcalBar', t.kcal, s.kcal);
  setBar('#protBar', t.protein, s.protein);
  const kl = s.kcal - t.kcal, pl = s.protein - t.protein;
  $('#kcalLeft').textContent = kl >= 0 ? `${r0(kl)} left` : `${r0(-kl)} over`;
  $('#protLeft').textContent = pl > 0 ? `${r0(pl)} g to go` : 'Target hit';
}
function setBar(sel, v, target) {
  const el = $(sel);
  el.style.width = `${Math.min(100, target ? (v / target) * 100 : 0)}%`;
  el.classList.toggle('over', sel === '#kcalBar' && v > target);
}

// "Not Fage?" under an entry picked from similar foods; tapped, it lists the others
let switchOpen = null;
function switchChip(e) {
  const c = entryChoice(e);
  if (!c) return '';
  if (switchOpen !== String(e.id)) return `<button class="chip switch" data-switch="${esc(String(e.id))}">Not ${esc(c.label)}?</button>`;
  return `<span class="switch-to">${c.alts.map(a => `<button class="chip switch" data-switch="${esc(String(e.id))}" data-to="${esc(String(a.food.id))}">${esc(a.label)}</button>`).join('')}</span>`;
}

function renderEntries() {
  const list = $('#entries');
  list.innerHTML = state.entries.map(e => `
    <li>
      <div class="what">${esc(e.name)}<small>${e.servingsOnly && e.servings != null ? `${r1(e.servings)} serving${e.servings === 1 ? '' : 's'}` : `${r1(e.grams)} g`} · ${new Date(e.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>${switchChip(e)}</div>
      <div class="nums">${r0(e.kcal)} kcal<span class="p">${r1(e.protein)} g protein</span></div>
      <button class="x" data-del="${e.id}" aria-label="Delete ${esc(e.name)}">×</button>
    </li>`).join('');
  $('#emptyEntries').hidden = state.entries.length > 0;
  $('#entryCount').textContent = state.entries.length || '';
}

function renderPending() {
  const box = $('#pending');
  const item = state.pending[0];
  if (!item) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const amount = item.grams != null ? `${item.grams} g` : `${item.servings} serving${item.servings === 1 ? '' : 's'}`;
  box.innerHTML = `
    <h3>New food: ${esc(item.food)}</h3>
    <div class="hint">Wanted to log ${esc(amount)}. Add it once and it’s remembered.${state.pending.length > 1 ? ` ${state.pending.length - 1} more waiting.` : ''}</div>
    <div class="row">
      <button class="btn primary" data-act="label">Add from label</button>
      <button class="btn" data-act="usda">Look up USDA</button>
      <button class="btn" data-act="skip">Skip</button>
    </div>
    <ul class="usda-list" id="usdaList"></ul>`;
}

// ---------- "which one?" (similar foods tied: match.js pickFood) ----------
function askAmount(item) {
  return item.grams != null ? `${r1(item.grams)} g` : `${r1(item.servings)} serving${item.servings === 1 ? '' : 's'}`;
}

function renderAsk() {
  const box = $('#ask');
  const q = state.ask[0];
  if (!q) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const labels = choiceLabels(q.candidates);
  box.innerHTML = `
    <h3>Which ${esc(q.item.food)}? <span class="muted">(${esc(askAmount(q.item))})</span></h3>
    <div class="hint">Per 100 g. Pick once and it’s remembered; you can switch it on the log later.${state.ask.length > 1 ? ` ${state.ask.length - 1} more to pick.` : ''}</div>
    <div class="choices">
      ${q.candidates.map((f, i) => `<button class="btn" data-pick="${esc(String(f.id))}">${esc(labels[i])}<small>${r0(f.kcal100)} kcal · ${r1(f.protein100)} g protein</small></button>`).join('')}
      <button class="btn" data-act="skip-ask">Skip</button>
    </div>`;
}

function askAloud() {
  const q = state.ask[0];
  if (!q) return;
  const labels = choiceLabels(q.candidates);
  const list = labels.length === 2 ? labels.join(' or ') : `${labels.slice(0, -1).join(', ')}, or ${labels.at(-1)}`;
  say(`Which ${q.item.food}: ${list}?`, `Which ${q.item.food}? Tap or say one.`);
}

async function resolveAsk(food) {
  const q = state.ask.shift();
  if (!q) return;
  state.settings = { ...state.settings, foodChoices: rememberChoice(state.settings.foodChoices, q.item.food, food, q.candidates) };
  await db.setKV('settings', state.settings);
  await logItems([{ ...q.item, foodObj: food, alts: q.candidates.filter(f => f !== food) }], {});
  if (state.ask.length) askAloud();
}

/** For an entry picked from similar foods: its food's short label and the alternatives still around. */
function entryChoice(e) {
  const alts = (e.alts || []).map(id => state.foods.find(f => String(f.id) === String(id))).filter(Boolean);
  if (!alts.length) return null;
  const current = state.foods.find(f => String(f.id) === String(e.foodId)) ?? { id: e.foodId, name: e.name };
  const labels = choiceLabels([current, ...alts]);
  return { label: labels[0], alts: alts.map((food, i) => ({ food, label: labels[i + 1] })) };
}

/** "Not Fage?": move a logged entry to another of the similar foods, and remember that instead. */
async function switchEntry(entry, food) {
  let grams = entry.grams, servings = entry.servings ?? null;
  if (servings != null && food.servingG) grams = servings * food.servingG;
  else if (food.batch && !food.batch.cookedG) {
    if (servings == null) return say(`${spokenName(food.name)} is logged in servings. Delete this and say 1 serving ${spokenName(food.name)}.`);
  } else servings = null;
  const oldFood = state.foods.find(f => String(f.id) === String(entry.foodId));
  const alts = [entry.foodId, ...(entry.alts || [])].filter(id => String(id) !== String(food.id));
  const updated = { ...makeEntry(food, grams, servings), id: entry.id, ts: entry.ts, day: entry.day, alts, said: entry.said };
  await db.putEntry(updated);
  await adjustEaten(entry.foodId, -entry.grams);
  await adjustEaten(food.id, updated.grams);
  if (oldFood) await db.putFood({ ...oldFood, useCount: Math.max(0, (oldFood.useCount || 0) - 1) });
  await db.putFood({ ...food, useCount: (food.useCount || 0) + 1, lastUsed: Date.now() });
  if (entry.said) {
    const tied = [food, ...alts.map(id => state.foods.find(f => String(f.id) === String(id))).filter(Boolean)];
    state.settings = { ...state.settings, foodChoices: rememberChoice(state.settings.foodChoices, entry.said, food, tied) };
    await db.setKV('settings', state.settings);
  }
  await refresh();
  const changed = { ...updated, food };
  say(`Changed to ${amountText(changed, { spoken: true })}.`, `Changed to ${amountText(changed, { spoken: false })} · ${macroText(updated.kcal, updated.protein)}.`);
}

// where a food came from, in words people use. Starter foods get no tag: on most rows it was just noise.
const SOURCE_TAGS = { usda: 'USDA', label: 'Yours' };

// Foods tab order: 'az' (default, with letter headings) or 'used'. Per device, like the theme.
const FOOD_SORT_KEY = 'mise-food-sort';
function foodSort() {
  try { return localStorage.getItem(FOOD_SORT_KEY) === 'used' ? 'used' : 'az'; } catch { return 'az'; }
}
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
const letterOf = f => {
  const c = f.name.trim().charAt(0).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
};

function renderFoods() {
  const q = $('#foodSearch').value.trim();
  const sort = foodSort();
  $('#foodSort').hidden = !!q;                                     // search results are ranked by match
  for (const r of document.querySelectorAll('#foodSort input')) r.checked = r.value === sort;
  const ingredients = state.foods.filter(f => !f.batch);           // batches live in the Meals tab
  const foods = q ? rankFoods(q, ingredients).map(r => r.food)
    : sort === 'used' ? [...ingredients].sort((a, b) => (b.useCount || 0) - (a.useCount || 0) || byName(a, b))
    : [...ingredients].sort(byName);
  let letter = null;
  $('#foodList').innerHTML = foods.map(f => {
    let head = '';
    if (!q && sort === 'az' && letterOf(f) !== letter) {
      letter = letterOf(f);
      head = `<li class="letter-h" aria-hidden="true">${letter}</li>`;
    }
    return head + `
    <li data-food="${f.id}">
      <div class="what">${esc(f.name)}${SOURCE_TAGS[f.source] ? `<span class="tag">${SOURCE_TAGS[f.source]}</span>` : ''}
        <small>${[f.servingG ? `1 ${esc(f.servingName || 'serving')} = ${r1(f.servingG)} g` : '', f.aliases?.length ? esc(f.aliases.join(', ')) : ''].filter(Boolean).join(' · ') || 'per 100 g'}</small></div>
      <div class="nums">${r0(f.kcal100)} kcal<span class="p">${r1(f.protein100)} g protein</span></div>
    </li>`;
  }).join('') || `<p class="empty">No foods match “${esc(q)}”.</p>`;
}

// ---------- logging ----------
async function handleText(text, { fromVoice = false, strict = false } = {}) {
  // a "which one?" card is up: an answer naming one of its foods settles it
  if (state.ask.length) {
    const food = answerChoice(text, state.ask[0].candidates);
    if (food) return resolveAsk(food);
  }
  const intents = parse(text, { strict });
  if (!intents.length) {
    if (!strict) toast(`Couldn’t find a food in “${text}”`);
    return;
  }
  const items = [];
  for (const it of intents) {
    if (it.type === 'item') items.push(it);
    else if (it.type === 'undo') await undoLast();
    else if (it.type === 'total') sayTotals();
    else if (it.type === 'amend') await amendLast(it);
    else if (it.type === 'stop') stopCooking();
    else if (it.type === 'batchStart') await startBatch(it.name);
    else if (it.type === 'batchCancel') await cancelBatch();
    else if (it.type === 'batchDone') {
      if (!state.batch) { if (!strict) say('No batch in progress. Say start a batch first.'); }
      else await finishBatchWith(it);
    }
  }
  if (items.length) await logItems(items, { fromVoice });
}

// While a meal-prep batch is open, logged items go into it instead of today's log.
// Their undo ids are 'batch:<id>' so undo and amend know where to look.
const BATCH_ID = 'batch:';
const isBatchId = id => typeof id === 'string' && id.startsWith(BATCH_ID);

async function logItems(items, { fromVoice }) {
  const batch = [], said = [], missing = [], intoBatch = [], asked = [];
  for (const item of items) {
    // match against everything first: if the best match is a finished meal, say so rather
    // than falling through to a similar ingredient ("chicken rice bowls" → chicken breast)
    let picked = item.foodObj ? { food: item.foodObj, alts: item.alts || [] }
      : pickFood(item.food, state.foods, state.settings.foodChoices);
    if (picked.ask) {
      const candidates = picked.ask.filter(f => !isFinishedBatch(f));
      if (candidates.length > 1) { asked.push({ item, candidates }); continue; }
      picked = { food: candidates[0] ?? picked.ask[0], alts: [] };
    }
    const best = picked.food;
    if (best && isFinishedBatch(best)) {
      say(`${spokenName(best.name)} is all eaten. To log more, open it in Meals and mark it not finished.`);
      toast(`${best.name} is finished (Meals tab)`);
      continue;
    }
    const food = best;
    if (!food) { missing.push(item); continue; }
    if (food.batch && !food.batch.cookedG && item.grams != null) {
      // without the cooked weight, its per-100 g values are for raw ingredients: only servings work
      say(`I only know servings for ${spokenName(food.name)}. Say 1 serving ${spokenName(food.name)}.`);
      toast(`${food.name} wasn’t weighed after cooking: log it in servings`);
      continue;
    }
    const grams = item.grams ?? (food.servingG ? item.servings * food.servingG : null);
    if (grams == null) {
      say(`How many grams? ${food.name} has no serving size.`);
      toast(`Say grams for ${food.name}, or set its serving size in Foods`);
      continue;
    }
    const entry = makeEntry(food, grams, item.grams == null ? item.servings : null);
    const alts = picked.alts.filter(f => !isFinishedBatch(f));
    if (alts.length) Object.assign(entry, { alts: alts.map(f => f.id), said: item.food });   // for the switch chip
    if (state.batch) {
      entry.id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      state.batch.items.push(entry);
      batch.push(BATCH_ID + entry.id);
      intoBatch.push(entry);
    } else {
      entry.id = await db.putEntry(entry);
      batch.push(entry.id);
      said.push({ ...entry, food });
    }
    // update the in-memory food too, so a second item for it in the same phrase counts on top
    food.useCount = (food.useCount || 0) + 1;
    food.lastUsed = Date.now();
    if (food.batch && !state.batch) food.batch = { ...food.batch, eatenG: r1((food.batch.eatenG || 0) + grams) };
    await db.putFood({ ...food });
  }
  if (batch.length) state.undo.push(batch);
  if (missing.length) state.pending.push(...missing);
  const askNow = asked.length && !state.ask.length;
  if (asked.length) state.ask.push(...asked);
  if (intoBatch.length) await saveBatch();
  await refresh();

  if (intoBatch.length) {
    const t = batchTotals(state.batch.items);
    const words = intoBatch.map(e => amountText(e, { spoken: true })).join(', ');
    const shown = intoBatch.map(e => amountText(e, { spoken: false })).join(', ');
    say(`Added ${words} to ${state.batch.name}.`, `Added ${shown} to ${state.batch.name} · batch so far ${r0(t.kcal)} kcal`);
    toast(`Added to batch: ${intoBatch.map(e => e.name).join(', ')}`);
  }

  if (said.length === 1) {
    const e = said[0];
    const left = e.food.batch && batchLeft(e.food);
    const leftText = !left ? ''
      : left.finished ? ` That's the last of ${spokenName(e.name)}.`
      : left.leftServings != null ? ` ${r1(left.leftServings)} serving${r1(left.leftServings) === 1 ? '' : 's'} left.` : '';
    say(`${amountText(e, { spoken: true })}.${leftText}`, `${amountText(e, { spoken: false })} · ${macroText(e.kcal, e.protein)}.${leftText}`);
  } else if (said.length > 1) {
    const k = said.reduce((s, e) => s + e.kcal, 0), p = said.reduce((s, e) => s + e.protein, 0);
    say(`${said.map(e => amountText(e, { spoken: true })).join(', ')}.`, `Logged ${said.length} items · ${macroText(k, p)}.`);
  }
  if (missing.length) say(`I don't know ${missing.map(m => m.food).join(' or ')} yet. Add it on screen.`);
  if (askNow) askAloud();
  if (said.length) toast(`Logged ${said.map(e => e.name).join(', ')}`);
}

// servings: set when the amount was said as a count ("2 eggs"), so a bare amend means more eggs, not grams
function makeEntry(food, grams, servings = null) {
  return {
    ...(servings != null && { servings }),
    // a meal without a cooked weight: its grams are nominal, so show the servings instead
    ...(food.batch && !food.batch.cookedG && { servingsOnly: true }),
    ts: Date.now(),
    day: state.day,
    foodId: food.id,
    name: food.name,
    grams: r1(grams),
    kcal: (food.kcal100 * grams) / 100,
    protein: (food.protein100 * grams) / 100,
    nutrients: scaleNutrients(food.nutrients100, grams),   // fat, carbs, ... when the food has them
  };
}

// The most recent thing logged: from the undo stack, else the batch's last ingredient, else today's last entry
function lastLoggedId() {
  return state.undo.at(-1)?.at(-1)
    ?? (state.batch?.items.length ? BATCH_ID + state.batch.items.at(-1).id : state.entries[0]?.id);
}

async function undoLast() {
  const ids = state.undo.pop() ?? (lastLoggedId() != null ? [lastLoggedId()] : null);
  if (!ids) return say('Nothing to undo.');
  for (const id of ids) {
    if (isBatchId(id)) { removeBatchItem(id.slice(BATCH_ID.length)); continue; }
    const entry = state.entries.find(x => x.id === id) ?? (await db.getEntry(id));
    await db.deleteEntry(id);
    if (entry) await adjustEaten(entry.foodId, -entry.grams);
  }
  if (ids.some(isBatchId)) await saveBatch();
  await refresh();
  say('Removed.');
  toast('Removed last entry');
}

async function amendLast(amend) {
  const lastId = lastLoggedId();
  const inBatch = isBatchId(lastId);
  const entry = inBatch
    ? state.batch?.items.find(i => i.id === lastId.slice(BATCH_ID.length))
    : lastId != null && (await db.getEntry(lastId));
  if (!entry) return say('Nothing to change.');
  const food = state.foods.find(f => f.id === entry.foodId);
  if (!food) return say('That food was deleted.');
  // a bare number ("change that to 3") keeps the entry's unit: 3 eggs if it was eggs, else grams.
  // A big bare number on a count entry ("change that to 150") still means grams.
  let { grams, servings } = amend;
  if (amend.qty != null) {
    if (entry.servings != null && amend.qty < 20) servings = amend.qty;
    else grams = amend.qty;
  }
  if (food.batch && !food.batch.cookedG && servings == null) {
    return say(`${spokenName(food.name)} wasn't weighed, so change it in servings. Say change that to 2 servings.`);
  }
  if (servings != null) {
    if (!food.servingG) return say(`${spokenName(food.name)} has no serving size.`);
    grams = servings * food.servingG;
  }
  const updated = { ...makeEntry(food, grams, servings), id: entry.id, ts: entry.ts, day: entry.day,
    ...(entry.alts && { alts: entry.alts, said: entry.said }) };   // keep the "Not Fage?" switch
  if (inBatch) {
    state.batch.items = state.batch.items.map(i => (i.id === entry.id ? updated : i));
    await saveBatch();
  } else {
    await db.putEntry(updated);
    await adjustEaten(food.id, updated.grams - entry.grams);
  }
  await refresh();
  const changed = { ...updated, food };
  say(`Changed to ${amountText(changed, { spoken: true })}.`, `Changed to ${amountText(changed, { spoken: false })} · ${macroText(updated.kcal, updated.protein)}.`);
}

// ---------- meal-prep batches (batch.js) ----------
async function saveBatch() { await db.setKV('batch', state.batch); }

function removeBatchItem(id) {
  if (state.batch) state.batch.items = state.batch.items.filter(i => i.id !== id);
}

async function startBatch(name = '') {
  if (state.batch) return say(`You're already making ${state.batch.name}. Say done, or cancel batch.`);
  state.batch = newBatch(name ? titleCase(name) : '', state.day);
  state.undo = [];
  await saveBatch();
  render();
  say(`Started ${state.batch.name}. Log the ingredients, then say done, makes 3 servings.`);
}

async function cancelBatch() {
  if (!state.batch) return say('No batch in progress.');
  const name = state.batch.name;
  state.batch = null;
  state.undo = state.undo.filter(ids => !ids.some(isBatchId));
  await saveBatch();
  render();
  say(`Cancelled ${name}.`);
  toast(`Cancelled batch ${name}`);
}

const shortDate = day => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** From a voice command: finish if it said servings or a weight, else ask on screen. */
async function finishBatchWith({ servings, cookedG }) {
  if (!servings && !cookedG) {
    openBatchDialog('finish');
    return say('How many servings does it make? You can also give the cooked weight.');
  }
  await completeBatch({ servings, cookedG });
}

/**
 * Save a new meal (finished batch or one entered by hand). makeFood(dateLabel) builds it.
 * Two meals of the same name on the same day get "#2", "#3" so they can be told apart, and the
 * newest one answers to the plain name: older ones keep only their dated names.
 */
async function saveMealFood(makeFood, day) {
  const date = shortDate(day);
  let label = date;
  for (let n = 2; state.foods.some(f => f.name === makeFood(label).name); n++) label = `${date}, #${n}`;
  const food = makeFood(label);
  if (food.error) return food;
  const alias = food.aliases[0];
  for (const f of state.foods) {
    if (f.source === 'batch' && f.aliases?.includes(alias)) await db.putFood({ ...f, aliases: f.aliases.filter(a => a !== alias) });
  }
  food.id = await db.putFood(food);
  return food;
}

function sayMealSaved(food) {
  const alias = food.aliases[0];
  const each = food.servingG
    ? `${macroText((food.kcal100 * food.servingG) / 100, (food.protein100 * food.servingG) / 100)} per serving`
    : `${macroText(food.kcal100, food.protein100)} per 100 g`;
  const servings = food.batch.servings ? `, ${food.batch.servings} servings` : '';
  say(`Saved ${spokenName(food.name)}${servings}.`, `Saved ${food.name}${servings} · ${each}.`);
  toast(`Saved ${food.name}. Log it any day: “1 serving ${alias}”${food.batch.cookedG ? ` or “300 g ${alias}”` : ''}`);
}

async function completeBatch({ servings = null, cookedG = null, name = null }) {
  if (name) state.batch.name = name;
  const batch = state.batch;
  const food = await saveMealFood(label => finishBatch(batch, { servings, cookedG }, label), batch.day);
  if (food.error === 'empty') { say('The batch has no ingredients yet.'); return false; }
  if (food.error === 'amount') { say('Say how many servings it makes, or the cooked weight.'); return false; }
  state.batch = null;
  state.undo = state.undo.filter(ids => !ids.some(isBatchId));
  await saveBatch();
  await refresh();
  sayMealSaved(food);
  return true;
}

// ---------- meals entered by hand (cooked without logging the ingredients) ----------
function openMealDialog() {
  const f = $('#mealForm');
  f.reset();
  $('#mealMore').open = false;
  updateMealPreview();
  $('#mealDlg').showModal();
}

function readMealForm() {
  const f = $('#mealForm');
  const num = v => (v === '' ? null : Number(v));
  return {
    name: f.mealName.value,
    servings: num(f.servings.value),
    kcal: num(f.kcal.value),
    protein: num(f.protein.value) ?? 0,
    perServing: f.basis.value === 'serving',
    cookedG: num(f.cookedG.value),
    nutrients: Object.fromEntries(NUTRIENTS.map(n => [n.key, num(f[`m_${n.key}`].value)])),
  };
}

function updateMealPreview() {
  const meal = manualMeal(readMealForm(), state.day, '');
  $('#mealPreview').textContent = meal.error
    ? ''
    : `= ${meal.batch.servings} servings of ${r0((meal.kcal100 * meal.servingG) / 100)} kcal and ${r1((meal.protein100 * meal.servingG) / 100)} g protein; ${r0(meal.batch.totalKcal)} kcal in all.`
      + (meal.batch.cookedG ? ` One serving is ${r0(meal.servingG)} g.` : ' Log it in servings (no weight given).');
}

async function saveManualMeal() {
  const input = readMealForm();
  const food = await saveMealFood(label => manualMeal(input, state.day, label), state.day);
  if (food.error) {
    toast({ name: 'Give the meal a name', servings: 'How many servings does it make?', kcal: 'Enter its calories' }[food.error]);
    return false;
  }
  await refresh();
  sayMealSaved(food);
  return true;
}

function renderBatch() {
  const b = state.batch;
  $('#batchCard').hidden = !b;
  $('#batchBtn').hidden = !!b;
  if (!b) return;
  const t = batchTotals(b.items);
  $('#batchName').textContent = b.name;
  $('#batchSummary').textContent = b.items.length
    ? `${b.items.length} ingredient${b.items.length === 1 ? '' : 's'} · ${r0(t.kcal)} kcal · ${r0(t.protein)} g protein · ${r0(t.grams)} g raw`
    : 'No ingredients yet. Log them like normal food.';
  $('#batchItems').innerHTML = b.items.map(i => `
    <li>
      <div class="what">${esc(i.name)}<small>${r1(i.grams)} g</small></div>
      <div class="nums">${r0(i.kcal)} kcal<span class="p">${r1(i.protein)} g protein</span></div>
      <button class="x" data-batch-del="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">×</button>
    </li>`).join('');
}

// one dialog: 'start' asks for a name; 'finish' adds servings and cooked weight
let batchDialogMode = 'start';
function openBatchDialog(mode) {
  batchDialogMode = mode;
  const f = $('#batchForm');
  f.reset();
  $('#batchDlgTitle').textContent = mode === 'start' ? 'Start a meal-prep batch' : `Finish ${state.batch.name}`;
  $('#batchFinishFields').hidden = mode !== 'finish';
  f.batchName.value = mode === 'finish' ? state.batch.name : '';
  f.servings.required = false;
  updateBatchPreview();
  $('#batchDlg').showModal();
}

function updateBatchPreview() {
  const out = $('#batchPreview');
  if (batchDialogMode !== 'finish' || !state.batch) { out.textContent = ''; return; }
  const f = $('#batchForm');
  const servings = Number(f.servings.value) || null, cookedG = Number(f.cookedG.value) || null;
  const food = finishBatch(state.batch, { servings, cookedG }, '');
  if (food.error === 'empty') out.textContent = 'Log some ingredients first.';
  else if (food.error) out.textContent = 'Enter servings, cooked weight, or both.';
  else if (food.servingG) out.textContent = `Each serving: ${r0((food.kcal100 * food.servingG) / 100)} kcal, ${r1((food.protein100 * food.servingG) / 100)} g protein${cookedG ? ` (${r0(food.servingG)} g)` : ''}.`;
  else out.textContent = `${r0(food.kcal100)} kcal and ${r1(food.protein100)} g protein per 100 g cooked. Log portions by weight.`;
}

function openMoveDialog() {
  $('#moveList').innerHTML = state.entries.map(e => `
    <li><label class="check"><input type="checkbox" value="${esc(String(e.id))}"> ${esc(e.name)} <small>${r1(e.grams)} g · ${r0(e.kcal)} kcal</small></label></li>`).join('')
    || '<li class="hint">Nothing logged on this day.</li>';
  $('#moveDlg').showModal();
}

async function moveEntriesToBatch(keys) {
  const moving = state.entries.filter(e => keys.includes(String(e.id)));
  for (const e of moving) {
    const { id, ...rest } = e;
    state.batch.items.push({ ...rest, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` });
    await db.deleteEntry(id);
    await adjustEaten(e.foodId, -e.grams);
  }
  state.undo = [];
  await saveBatch();
  await refresh();
  toast(`Moved ${moving.length} item${moving.length === 1 ? '' : 's'} into ${state.batch.name}`);
}

// A portion of a batch was logged (+) or removed (-): keep its leftovers count right
async function adjustEaten(foodId, deltaG) {
  const food = state.foods.find(f => String(f.id) === String(foodId));
  if (!food?.batch || !deltaG) return;
  food.batch = { ...food.batch, eatenG: Math.max(0, r1((food.batch.eatenG || 0) + deltaG)) };
  await db.putFood({ ...food });
}

function leftLabel(food) {
  const l = batchLeft(food);
  if (l.byHand) return 'marked finished';
  if (l.finished) return 'all eaten';
  if (l.leftServings != null && food.batch.servings) {
    return `${r1(l.leftServings)} of ${food.batch.servings} serving${food.batch.servings === 1 ? '' : 's'} left`;
  }
  return `${r0(l.leftG)} of ${r0(l.basisG)} g left`;
}

function mealRow(f) {
  const per = f.servingG
    ? `${r0((f.kcal100 * f.servingG) / 100)} kcal<span class="p">${r1((f.protein100 * f.servingG) / 100)} g / serving</span>`
    : `${r0(f.kcal100)} kcal<span class="p">${r1(f.protein100)} g / 100 g</span>`;
  return `
    <li data-food="${esc(String(f.id))}">
      <div class="what">${esc(f.name)}<small>${esc(leftLabel(f))}${f.batch.cookedG ? '' : ' · log in servings'}</small></div>
      <div class="nums">${per}</div>
    </li>`;
}

function renderMeals() {
  const meals = state.foods.filter(f => f.batch)
    .sort((a, b) => b.batch.day.localeCompare(a.batch.day) || String(b.name).localeCompare(String(a.name)));
  const ready = meals.filter(f => !isFinishedBatch(f)), done = meals.filter(isFinishedBatch);
  $('#mealsCooking').hidden = !state.batch;
  if (state.batch) {
    const t = batchTotals(state.batch.items);
    $('#mealsCookingText').textContent = `${state.batch.name}: ${state.batch.items.length} ingredient${state.batch.items.length === 1 ? '' : 's'} · ${r0(t.kcal)} kcal so far`;
  }
  $('#mealsStartBtn').hidden = !!state.batch;
  $('#readyMeals').innerHTML = ready.map(mealRow).join('');
  $('#noMeals').hidden = ready.length > 0;
  $('#finishedMeals').hidden = !done.length;
  $('#finishedCount').textContent = done.length;
  $('#finishedList').innerHTML = done.map(mealRow).join('');
}

// ---------- calendar ----------
let currentView = 'today';
const VIEW_TITLES = { meals: 'Meals', calendar: 'Calendar', foods: 'Foods', settings: 'Settings' };
const cal = { y: 0, m: 0 };   // month shown
let calRequest = 0;

function showView(view) {
  currentView = view;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${view}`));
  // the day arrows only mean something on Today; other tabs get a plain title
  $('#dayNav').hidden = view !== 'today';
  $('#viewTitle').hidden = view === 'today';
  $('#viewTitle').textContent = VIEW_TITLES[view] ?? '';
  if (view === 'settings') fillSettings();
  if (view === 'calendar') renderCalendar();
  window.scrollTo(0, 0);
}

function openCalendar(day = state.day) {
  const [y, m] = day.split('-').map(Number);
  cal.y = y; cal.m = m - 1;
  showView('calendar');
}

async function renderCalendar() {
  const req = ++calRequest;                       // ignore slow answers for a month we've left
  const { from, to } = monthRange(cal.y, cal.m);
  const entries = await db.entriesBetween(from, to);
  if (req !== calRequest) return;
  const days = summarizeDays(entries);
  const today = dayStr();
  $('#calMonth').textContent = new Date(cal.y, cal.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#calNext').disabled = to >= today;   // no future months
  const fmtDay = d => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  $('#calGrid').innerHTML = monthGrid(cal.y, cal.m).flat().map(d => {
    if (!d) return '<span class="cal-pad"></span>';
    const v = days.get(d), n = Number(d.slice(8));
    const t = targetsFor(d, state.settings);                  // each day against its own goals
    const hit = v && v.protein >= t.protein, over = v && v.kcal > t.kcal;
    const label = v
      ? `${fmtDay(d)}: ${r0(v.kcal)} calories${over ? ' (over target)' : ''}, ${r0(v.protein)} g protein${hit ? ', protein target hit' : ''}`
      : `${fmtDay(d)}: nothing logged`;
    return `<button type="button" class="cal-day${d === today ? ' today' : ''}${d === state.day ? ' sel' : ''}${v ? '' : ' empty'}"
        data-day="${d}" aria-label="${esc(label)}" title="${esc(label)}"${d > today ? ' disabled' : ''}>
      <span class="cal-n">${n}</span>
      ${v ? `<span class="cal-k">${r0(v.kcal)}</span>
      <span class="cal-bar"><i class="${over ? 'over' : ''}" style="width:${Math.min(100, (v.kcal / t.kcal) * 100)}%"></i></span>
      <span class="cal-p" aria-hidden="true">${hit ? '✓' : ''}</span>` : ''}
    </button>`;
  }).join('');
}

// ---------- targets for one specific day (past, today or planned) ----------
const longDay = d => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function openGoalDialog(day = state.day) {
  const f = $('#goalForm');
  f.reset();
  f.day.value = day;
  fillGoalDialog();
  $('#goalDlg').showModal();
}

// show the chosen day's current targets, ready to change
function fillGoalDialog() {
  const f = $('#goalForm'), day = f.day.value;
  if (!day) return;
  const g = targetsFor(day, state.settings);
  f.kcal.value = g.kcal;
  f.protein.value = g.protein;
  $('#goalDlgTitle').textContent = `Targets for ${longDay(day)}`;
  updateGoalPreview();
}

function updateGoalPreview() {
  const f = $('#goalForm'), day = f.day.value;
  if (!day) { $('#goalPreview').textContent = ''; return; }
  const after = targetsFor(nextDay(day), state.settings);
  $('#goalPreview').textContent = f.scope.value === 'day'
    ? `${longDay(nextDay(day))} stays at ${after.kcal} kcal and ${after.protein} g protein.`
    : `Carries forward until your next change.`;
}

async function saveGoalDialog() {
  const f = $('#goalForm'), day = f.day.value;
  const goals = { kcal: Number(f.kcal.value), protein: Number(f.protein.value) };
  if (!day || !(goals.kcal > 0) || !(goals.protein >= 0)) { toast('Pick a day and enter calories'); return false; }
  state.settings = f.scope.value === 'day'
    ? setTargetsForDay(state.settings, day, goals)
    : setTargetsFrom(state.settings, day, goals);
  await db.setKV('settings', state.settings);
  renderTotals();
  if (currentView === 'calendar') renderCalendar();
  if (currentView === 'settings') fillSettings();
  toast(`${longDay(day)}: ${goals.kcal} kcal, ${goals.protein} g protein${f.scope.value === 'day' ? '' : ' from then on'}`);
  return true;
}

function sayTotals() {
  const t = totals(), s = targetsFor(state.day, state.settings);
  const kl = r0(s.kcal - t.kcal), pl = r0(s.protein - t.protein);
  say(`${r0(t.kcal)} calories and ${r0(t.protein)} grams protein so far. ${kl >= 0 ? `${kl} calories left` : `${-kl} calories over`}, ${pl > 0 ? `${pl} grams protein to go` : 'protein target hit'}.`);
}

function spokenName(name) { return name.replace(/\(.*?\)/g, '').replace(/,.*$/, '').trim(); }

// ---------- pending: add from label / USDA ----------
async function resolvePending(food) {
  const item = state.pending.shift();
  if (item && food) await logItems([{ ...item, foodObj: food }], {});
  else await refresh();
}

async function lookupUSDA() {
  const item = state.pending[0];
  const list = $('#usdaList');
  list.innerHTML = '<li class="hint">Searching USDA…</li>';
  try {
    const results = await searchUSDA(item.food, state.settings.usdaKey);
    if (!results.length) { list.innerHTML = '<li class="hint">No USDA match. Add it from the label instead.</li>'; return; }
    list.innerHTML = results.map((r, i) => `
      <li><button data-usda="${i}">${esc(r.description)}
        <small>${r0(r.kcal100)} kcal · ${r1(r.protein100)} g protein per 100 g · ${esc(r.dataType)}</small></button></li>`).join('');
    list.onclick = async e => {
      const b = e.target.closest('[data-usda]');
      if (!b) return;
      const r = results[Number(b.dataset.usda)];
      const food = { name: titleCase(item.food), aliases: [item.food], kcal100: r1(r.kcal100), protein100: r1(r.protein100), nutrients100: r.nutrients100,
        servingG: null, servingName: '', source: 'usda', fdcId: r.fdcId, usdaName: r.description, useCount: 0 };
      food.id = await db.putFood(food);
      state.foods.push(food);
      toast(`Saved ${food.name} from USDA`);
      await resolvePending(food);
    };
  } catch (err) {
    list.innerHTML = `<li class="hint">${esc(err.message)}</li>`;
  }
}

function titleCase(s) { return s.replace(/\b\w/g, c => c.toUpperCase()); }

// ---------- food dialog ----------
let editingFood = null, dialogFromPending = false;

function openFoodDialog(food = null, { prefillName = '', fromPending = false } = {}) {
  editingFood = food;
  dialogFromPending = fromPending;
  const f = $('#foodForm');
  f.reset();
  $('#moreNutrition').open = false;
  $('#foodBatchInfo').hidden = true;
  $('#finishMealBtn').hidden = true;
  $('#foodDlgTitle').textContent = food ? 'Edit food' : 'Add food';
  $('#deleteFoodBtn').hidden = !food;
  if (food) {
    f.elements.name.value = food.name;
    f.aliases.value = (food.aliases || []).join(', ');
    f.basis.value = '100g';
    f.kcal.value = food.kcal100;
    f.protein.value = food.protein100;
    f.servingG.value = food.servingG ?? '';
    f.servingName.value = food.servingName ?? '';
    for (const n of NUTRIENTS) f[`n_${n.key}`].value = food.nutrients100?.[n.key] ?? '';
    $('#moreNutrition').open = !!food.nutrients100;
    const b = food.batch;
    $('#foodBatchInfo').hidden = !b;
    if (b) {
      $('#foodBatchInfo').textContent = (b.manual
        ? `Meal entered by hand on ${shortDate(b.day)}: ${b.servings} servings, ${r0(b.totalKcal)} kcal in all`
          + (b.cookedG ? `, ${r0(b.cookedG)} g cooked.` : ' (no weight, so log it in servings).')
        : `Meal-prep batch from ${shortDate(b.day)}: ${b.ingredients.map(i => `${r0(i.grams)} g ${i.name}`).join(', ')}. `
          + (b.cookedG ? `${r0(b.cookedG)} g cooked` : `${r0(b.rawG)} g raw (not weighed after cooking, so log it in servings)`)
          + (b.servings ? `, ${b.servings} servings.` : '.')) + ` Now: ${leftLabel(food)}.`;
      const l = batchLeft(food);
      $('#finishMealBtn').hidden = l.finished && !l.byHand;     // all eaten: delete a portion to reopen it
      $('#finishMealBtn').textContent = l.byHand ? 'Not finished' : 'Mark finished';
    }
  } else {
    f.elements.name.value = prefillName ? titleCase(prefillName) : '';
    f.aliases.value = prefillName;
  }
  updatePreview();
  $('#foodDlg').showModal();
}

function readFoodForm() {
  const f = $('#foodForm');
  const kcal = Number(f.kcal.value), protein = Number(f.protein.value), servingG = Number(f.servingG.value) || null;
  const perServing = f.basis.value === 'serving';
  if (perServing && !servingG) return { error: 'Enter the serving size in grams (it’s on the label next to the serving).' };
  const factor = perServing ? 100 / servingG : 1;
  return {
    food: {
      ...(editingFood || { source: 'label', useCount: 0 }),
      name: f.elements.name.value.trim(),
      aliases: f.aliases.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
      kcal100: r1(kcal * factor),
      protein100: r1(protein * factor),
      // optional nutrients: same basis as calories (per serving or per 100 g); blank = unknown
      nutrients100: cleanNutrients(Object.fromEntries(NUTRIENTS.map(n => {
        const v = f[`n_${n.key}`].value;
        return [n.key, v === '' ? null : Number(v) * factor];
      }))),
      servingG,
      servingName: f.servingName.value.trim(),
    },
  };
}

function updatePreview() {
  const { food, error } = readFoodForm();
  $('#foodPreview').textContent = error && $('#foodForm').kcal.value
    ? error
    : food && $('#foodForm').kcal.value ? `= ${food.kcal100} kcal and ${food.protein100} g protein per 100 g` : '';
}

async function saveFoodDialog() {
  const { food, error } = readFoodForm();
  if (error) { toast(error); return false; }
  if (!food.name) return false;
  food.id = await db.putFood(food);
  toast(`Saved ${food.name}`);
  if (dialogFromPending) await resolvePending(food);
  else await refresh();
  return true;
}

// ---------- cooking mode ----------
const voice = voiceSupported ? new Voice({
  onFinal: (text, mode) => {
    status(`Heard: “${text}”`);
    handleText(text, { fromVoice: true, strict: mode === 'cooking' });
  },
  onInterim: t => t && status(`… ${t}`),
  onState: (s, err) => {
    $('#micBtn').classList.toggle('on', s === 'listening' || s === 'cooking');
    if (s === 'error') {
      status(err === 'not-allowed' ? 'Microphone blocked — allow it in site settings.' : `Voice error: ${err}`);
      if (err === 'not-allowed') stopCooking();
    }
  },
}) : null;

async function startCooking() {
  if (!voice) return toast('Voice needs Chrome on Android or desktop');
  state.cooking = true;
  voice.startCooking();
  $('#cookBtn').classList.add('on');
  $('#cookLabel').textContent = 'Listening. Say “done cooking” to stop';
  if (state.settings.wakeLock && 'wakeLock' in navigator) {
    try { state.wakeLock = await navigator.wakeLock.request('screen'); } catch {}
  }
  say('Cooking mode on.');
}

function stopCooking() {
  if (!state.cooking) return;
  state.cooking = false;
  voice?.stop();
  $('#cookBtn').classList.remove('on');
  $('#cookLabel').textContent = 'Cooking mode';
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
  status('');
  say('Cooking mode off.');
}

// ---------- feedback ----------
// Speech stays short (item and amount); the line on screen can carry more, like the macros.
function say(text, shown = text) {
  status(shown);
  if (state.settings.speak) speak(text, voice);
}

// "150 grams white rice" to say, "150 g White rice (cooked)" to show. Meals counted in
// servings say servings; everything else says grams, like before.
function amountText(e, { spoken }) {
  const inServings = e.servings != null && (e.servingsOnly || e.food?.batch);
  // picked from similar foods: say which one ("Greek yogurt, Fage"), since spokenName drops the brackets
  const which = spoken && e.alts?.length ? entryChoice(e)?.label : null;
  const name = spoken ? spokenName(e.name) + (which && !spokenName(e.name).includes(which) ? `, ${which}` : '') : e.name;
  if (inServings) return `${r1(e.servings)} serving${e.servings === 1 ? '' : 's'} ${name}`;
  return spoken ? `${r0(e.grams)} grams ${name}` : `${r1(e.grams)} g ${name}`;
}
const macroText = (kcal, protein) => `${r0(kcal)} kcal, ${r1(protein)} g protein`;
function status(text) { $('#status').textContent = text; }
let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- events ----------
// one input per optional nutrient, built from the list in nutrients.js
function buildNutrientInputs() {
  const inputs = prefix => NUTRIENTS.map(n =>
    `<label>${esc(n.label)} (${n.unit}) <input name="${prefix}${n.key}" type="number" inputmode="decimal" step="any" min="0"></label>`).join('');
  $('#nutrientFields').innerHTML = inputs('n_');
  $('#mealNutrientFields').innerHTML = inputs('m_');
}

function bindUI() {
  buildNutrientInputs();
  $('#logForm').addEventListener('submit', async e => {
    e.preventDefault();
    const input = $('#logInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    await handleText(text);
  });

  $('#micBtn').addEventListener('click', () => {
    if (!voice) return toast('Voice needs Chrome on Android or desktop');
    if (state.cooking) return stopCooking();
    voice.pushToTalk();
    status('Listening…');
  });

  $('#cookBtn').addEventListener('click', () => (state.cooking ? stopCooking() : startCooking()));

  // meal-prep batches
  $('#batchBtn').addEventListener('click', () => openBatchDialog('start'));
  $('#finishBatchBtn').addEventListener('click', () => openBatchDialog('finish'));
  $('#fromLogBtn').addEventListener('click', openMoveDialog);
  $('#cancelBatchBtn').addEventListener('click', () => {
    if (!state.batch.items.length || confirm(`Throw away ${state.batch.name} and its ${state.batch.items.length} ingredients?`)) cancelBatch();
  });
  $('#batchItems').addEventListener('click', async e => {
    const id = e.target.closest('[data-batch-del]')?.dataset.batchDel;
    if (!id) return;
    removeBatchItem(id);
    state.undo = state.undo.map(ids => ids.filter(x => x !== BATCH_ID + id)).filter(ids => ids.length);
    await saveBatch();
    renderBatch();
  });
  $('#batchForm').addEventListener('input', updateBatchPreview);
  $('#batchForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    const f = e.target, name = f.batchName.value.trim();
    if (batchDialogMode === 'start') {
      $('#batchDlg').close();
      await startBatch(name);
    } else if (await completeBatch({ servings: Number(f.servings.value) || null, cookedG: Number(f.cookedG.value) || null, name: name || null })) {
      $('#batchDlg').close();
    }
  });
  $('#moveForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    const keys = [...$('#moveList').querySelectorAll('input:checked')].map(i => i.value);
    $('#moveDlg').close();
    if (keys.length) await moveEntriesToBatch(keys);
  });

  // re-acquire wake lock when returning to the app
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && state.cooking && state.settings.wakeLock && 'wakeLock' in navigator) {
      try { state.wakeLock = await navigator.wakeLock.request('screen'); } catch {}
    }
  });

  // ids are numbers on this device's database and text in the synced account: compare as text
  $('#entries').addEventListener('click', async e => {
    const sw = e.target.closest('[data-switch]');
    if (sw) {
      const entry = state.entries.find(x => String(x.id) === sw.dataset.switch);
      const to = sw.dataset.to && state.foods.find(f => String(f.id) === sw.dataset.to);
      if (entry && to) { switchOpen = null; await switchEntry(entry, to); }
      else { switchOpen = switchOpen === sw.dataset.switch ? null : sw.dataset.switch; renderEntries(); }
      return;
    }
    const key = e.target.closest('[data-del]')?.dataset.del;
    const entry = key && state.entries.find(x => String(x.id) === key);
    if (!entry) return;
    await db.deleteEntry(entry.id);
    await adjustEaten(entry.foodId, -entry.grams);
    state.undo = state.undo.map(b => b.filter(x => x !== entry.id)).filter(b => b.length);
    await refresh();
  });

  $('#ask').addEventListener('click', async e => {
    const id = e.target.closest('[data-pick]')?.dataset.pick;
    const food = id && state.ask[0]?.candidates.find(f => String(f.id) === id);
    if (food) return resolveAsk(food);
    if (e.target.closest('[data-act=skip-ask]')) { state.ask.shift(); renderAsk(); if (state.ask.length) askAloud(); }
  });

  $('#pending').addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'label') openFoodDialog(null, { prefillName: state.pending[0].food, fromPending: true });
    if (act === 'usda') lookupUSDA();
    if (act === 'skip') { state.pending.shift(); renderPending(); }
  });

  $('#prevDay').addEventListener('click', () => { state.day = shiftDay(state.day, -1); state.undo = []; refresh(); });
  $('#nextDay').addEventListener('click', () => { if (state.day < dayStr()) { state.day = shiftDay(state.day, 1); state.undo = []; refresh(); } });

  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.view === 'calendar') openCalendar();
    else showView(b.dataset.view);
  }));

  // calendar: the date at the top opens it; a day opens that day's log
  $('#dayBtn').addEventListener('click', () => openCalendar());
  $('#calPrev').addEventListener('click', () => { cal.m--; if (cal.m < 0) { cal.m = 11; cal.y--; } renderCalendar(); });
  $('#calNext').addEventListener('click', () => { cal.m++; if (cal.m > 11) { cal.m = 0; cal.y++; } renderCalendar(); });
  $('#calGrid').addEventListener('click', e => {
    const day = e.target.closest('[data-day]')?.dataset.day;
    if (!day) return;
    state.day = day;
    state.undo = [];
    showView('today');
    refresh();
  });

  // foods
  $('#foodSearch').addEventListener('input', renderFoods);
  $('#foodSort').addEventListener('change', e => {
    try { localStorage.setItem(FOOD_SORT_KEY, e.target.value); } catch {}
    renderFoods();
  });
  $('#addFoodBtn').addEventListener('click', () => openFoodDialog());
  $('#foodList').addEventListener('click', e => {
    const key = e.target.closest('[data-food]')?.dataset.food;
    const food = key && state.foods.find(f => String(f.id) === key);
    if (food) openFoodDialog(food);
  });
  $('#foodForm').addEventListener('input', updatePreview);
  $('#foodForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;           // Cancel closes the dialog
    e.preventDefault();
    if (await saveFoodDialog()) $('#foodDlg').close();
  });
  // meals tab
  $('#mealsStartBtn').addEventListener('click', () => openBatchDialog('start'));
  $('#manualMealBtn').addEventListener('click', openMealDialog);
  $('#mealForm').addEventListener('input', updateMealPreview);
  $('#mealForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    if (await saveManualMeal()) $('#mealDlg').close();
  });
  $('#mealsCooking').addEventListener('click', () => document.querySelector('.tabs [data-view="today"]').click());
  for (const list of ['#readyMeals', '#finishedList']) {
    $(list).addEventListener('click', e => {
      const key = e.target.closest('[data-food]')?.dataset.food;
      const food = key && state.foods.find(f => String(f.id) === key);
      if (food) openFoodDialog(food);
    });
  }
  $('#finishMealBtn').addEventListener('click', async () => {
    if (!editingFood?.batch) return;
    const byHand = !!editingFood.batch.finishedAt;
    const { finishedAt, ...rest } = editingFood.batch;
    await db.putFood({ ...editingFood, batch: byHand ? rest : { ...rest, finishedAt: Date.now() } });
    $('#foodDlg').close();
    toast(byHand ? `${editingFood.name} is back in Ready to eat` : `${editingFood.name} moved to Finished`);
    await refresh();
  });

  $('#deleteFoodBtn').addEventListener('click', async () => {
    if (!editingFood) return;
    await db.deleteFood(editingFood.id);
    $('#foodDlg').close();
    toast(`Deleted ${editingFood.name}`);
    await refresh();
  });

  // settings
  // settings save themselves as you change them (no Save button)
  const SETTING_FIELDS = new Set(['kcal', 'protein', 'speak', 'wakeLock', 'usdaKey']);
  $('#settingsForm').addEventListener('submit', e => e.preventDefault());   // Enter in a field
  $('#settingsForm').addEventListener('change', async e => {
    if (!SETTING_FIELDS.has(e.target.name)) return;                         // theme, file import: handled elsewhere
    const f = e.currentTarget;
    // a new goal starts today and carries forward; earlier days keep theirs (targets.js)
    const goals = { kcal: Number(f.kcal.value) || DEFAULT_SETTINGS.kcal, protein: Number(f.protein.value) || DEFAULT_SETTINGS.protein };
    const today = targetsFor(dayStr(), state.settings);
    if (goals.kcal !== today.kcal || goals.protein !== today.protein) state.settings = setTargetsFrom(state.settings, dayStr(), goals);
    state.settings = {
      ...state.settings,
      speak: f.speak.checked,
      wakeLock: f.wakeLock.checked,
      usdaKey: f.usdaKey.value.trim(),
    };
    await db.setKV('settings', state.settings);
    if (e.target.type === 'number' && !Number(e.target.value)) fillSettings();   // blank → back to the default
    renderTotals();
    toast('Saved');
  });

  $('#helpBtn').addEventListener('click', () => $('#helpDlg').showModal());

  // targets for one day: from the ✎ on Today (the day being viewed) or from Settings (pick any date)
  $('#editGoalsBtn').addEventListener('click', () => openGoalDialog(state.day));
  $('#dayGoalsBtn').addEventListener('click', () => openGoalDialog(dayStr()));
  $('#goalForm').addEventListener('input', e => (e.target.name === 'day' ? fillGoalDialog() : updateGoalPreview()));
  $('#goalForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    if (await saveGoalDialog()) $('#goalDlg').close();
  });

  $('#signInBtn').addEventListener('click', () => signIn().catch(err => {
    console.error(err);
    toast(err.code === 'auth/unauthorized-domain' ? 'This web address isn’t allowed in Firebase yet (Authentication → Settings → Authorized domains)' : `Sign-in failed: ${err.code || err.message}`);
  }));
  $('#signOutBtn').addEventListener('click', async () => {
    await signOut();
    toast('Signed out. Showing this device’s own data.');
  });

  $('#toggleKeyBtn').addEventListener('click', () => maskKey(!$('#settingsForm').usdaKey.classList.contains('masked')));

  // appearance: applies right away, no Save needed
  for (const r of document.querySelectorAll('#themeCard input[name=theme]')) {
    r.checked = r.value === getTheme();
    r.addEventListener('change', () => setTheme(r.value));
  }
  darkQuery.addEventListener('change', () => applyTheme());   // phone switched while on "System"

  $('#updateBtn').addEventListener('click', checkForUpdate);
  $('#reloadBtn').addEventListener('click', () => location.reload());

  $('#exportBtn').addEventListener('click', async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `mise-backup-${dayStr()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    if (db.isCloud() && !confirm('This replaces all foods and log entries in your account, on every device. Continue?')) { e.target.value = ''; return; }
    try {
      await db.importAll(JSON.parse(await file.text()));
      await loadSettings();
      state.undo = [];
      await refresh();
      fillSettings();
      toast('Backup restored');
    } catch (err) { toast(err.message); }
    e.target.value = '';
  });
}

// The USDA key syncs between devices, so keep it as dots on screen unless asked
function maskKey(masked) {
  $('#settingsForm').usdaKey.classList.toggle('masked', masked);
  $('#toggleKeyBtn').textContent = masked ? 'Show' : 'Hide';
  $('#toggleKeyBtn').setAttribute('aria-pressed', String(!masked));
}

function fillSettings() {
  const f = $('#settingsForm'), s = state.settings;
  const goals = targetsFor(dayStr(), s);   // today's goals; changing them starts from today
  f.kcal.value = goals.kcal;
  f.protein.value = goals.protein;
  f.speak.checked = s.speak;
  f.wakeLock.checked = s.wakeLock;
  f.usdaKey.value = s.usdaKey;
  maskKey(true);   // hidden again every time Settings opens
}

init().catch(err => { console.error(err); toast(`Startup error: ${err.message}`); });
