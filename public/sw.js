// L'app si apre anche senza rete: prima la rete, poi la copia salvata.
const C = 'meteo-v10', F = ['./', 'index.html', 'style.css', 'app.js', 'forecast.js', 'radar.js', 'scena.js', 'arrivo.js', 'osmer.js', 'lib/leaflet.js', 'lib/leaflet.css', 'lib/figtree.woff2', 'data/confini.json', 'data/paesi.json', 'data/satellite.webp', 'data/mondo/citta.json', 'data/mondo/confini.json', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(e.request, k))); } return r; }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
