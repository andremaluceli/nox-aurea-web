// PWA: a casca do app pode vir do cache, mas a página (index.html)
// é sempre buscada na rede primeiro. Na v1 o index.html ficava no
// cache pra sempre e o celular continuava abrindo a versão velha
// depois de cada atualização — por isso o cache agora tem versão e
// a ativação apaga os caches antigos.
const CACHE = 'nox-aurea-v3';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/manifest.json', '/icon.svg'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.url.includes('/api/')) return; // API nunca vai para o cache
  if (e.request.mode === 'navigate') {
    // Página: rede primeiro, cache só se estiver offline.
    e.respondWith(fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
