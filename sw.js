// Deja la app disponible sin conexión. Los libros y el audio viven en IndexedDB.
const V = 'audiolibros-3';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'text.js', 'player.js', 'sources.js', 'importers.js', 'icon.svg', 'icon-192.png', 'manifest.webmanifest', 'catalogo/index.json',
  'vendor/fonts/literata-latin-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/textos/')) return;
  const keep = r => { if (r.status === 200) { const c = r.clone(); e.waitUntil(caches.open(V).then(x => x.put(e.request, c))); } return r; };
  // Librerías: de la caché si están. Código propio: de la red, y sin conexión de la caché.
  e.respondWith(u.pathname.includes('/vendor/')
    ? caches.match(e.request).then(r => r || fetch(e.request).then(keep))
    : fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
