/* Offline shell for the web version: the app files are cached so it opens without a network. The recipes and photos
 * are cached by the app itself (IndexedDB). Not used inside the Android app, which carries its own copy of these files. */
importScripts('version.js'); // the build number: a new build is a new cache, no manual bump
const V = self.APP_VERSION || {};
const SHELL = `recipe-book-shell-${V.build || 0}-${V.sha || 'dev'}`;
const FILES = ['./', 'index.html', 'style.css', 'version.js', 'logic.js', 'invite.js', 'webimage.js', 'ai.js', 'complete.js', 'applog.js', 'local.js', 'github.js', 'config.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/gh/')) return; // GitHub (the recipes, the photos) is never touched here; /gh/ is its stand-in in `npm run dev`
  // network first so a new version shows up at once; the cache only answers when the network does not
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html'))));
});
