// PWA + offline de verdade (FASE 3/4, v2.0.0).
//
// Estratégia — nunca servir versão velha para sempre:
// - Navegação (abrir o app) e arquivos da casca (/, fila-offline.js,
//   manifest, icon): REDE PRIMEIRO. Online, sempre a versão nova do
//   servidor (e a cópia do cache é atualizada). Sem rede, cai para a
//   última cópia guardada — o app abre offline e o index mostra o
//   último estado conhecido (produtos/comandas do cache local) e a
//   fila de lançamentos pendentes.
// - Cache VERSIONADO (nox-aurea-v6): a cada versão nova do sistema o
//   nome muda e a ativação apaga os caches antigos.
// - API (/api/) NUNCA vai para o cache: dado de comanda/estoque vem
//   sempre do servidor ou do estado local que o próprio app guarda
//   (com banner avisando que é o último conhecido). POST de
//   lançamento idem — quem garante o envio offline é a fila do app
//   (public/fila-offline.js), não o service worker.
const CACHE = 'nox-aurea-v6';
const CASCA = ['/', '/manifest.json', '/icon.svg', '/fila-offline.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return; // lançamento etc.: direto na rede (a fila do app cuida do offline)
  if (e.request.url.includes('/api/')) return; // API nunca vai para o cache
  // Rede primeiro, cache só como reserva offline (e atualiza a cópia).
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia));
    }
    return r;
  }).catch(async () => {
    const guardado = await caches.match(e.request);
    if (guardado) return guardado;
    if (e.request.mode === 'navigate') {
      const casca = await caches.match('/');
      if (casca) return casca;
    }
    throw new Error('Sem conexão e sem cópia guardada.');
  }));
});
