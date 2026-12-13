// PWA + offline de verdade (v3.1.0).
//
// Estratégia — nunca servir versão velha para sempre:
// - Navegação (abrir o app) e arquivos da casca (/, app.css, app.js,
//   tema.js, fila-offline.js,
//   manifest, ícones): REDE PRIMEIRO. Online, sempre a versão nova
//   do servidor (e a cópia do cache é atualizada). Sem rede, cai
//   para a última cópia guardada — o app abre offline e o index
//   mostra o último estado conhecido e a fila de pendências.
// - Cache VERSIONADO (nox-aurea-v13): a cada versão nova do sistema o
//   nome muda e a ativação apaga os caches antigos na hora
//   (skipWaiting + clients.claim: a versão nova assume sem esperar
//   fechar todas as abas).
// - API (/api/) NUNCA vai para o cache: dado de comanda/estoque vem
//   sempre do servidor ou do estado local que o próprio app guarda.
//   POST de lançamento idem — quem garante o envio offline é a fila
//   do app (public/fila-offline.js), não o service worker.
// - Páginas do servidor (/conheca, /ajuda, /termos...): rede
//   primeiro com cópia de reserva; offline sem cópia, o navegador
//   mostra o erro dele (não fingimos que é o app).
const CACHE = 'nox-aurea-v13';
const CASCA = ['/', '/app.css', '/app.js', '/tema.js', '/manifest.json', '/icon.svg', '/icon-192.svg', '/icon-512.svg', '/icon-192.png', '/icon-512.png', '/fila-offline.js', '/busca-comanda.js', '/paginas.css', '/conheca.css', '/conheca.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return; // lançamento etc.: direto na rede (a fila do app cuida do offline)
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // externo: navegador cuida
  if (url.pathname.startsWith('/api/')) return; // API nunca vai para o cache
  // Rede primeiro, cache só como reserva offline (e atualiza a cópia).
  // Timeout de 3,5s: Wi-Fi ligado com servidor inalcançável não pode
  // pendurar a abertura do app — cai para a cópia guardada.
  const ehCasca = CASCA.includes(url.pathname);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  e.respondWith(fetch(e.request, { signal: ctrl.signal }).then((r) => {
    clearTimeout(timer);
    if (r.ok && ehCasca) {
      const copia = r.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copia)));
    }
    return r;
  }).catch(async () => {
    clearTimeout(timer);
    const guardado = await caches.match(e.request);
    if (guardado) return guardado;
    if (e.request.mode === 'navigate' && url.pathname === '/') {
      const casca = await caches.match('/');
      if (casca) return casca;
    }
    throw new Error('Sem conexão e sem cópia guardada.');
  }));
});
