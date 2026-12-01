// version.js — the app version, read by both the page and the service worker.
// Bump `version` (and set `date`) for every change you push: the service worker
// names its cache after it, so phones download the new code, and Settings → About shows it.
// Numbering (see CHANGELOG.md): patch = fix/adjust something existing, minor = something new
// you can do/see/record or a redesign, major = only when old data/backups break. Keep
// package.json in step (a test checks), add a CHANGELOG.md entry, and tag the commit vX.Y.Z.
// A classic script (not a module) so both the page and sw.js (importScripts) can load it.
self.MISE_VERSION = { version: '1.10.0', date: '2026-11-30' };
