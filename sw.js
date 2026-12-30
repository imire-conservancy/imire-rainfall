// Imire Rainfall — lets the app open without signal.
// When you upload a new version of any file, change this number (e.g. v2 → v3) so phones pick up the update.
const VERSION = 'imire-rainfall-v1';
const SHELL = ['./', './index.html', './styles.css', './app.js', './logic.js', './config.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png'];
const CACHE_HOSTS = ['cdnjs.cloudflare.com', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const own = url.origin === self.location.origin;
  if (!own && !CACHE_HOSTS.includes(url.hostname)) return; // database, sign-in and map tiles go straight to the network
  if (own) {
    // Our own files: use the network when there is signal (so updates arrive), the saved copy when not.
    e.respondWith(fetch(req).then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
  } else {
    // Libraries and fonts never change at a fixed version: use the saved copy first.
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res; })));
  }
});
