// version.js — the app version, read by both the page and the service worker.
// Bump `version` (and set `date`) for every change you push: the service worker
// names its cache after it, so phones download the new code, and Settings → About shows it.
// Small fixes and tweaks bump the last number (1.0.1 → 1.0.2); keep package.json in step (a test checks).
// A classic script (not a module) so both the page and sw.js (importScripts) can load it.
self.MISE_VERSION = { version: '1.7.1', date: '2026-11-30' };
