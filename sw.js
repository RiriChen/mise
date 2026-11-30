// sw.js — service worker: caches the app so it opens instantly and works offline.
// The cache is named after the version in version.js: bump it there whenever you change
// files, so phones pick up the new code (Chrome re-checks imported scripts for changes too).
importScripts('version.js');
const VERSION = `mise-${self.MISE_VERSION.version}`;
const SHELL = [
  './', 'index.html', 'version.js', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/parser.js', 'js/match.js', 'js/usda.js', 'js/voice.js', 'js/foods-seed.js',
  'js/store.js', 'js/cloud.js', 'js/migrate.js', 'js/firebase-config.js', 'js/nutrients.js', 'js/batch.js', 'js/calendar.js', 'js/targets.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];
// Firebase SDK for sync (keep the version in step with SDK in js/cloud.js). Versioned URLs never
// change, so they're cached for good; best effort, so an install never fails over them.
const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const SDK_FILES = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => FIREBASE_SDK + f);

// cache: 'reload' skips the browser's HTTP cache. GitHub Pages sends max-age=600, so without
// it a new version could fill its cache with the previous version's files and stay stuck there.
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })))
        .then(() => c.addAll(SDK_FILES).catch(() => {})))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// App files and the Firebase SDK: cache first. Everything else (USDA, Firebase's own
// network traffic): straight to the network.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.href.startsWith(FIREBASE_SDK)) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  // Opening the app (a navigation) with ?anything still gets the cached page, also offline
  const nav = e.request.mode === 'navigate';
  e.respondWith(caches.match(e.request, { ignoreSearch: nav })
    .then(hit => hit || fetch(e.request).catch(err => (nav ? caches.match('./') : Promise.reject(err)))));
});
