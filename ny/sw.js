// Cache-first: appen virker offline. Hæv VERSION ved hver udgivelse, så nye filer hentes.
const VERSION = 'ny-v2';
const FILES = ['./', 'index.html', 'style.css', 'js/app.js', 'js/store.js', 'js/logic.js', 'manifest.webmanifest', 'fonts/manrope.woff2',
  'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then(c => Promise.all(FILES.map(f => fetch(f, { cache: 'reload' }).then(r => { if (!r.ok) throw new Error(f); return c.put(f, r); }))))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ny-') && k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return; // GitHub-API går altid direkte
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
