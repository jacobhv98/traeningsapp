// Gammel adresse: afregistrér og send videre til hovedappen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ny-')).map(k => caches.delete(k)))).then(() => self.registration.unregister())));
