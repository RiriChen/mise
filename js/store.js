// store.js — the data functions the app calls. They go to this device's database
// (db.js) when signed out, or to your synced account (cloud.js) when signed in.
// Same function names and shapes either way, so app.js doesn't care which.

import * as local from './db.js';

let active = local;
export const useStore = store => { active = store ?? local; };
export const isCloud = () => active !== local;

export const allFoods = () => active.allFoods();
export const putFood = food => active.putFood(food);
export const deleteFood = id => active.deleteFood(id);
export const entriesForDay = day => active.entriesForDay(day);
export const entriesBetween = (from, to) => active.entriesBetween(from, to);
export const getEntry = id => active.getEntry(id);
export const putEntry = entry => active.putEntry(entry);
export const deleteEntry = id => active.deleteEntry(id);
export const getKV = key => active.getKV(key);
export const setKV = (key, value) => active.setKV(key, value);
export const exportAll = () => active.exportAll();
export const importAll = data => active.importAll(data);
