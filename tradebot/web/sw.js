// Quantignus · service worker: la app abre al instante y funciona aunque la conexión falle un momento.
// Archivos de la app: primero la red (siempre la última versión) y, si no hay red, la copia guardada.
// Datos y precios (/api/, /data/, raw.githubusercontent, Supabase, exchanges): nunca se guardan aquí.
const CACHE = 'qg-v2';
const SHELL = ['/app', '/app.js', '/indic.js', '/style.css', '/cuenta.js', '/i18n-en.js', '/img/logo.svg', '/img/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/data/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && (SHELL.includes(u.pathname) || u.pathname.startsWith('/img/'))) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: true}).then(m => m || (e.request.mode === 'navigate' ? caches.match('/app') : undefined))));
});
