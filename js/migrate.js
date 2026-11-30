// migrate.js — plans the one-time copy of this device's data into the cloud account.
// Pure functions: no DOM, no database, so they're unit-tested under `node --test`.
//
// Runs the first time a device signs in. Local ids are per-device counters (1, 2, 3…),
// so two devices can both have a "food 24" that are different foods. Everything gets a
// new unique id on the way up, and entries are re-pointed at the new food ids.
//
// Foods already in the account (matched by name) are not duplicated: the account's copy
// wins. That way a second device, which only has the starter foods, adds nothing twice.

import { normName } from './match.js';

/**
 * @param localFoods   foods on this device
 * @param localEntries log entries on this device
 * @param remoteFoods  foods already in the account
 * @param newId        () => unique string id
 * @returns { foods, entries } to write to the account
 */
export function planMigration({ localFoods, localEntries, remoteFoods, newId }) {
  const idByName = new Map(remoteFoods.map(f => [normName(f.name), f.id]));
  const idMap = new Map();
  const foods = [];
  for (const f of localFoods) {
    const key = normName(f.name);
    if (idByName.has(key)) { idMap.set(f.id, idByName.get(key)); continue; }
    const id = newId();
    idMap.set(f.id, id);
    idByName.set(key, id);
    foods.push({ ...f, id });
  }
  const entries = localEntries.map(e => ({ ...e, id: newId(), foodId: idMap.get(e.foodId) ?? null }));
  return { foods, entries };
}
