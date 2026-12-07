// PWA mínimo: cacheia a casca do app para abrir rápido; os dados
// (comandas, estoque) sempre vêm da API, nunca do cache.
const CACHE = 'nox-aurea-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.json'])));
});
self.addEventListener('fetch', (e) => {
  if (e.request.url.includes('/api/')) return; // API nunca vai para o cache
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
