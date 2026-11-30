// cloud.js — sync through Firebase: Google sign-in plus a Firestore database.
//
// When you're signed in, the app reads and writes your account's data instead of this
// device's IndexedDB (db.js). Firestore keeps its own offline copy on the device, so the
// app still opens and logs with no signal, and queued changes upload when you're back.
//
// Data layout (one private folder per Google account; see firestore.rules):
//   users/{uid}/foods/{id}       same fields as db.js foods
//   users/{uid}/entries/{id}     same fields as db.js entries (queried by day)
//   users/{uid}/meta/settings    targets, voice options, USDA key
//
// The SDK loads from Google's CDN only when sync is configured (firebase-config.js).
// sw.js caches those files so the app still starts offline.

import { planMigration } from './migrate.js';
import * as local from './db.js';

export const SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
let A, F, auth, fs;   // auth module, firestore module, instances

export const newId = () => crypto.randomUUID();

/** Load Firebase and start watching sign-in. Calls onUser(user | null) on every change. */
export async function startFirebase(config, { onUser, emulator = false }) {
  const [appM, authM, fsM] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
  ]);
  A = authM; F = fsM;
  const app = appM.initializeApp(config);
  auth = A.getAuth(app);
  fs = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });
  if (emulator) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    F.connectFirestoreEmulator(fs, '127.0.0.1', 8080);
    // test hook: the emulator accepts made-up Google accounts
    globalThis.__miseEmulatorSignIn = email =>
      A.signInWithCredential(auth, A.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }
  A.onAuthStateChanged(auth, user => onUser(user));
}

export async function signIn() {
  const provider = new A.GoogleAuthProvider();
  try {
    await A.signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
      await A.signInWithRedirect(auth, provider);
    } else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
      throw err;
    }
  }
}

export const signOut = () => A.signOut(auth);

/**
 * First sign-in on this device: copy its foods, log and settings into the account.
 * Remembered per account, so it only happens once.
 */
export async function migrateLocalData(uid) {
  const flag = `migrated:${uid}`;
  if (await local.getKV(flag)) return null;
  const col = name => F.collection(fs, 'users', uid, name);
  const [localFoods, localData, remoteFoodsSnap, remoteSettings] = await Promise.all([
    local.allFoods(), local.exportAll(),
    F.getDocs(col('foods')), F.getDoc(F.doc(fs, 'users', uid, 'meta', 'settings')),
  ]);
  const remoteFoods = remoteFoodsSnap.docs.map(d => ({ ...d.data(), id: d.id }));
  const plan = planMigration({ localFoods, localEntries: localData.entries, remoteFoods, newId });
  const writes = [
    ...plan.foods.map(f => [F.doc(col('foods'), f.id), f]),
    ...plan.entries.map(e => [F.doc(col('entries'), e.id), e]),
  ];
  if (!remoteSettings.exists() && localData.settings) writes.push([F.doc(fs, 'users', uid, 'meta', 'settings'), localData.settings]);
  await commitInBatches(writes);
  await local.setKV(flag, true);
  return { foods: plan.foods.length, entries: plan.entries.length };
}

// Firestore batches hold up to 500 writes. [ref, data] sets, or [ref, null] deletes.
async function commitInBatches(writes, { wait = true } = {}) {
  const commits = [];
  for (let i = 0; i < writes.length; i += 400) {
    const b = F.writeBatch(fs);
    for (const [ref, data] of writes.slice(i, i + 400)) data ? b.set(ref, data) : b.delete(ref);
    commits.push(b.commit());
  }
  // commit() resolves when the server confirms; offline that waits, so callers can skip waiting
  if (wait) await Promise.all(commits);
  else commits.forEach(c => c.catch(reportError));
}

let onError = console.error;
function reportError(err) { onError(err); }

/**
 * A store with the same functions as db.js, backed by the account's Firestore data.
 * Reads come from live listeners (cache first, then server). Writes update memory right
 * away and don't wait for the server, so logging stays instant offline.
 * onChange() fires when data changes, including from another device.
 */
export function createCloudStore(uid, { onChange, onStatus, onError: onErr }) {
  if (onErr) onError = onErr;
  const col = name => F.collection(fs, 'users', uid, name);
  const settingsRef = F.doc(fs, 'users', uid, 'meta', 'settings');
  const unsubs = [];
  const pending = { foods: false, entries: false, settings: false };
  let fromCache = true;

  let changeTimer;
  const changed = () => { clearTimeout(changeTimer); changeTimer = setTimeout(onChange, 30); };
  const status = meta => {
    fromCache = meta.fromCache;
    onStatus?.({ pending: Object.values(pending).some(Boolean), offline: fromCache });
  };
  const listen = (target, key, apply) => new Promise(resolve => {
    let first = true;
    unsubs.push(F.onSnapshot(target, { includeMetadataChanges: true }, snap => {
      apply(snap);
      pending[key] = snap.metadata.hasPendingWrites;
      status(snap.metadata);
      if (first) { first = false; resolve(); } else changed();
    }, err => { reportError(err); resolve(); }));
  });

  let foods = new Map();
  const foodsReady = listen(col('foods'), 'foods', snap => {
    foods = new Map(snap.docs.map(d => [d.id, { ...d.data(), id: d.id }]));
  });

  let settings = null;
  const settingsReady = listen(settingsRef, 'settings', snap => { settings = snap.exists() ? snap.data() : null; });

  let day = null, dayEntries = new Map(), dayReady = null, unsubDay = null;
  function watchDay(d) {
    if (d === day) return dayReady;
    unsubDay?.();
    day = d;
    dayEntries = new Map();
    const before = unsubs.length;
    dayReady = listen(F.query(col('entries'), F.where('day', '==', d)), 'entries', snap => {
      if (day !== d) return;   // a late snapshot for a day we already left
      dayEntries = new Map(snap.docs.map(x => [x.id, { ...x.data(), id: x.id }]));
    });
    unsubDay = unsubs.splice(before, 1)[0];
    return dayReady;
  }

  const write = (ref, data) => F.setDoc(ref, data).catch(reportError);
  const remove = ref => F.deleteDoc(ref).catch(reportError);

  return {
    async allFoods() { await foodsReady; return [...foods.values()]; },
    async putFood(food) {
      const id = food.id != null ? String(food.id) : newId();
      const data = { ...food, id };
      foods.set(id, data);
      write(F.doc(col('foods'), id), data);
      return id;
    },
    async deleteFood(id) { foods.delete(String(id)); remove(F.doc(col('foods'), String(id))); },

    async entriesForDay(d) { await watchDay(d); return [...dayEntries.values()]; },
    /** All entries with from <= day <= to (the calendar's month). Offline, answered from the cache. */
    async entriesBetween(from, to) {
      const snap = await F.getDocs(F.query(col('entries'), F.where('day', '>=', from), F.where('day', '<=', to)));
      return snap.docs.map(x => ({ ...x.data(), id: x.id }));
    },
    async getEntry(id) {
      id = String(id);
      if (dayEntries.has(id)) return dayEntries.get(id);
      const snap = await F.getDoc(F.doc(col('entries'), id));
      return snap.exists() ? { ...snap.data(), id } : undefined;
    },
    async putEntry(entry) {
      const id = entry.id != null ? String(entry.id) : newId();
      const data = { ...entry, id };
      if (data.day === day) dayEntries.set(id, data);
      write(F.doc(col('entries'), id), data);
      return id;
    },
    async deleteEntry(id) { dayEntries.delete(String(id)); remove(F.doc(col('entries'), String(id))); },

    async getKV(key) {
      if (key === 'settings') { await settingsReady; return settings; }
      if (key === 'seeded') return true;       // the account was filled from this device's starter foods
      return local.getKV(key);
    },
    async setKV(key, value) {
      if (key === 'settings') { settings = value; write(settingsRef, value); }
      else await local.setKV(key, value);
    },

    async exportAll() {
      const [f, e] = await Promise.all([F.getDocs(col('foods')), F.getDocs(col('entries'))]);
      await settingsReady;
      return {
        app: 'mise', version: 1, exportedAt: new Date().toISOString(),
        foods: f.docs.map(d => ({ ...d.data(), id: d.id })),
        entries: e.docs.map(d => ({ ...d.data(), id: d.id })),
        settings,
      };
    },
    /** Replace the account's data with a backup made by exportAll() (from either store). */
    async importAll(data) {
      if (data?.app !== 'mise') throw new Error('Not a Mise backup file');
      const [f, e] = await Promise.all([F.getDocs(col('foods')), F.getDocs(col('entries'))]);
      const ids = new Map();   // old id → new id (local backups use numbers)
      const foodsIn = (data.foods || []).map(x => { const id = String(x.id ?? newId()); ids.set(x.id, id); return { ...x, id }; });
      const entriesIn = (data.entries || []).map(x => ({ ...x, id: String(x.id ?? newId()), foodId: ids.get(x.foodId) ?? x.foodId ?? null }));
      foods = new Map(foodsIn.map(x => [x.id, x]));
      dayEntries = new Map(entriesIn.filter(x => x.day === day).map(x => [x.id, x]));
      if (data.settings) settings = data.settings;
      await commitInBatches([
        ...f.docs.map(d => [d.ref, null]), ...e.docs.map(d => [d.ref, null]),
        ...foodsIn.map(x => [F.doc(col('foods'), x.id), x]),
        ...entriesIn.map(x => [F.doc(col('entries'), x.id), x]),
        ...(data.settings ? [[settingsRef, data.settings]] : []),
      ], { wait: false });
    },

    close() { clearTimeout(changeTimer); unsubDay?.(); unsubs.forEach(u => u()); },
  };
}
