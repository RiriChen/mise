// sw.js — service worker: caches the app so it opens instantly and works offline.
// The cache is named after the version in version.js: bump it there whenever you change
// files, so phones pick up the new code (Chrome re-checks imported scripts for changes too).
importScripts('version.js');
const VERSION = `mise-${self.MISE_VERSION.version}`;
const SHELL = [
  './', 'index.html', 'version.js', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/parser.js', 'js/match.js', 'js/usda.js', 'js/voice.js', 'js/foods-seed.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

// cache: 'reload' skips the browser's HTTP cache. GitHub Pages sends max-age=600, so without
// it a new version could fill its cache with the previous version's files and stay stuck there.
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(SHELL.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// App files: cache first. Everything else (the USDA API): straight to the network.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
});
