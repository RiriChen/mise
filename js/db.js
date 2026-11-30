// db.js — a tiny promise wrapper around IndexedDB, the browser's built-in database.
// Data lives on your phone, works offline, and survives app restarts.
//
// Stores:
//   foods    { id, name, aliases[], kcal100, protein100, servingG, servingName, source, fdcId, useCount, lastUsed }
//   entries  { id, ts, day:'YYYY-MM-DD', foodId, name, grams, kcal, protein }   (indexed by day)
//   kv       key → value  (settings, flags)

const DB_NAME = 'mise';
const VERSION = 1;
let dbPromise;

function open() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('foods', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('entries', { keyPath: 'id', autoIncrement: true }).createIndex('day', 'day');
      d.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

// Run fn(store) inside a transaction; resolves with the request's result once committed.
async function run(storeName, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(storeName, mode);
    const out = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    tx.onerror = () => reject(tx.error);
  });
}

export const allFoods = () => run('foods', 'readonly', s => s.getAll());
export const putFood = food => run('foods', 'readwrite', s => s.put(food));
export const deleteFood = id => run('foods', 'readwrite', s => s.delete(id));

export const entriesForDay = day => run('entries', 'readonly', s => s.index('day').getAll(day));
export const entriesBetween = (from, to) => run('entries', 'readonly', s => s.index('day').getAll(IDBKeyRange.bound(from, to)));
export const getEntry = id => run('entries', 'readonly', s => s.get(id));
export const putEntry = entry => run('entries', 'readwrite', s => s.put(entry));
export const deleteEntry = id => run('entries', 'readwrite', s => s.delete(id));

export const getKV = key => run('kv', 'readonly', s => s.get(key));
export const setKV = (key, value) => run('kv', 'readwrite', s => s.put(value, key));

/** Everything, as one JSON-friendly object, for backups. */
export async function exportAll() {
  const [foods, entries, settings] = await Promise.all([
    run('foods', 'readonly', s => s.getAll()),
    run('entries', 'readonly', s => s.getAll()),
    getKV('settings'),
  ]);
  return { app: 'mise', version: VERSION, exportedAt: new Date().toISOString(), foods, entries, settings };
}

/** Replace all data with a backup made by exportAll(). */
export async function importAll(data) {
  if (data?.app !== 'mise') throw new Error('Not a Mise backup file');
  const d = await open();
  await new Promise((resolve, reject) => {
    const tx = d.transaction(['foods', 'entries', 'kv'], 'readwrite');
    const foods = tx.objectStore('foods'), entries = tx.objectStore('entries'), kv = tx.objectStore('kv');
    foods.clear(); entries.clear();
    (data.foods || []).forEach(f => foods.put(f));
    (data.entries || []).forEach(e => entries.put(e));
    if (data.settings) kv.put(data.settings, 'settings');
    kv.put(true, 'seeded');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
