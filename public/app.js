// public/app.js — frontend do NOX AUREA (extraído dos dois <script> inline
// do index.html, na mesma ordem e sem mudar comportamento; script clássico,
// sem bundler/framework, para a PWA/offline continuar simples e a CSP poder
// fechar sem 'unsafe-inline'. Carrega depois de /fila-offline.js, no fim do
// <body>, como antes. Ver docs/FRONTEND.md.
// ---- parte 1 (antes: primeiro <script> inline) ----
let token = localStorage.getItem('nox-token') || '';
let eu = null;
// FASE 3 (offline): servidorInalcancavel liga o banner quando um fetch
// falha por rede (o navigator.onLine sozinho não percebe servidor fora
// do ar com Wi-Fi ligado). filaCache é a fila de lançamentos pendentes
// deste aparelho (persistida em IndexedDB; ver bloco da fila abaixo).
let servidorInalcancavel = false;
let filaCache = [];
let sincronizandoFila = false;
// FASE 2: dinheiro em CENTAVOS inteiros ponta a ponta. R$ formata
// centavos para exibição; parseReais converte o que o usuário digita
// em reais ("23,50" ou "23.50") para centavos inteiros p/ a API.
const R$ = centavos => {
  const v = Math.round(Number(centavos || 0));
  const sinal = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sinal + 'R$\u00A0' + inteiro + ',' + String(abs % 100).padStart(2, '0');
};
const reaisTxt = centavos => (Number(centavos || 0) / 100).toFixed(2).replace('.', ',');
function parseReais(txt) {
  // Aceita o jeito brasileiro de digitar: "1.234,56", "2.000" (milhar
  // sem centavos = dois mil reais, NAO dois reais), "23,50", "23.50",
  // "R$ 100,00". Rejeita negativo e notacao cientifica ("1e3").
  let limpo = String(txt ?? '').trim().replace(/R\$/gi, '').replace(/\s/g, '');
  if (!limpo) return 0;
  if (/^-/.test(limpo) || /[eE]/.test(limpo)) return NaN;
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.'); // 1.234,56 -> 1234.56
  else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) limpo = limpo.replace(/\./g, ''); // 2.000 -> 2000
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return NaN;
  const v = Number(limpo);
  return Number.isFinite(v) ? Math.round(v * 100) : NaN;
}
// Busca sem acento: "energetico" acha "Energético" (digitado ou por voz).
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const esc = t => String(t ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Mensagens amigáveis: o servidor já devolve textos em pt-BR; aqui só
// traduzimos falhas de rede/sessão, que antes apareciam cruas.
function erroAmigavel(e) {
  const m = (e && e.message) || '';
  if (m.includes('Failed to fetch') || m.includes('NetworkError') || m.includes('Load failed'))
    return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  if (m.includes('401') || m.toLowerCase().includes('sessão'))
    return 'Sua sessão expirou. Faça login de novo.';
  return m || 'Algo deu errado. Tente de novo.';
}
let msgTimer = null;
let msgFila = []; // avisos esperando a vez (Desfazer de 30s nao e apagado)
let msgComAcaoAte = 0;
// Toast: mensagem + ação opcional (ex.: Desfazer por 30s após lançar).
// opcoes: { acaoTexto, onAcao, duracaoMs }. Sem ação, some em 4s.
function showMsg(t, ok, opcoes = {}) {
  // Se ha um aviso COM ACAO na tela (Desfazer 30s) e este nao tem acao,
  // ele espera na fila em vez de apagar o botao antes da hora.
  if (!opcoes.acaoTexto && Date.now() < msgComAcaoAte && msgFila.length < 3) {
    msgFila.push([t, ok, opcoes]); return;
  }
  msgComAcaoAte = opcoes.acaoTexto ? Date.now() + (opcoes.duracaoMs || 30000) : 0;
  const m = document.getElementById('msg');
  m.innerHTML = '';
  const txt = document.createElement('span');
  txt.className = 'msg-txt'; txt.textContent = t;
  m.appendChild(txt);
  if (opcoes.acaoTexto && typeof opcoes.onAcao === 'function') {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'msg-acao'; b.textContent = opcoes.acaoTexto;
    b.setAttribute('aria-label', opcoes.acaoTexto);
    b.onclick = () => { esconderMsg(); opcoes.onAcao(); };
    m.appendChild(b);
  }
  m.className = ok ? 'ok' : 'err'; m.style.display = 'flex';
  // Posição vem do CSS (acima da barra fixa via --barra-h, remedida a
  // cada render/resize): o toast acompanha a barra sem cobrir o
  // Confirmar nem ficar preso no meio da grade.
  m.style.bottom = '';
  if (typeof medirBarra === 'function') medirBarra();
  clearTimeout(msgTimer);
  msgTimer = setTimeout(esconderMsg, opcoes.duracaoMs || (opcoes.acaoTexto ? 30000 : 4000));
}
function esconderMsg() {
  const m = document.getElementById('msg');
  if (m) { m.style.display = 'none'; m.className = ''; m.innerHTML = ''; }
  clearTimeout(msgTimer);
  msgComAcaoAte = 0;
  const proxima = msgFila.shift();
  if (proxima) showMsg(proxima[0], proxima[1], proxima[2]);
}
// Guard anti duplo-toque: desabilita o botao que chamou durante a
// acao (abrir comanda/fechar/login nao disparam duas vezes no toque
// rapido da portaria/caixa). Uso: data-acao="comGuard" data-fn="abrirComanda".
const guardAtivos = new Set();
async function comGuard(btn, fn, ...args) {
  const chave = fn.name || 'acao';
  if (guardAtivos.has(chave)) return;
  guardAtivos.add(chave);
  if (btn) btn.disabled = true;
  try { return await fn(...args); }
  finally { guardAtivos.delete(chave); if (btn && document.contains(btn)) btn.disabled = false; }
}
// Vibração curta de sucesso (celular); sem suporte, não faz nada.
function vibrar(ms = 35) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch {} }

// ================= TEMA / FONTE / APARÊNCIA (v3) =================
// Escuro é o padrão (casa noturna). Claro e tamanho de fonte ficam
// guardados NESTE aparelho — cada celular da equipe escolhe o seu.
function temaAtual() { return document.documentElement.dataset.theme === 'light' ? 'claro' : 'escuro'; }
function aplicarTema(tema) {
  if (tema === 'claro') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem('nox-tema', tema); } catch {}
  const b = document.getElementById('btn-tema');
  if (b) { b.textContent = tema === 'claro' ? '☾' : '☀'; b.setAttribute('aria-label', tema === 'claro' ? 'Usar tema escuro' : 'Usar tema claro'); }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', tema === 'claro' ? '#f6efdd' : '#0b0c1d');
}
function alternarTema() { aplicarTema(temaAtual() === 'claro' ? 'escuro' : 'claro'); atualizarControlesAparencia(); }
function fonteAtual() {
  const f = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--escala'));
  return Number.isFinite(f) && f > 0 ? f : 1;
}
function aplicarFonte(escala) {
  document.documentElement.style.setProperty('--escala', escala);
  try { localStorage.setItem('nox-fonte', String(escala)); } catch {}
  atualizarControlesAparencia();
  atualizarAlturaHeader();
}
function atualizarControlesAparencia() {
  document.querySelectorAll('[data-fonte]').forEach(b => {
    const on = Math.abs(parseFloat(b.dataset.fonte) - fonteAtual()) < 0.01;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
  });
  const bt = document.getElementById('btn-tema-ajuda');
  if (bt) bt.textContent = temaAtual() === 'claro' ? '☾ Usar tema escuro' : '☀ Usar tema claro';
}
// O cabeçalho da comanda gruda logo abaixo do header: a altura real
// do header (quem + safe-area) vira variável CSS.
function atualizarAlturaHeader() {
  const h = document.getElementById('topo');
  if (h) document.documentElement.style.setProperty('--header-h', h.offsetHeight + 'px');
}
window.addEventListener('resize', atualizarAlturaHeader);
// Altura real da barra fixa de confirmação vira --barra-h: toast, tour
// e padding inferior do conteúdo ficam sempre ACIMA dela, e os últimos
// itens da grade nunca somem atrás da barra/nav. Sem barra (sem
// seleção, outra aba, detalhe fechado) a variável volta a 0.
function medirBarra() {
  const barra = document.getElementById('barra-lancar');
  const wrap = document.getElementById('barra-wrap');
  const visivel = barra && wrap && !wrap.classList.contains('hidden')
    && !document.getElementById('aba-comandas')?.classList.contains('hidden');
  const h = visivel ? barra.offsetHeight : 0;
  document.documentElement.style.setProperty('--barra-h', h + 'px');
}
function medirBarraDepois() { requestAnimationFrame(() => requestAnimationFrame(medirBarra)); }
window.addEventListener('resize', medirBarraDepois);
window.addEventListener('orientationchange', medirBarraDepois);
if (window.visualViewport) window.visualViewport.addEventListener('resize', medirBarraDepois);
// Teclado aberto: traz o campo focado para a área visível (busca/obs/
// modal utilizáveis; a barra sobe com o viewport via
// interactive-widget=resizes-content).
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))
    setTimeout(() => { try { el.scrollIntoView({ block: 'nearest' }); } catch {} medirBarraDepois(); }, 250);
});

// ================= STATUS DE CONEXÃO (sempre visível) =================
function atualizarStatusConexao() {
  const pill = document.getElementById('status-conexao');
  const txt = document.getElementById('status-txt');
  if (!pill || !txt) return;
  const offline = !navigator.onLine || servidorInalcancavel;
  const pendentes = (eu && window.FilaOffline)
    ? FilaOffline.doUsuario(filaCache, eu.login).filter(l => l.status === 'AGUARDANDO').length : 0;
  pill.classList.toggle('off', offline);
  pill.classList.toggle('pend', !offline && pendentes > 0);
  txt.textContent = offline
    ? 'Offline' + (pendentes ? ` • ${pendentes} pend.` : '')
    : (pendentes ? `Online • ${pendentes} pend.` : 'Online');
  pill.setAttribute('aria-label', offline
    ? 'Sem conexão. Lançamentos ficam guardados neste aparelho.'
    : (pendentes ? `Online, com ${pendentes} lançamento(s) pendente(s) de envio.` : 'Online'));
}

// ================= PWA: instalar =================
let promptInstalar = null;
function appInstalado() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function atualizarBotoesInstalar() {
  const mostrar = !!promptInstalar && !appInstalado();
  document.querySelectorAll('.btn-instalar').forEach(b => b.classList.toggle('hidden', !mostrar));
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptInstalar = e;
  atualizarBotoesInstalar();
});
window.addEventListener('appinstalled', () => { promptInstalar = null; atualizarBotoesInstalar(); });
async function instalarApp() {
  if (!promptInstalar) { showMsg('Para instalar: menu do navegador → "Adicionar à tela inicial".'); return; }
  promptInstalar.prompt();
  try { await promptInstalar.userChoice; } catch {}
  promptInstalar = null;
  atualizarBotoesInstalar();
}

// ================= DEMONSTRAÇÃO (v3) =================
// POST /api/demo cria um bar de demonstração isolado e já entra;
// o slug/expiração ficam em localStorage 'nox-demo' para trocar de
// perfil (Garçom/Caixa/Portaria/Admin) sem perder a demo. Backend
// antigo (404) degrada com aviso, sem quebrar login/setup.
const DEMO_LS = 'nox-demo';
function lerDemoLocal() {
  try { const d = JSON.parse(localStorage.getItem(DEMO_LS) || 'null'); return d && d.slug ? d : null; }
  catch { return null; }
}
function guardarDemo(demo, perfil) {
  if (!demo) return;
  const slug = demo.slug || demo.estabelecimentoSlug || '';
  const expiraEm = demo.expiraEm || demo.expira_em || null;
  const anterior = lerDemoLocal() || {};
  if (slug) {
    try {
      localStorage.setItem(DEMO_LS, JSON.stringify({
        slug, expiraEm: expiraEm || anterior.expiraEm || null,
        perfil: perfil || anterior.perfil || 'GARCOM',
      }));
    } catch {}
  }
}
// A demo pode vir no usuário (/api/me) ou no estabelecimento, em
// formatos variados — tolera ausência e formato.
function demoDoUsuario(u) {
  if (!u) return null;
  if (u.demo && typeof u.demo === 'object') return u.demo;
  if (u.demo === true || u.demonstracao === true || u.demoExpiraEm)
    return { slug: u.demoSlug || u.slug || (lerDemoLocal() || {}).slug || '', expiraEm: u.demoExpiraEm || null };
  return null;
}
async function entrarDemo() {
  const tokenAntes = token;
  token = ''; // demo nasce limpa, sem misturar com sessão real anterior
  try {
    const j = await api('/api/demo', { method: 'POST', body: JSON.stringify({}) });
    if (!j.token || !j.usuario) throw new Error('A demonstração não retornou um acesso válido.');
    token = j.token; localStorage.setItem('nox-token', token);
    guardarDemo(j.demo || demoDoUsuario(j.usuario), j.usuario.perfil);
    entrar(j.usuario);
    showMsg('Você está na demonstração do NOX AUREA. Explore à vontade — nada aqui é de verdade.', true);
  } catch (e) {
    token = tokenAntes;
    if (e.status === 404) showMsg('A demonstração ainda não está disponível neste servidor. Use o login normal ou conheça o NOX AUREA.');
    else showMsg(erroAmigavel(e));
  }
}
async function trocarPerfilDemo(perfil) {
  const demo = lerDemoLocal();
  if (!demo) { showMsg('Demonstração não encontrada neste aparelho. Saia e toque em "Testar demonstração".'); return; }
  try {
    const j = await api('/api/demo/entrar', { method: 'POST', body: JSON.stringify({ slug: demo.slug, perfil }) });
    if (!j.token || !j.usuario) throw new Error('Não foi possível trocar de perfil na demonstração.');
    token = j.token; localStorage.setItem('nox-token', token);
    guardarDemo(j.demo || demo, j.usuario.perfil);
    entrar(j.usuario);
    showMsg('Agora você está vendo a demonstração como ' + rotuloPerfil(j.usuario.perfil) + '.', true);
  } catch (e) {
    if (e.status === 404) showMsg('Trocar de perfil na demonstração ainda não está disponível neste servidor.');
    else showMsg(erroAmigavel(e));
  }
}
async function sairDemo() {
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  try { localStorage.removeItem(DEMO_LS); localStorage.removeItem('nox-token'); } catch {}
  token = ''; eu = null;
  try { const est = lerEstadoLocal(); if (est) { est.eu = null; est.comandas = []; est.produtos = []; localStorage.setItem(ESTADO_LS, JSON.stringify(est)); } } catch {}
  location.reload();
}
function tempoRestanteDemo(expiraEm) {
  if (!expiraEm) return '';
  const ms = new Date(expiraEm).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'expirada';
  const min = Math.floor(ms / 60000);
  if (min < 60) return min + ' min restantes';
  const h = Math.floor(min / 60);
  return h + 'h' + String(min % 60).padStart(2, '0') + ' restantes';
}
let demoTimer = null;
function renderBannerDemo() {
  const el = document.getElementById('banner-demo');
  if (!el) return;
  const local = lerDemoLocal();
  const doUsuario = demoDoUsuario(eu);
  const demo = doUsuario || (eu && local ? local : null);
  if (!eu || !demo) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  const expiraEm = demo.expiraEm || (local && local.expiraEm) || null;
  const restante = tempoRestanteDemo(expiraEm);
  const perfis = [['GARCOM', 'Garçom'], ['CAIXA', 'Caixa'], ['PORTARIA', 'Portaria'], ['ADMINISTRADOR', 'Admin']];
  el.classList.remove('hidden');
  el.innerHTML = `<b>🎭 Demonstração</b> — você está vendo como <b>${esc(rotuloPerfil(eu.perfil))}</b>${restante ? ' • ' + esc(restante) : ''}.
    <span class="muted">Dados de exemplo, isolados do bar de verdade.</span>
    <div class="demo-perfis" role="group" aria-label="Trocar perfil da demonstração">
      ${perfis.map(([p, r]) => `<button type="button" class="sec${eu.perfil === p ? ' on' : ''}" aria-pressed="${eu.perfil === p}" data-acao="comGuard" data-fn="trocarPerfilDemo" data-perfil="${p}">${r}</button>`).join('')}
      <button type="button" class="danger" data-acao="comGuard" data-fn="sairDemo">Sair da demo</button>
    </div>`;
  clearInterval(demoTimer);
  if (expiraEm) demoTimer = setInterval(renderBannerDemo, 60000);
}
const ROTULOS_PERFIL = { GARCOM: 'Garçom', CAIXA: 'Caixa', PORTARIA: 'Portaria', ADMINISTRADOR: 'Administrador' };
function rotuloPerfil(perfil) { return ROTULOS_PERFIL[perfil] || perfil || ''; }

// ================= AJUDA NO APP (v3) =================
// GET /api/ajuda traz passos/atalhos do perfil; sem o endpoint
// (backend antigo/offline), usa o roteiro local equivalente.
const AJUDA_LOCAL = {
  GARCOM: {
    passos: [
      'Toque numa comanda aberta para entrar nela.',
      'Escolha a aba do produto (Coquetel Tropical, Cervejas, Doses...). Tocar na aba entra direto nela.',
      'Toque no item, escolha a mistura se pedir, ajuste a quantidade e toque em Confirmar na barra fixa.',
      'Errou? Toque em Desfazer no aviso logo após lançar (vale por 30 segundos).',
      'Sem internet, o lançamento fica guardado no aparelho e é enviado sozinho ao reconectar.',
    ],
    atalhos: ['★ fixa favorito', 'Toque longo soma quantidade', 'Repetir rodada', 'Busca por voz'],
  },
  CAIXA: {
    passos: [
      'Toque numa comanda para ver os itens e o total.',
      'Em "Fechar comanda / Pagamento", confira taxa e desconto: o total e o troco aparecem ao vivo.',
      'Pagamento misto divide em várias formas; fiado exige cliente cadastrado.',
      'Marque itens para dividir ou pagar só uma parte; a comanda continua aberta com o restante.',
      'Imprima o recibo 80mm ao fechar ou pelo botão no detalhe da comanda.',
    ],
    atalhos: ['Troco ao vivo', 'Dividir por pessoas', 'Pagar itens marcados', 'Juntar comandas'],
  },
  PORTARIA: {
    passos: [
      'Toque em "+ Abrir comanda" e escolha o tipo (Mesa, Quarto, Balcão ou Cliente).',
      'Toque no número da mesa/quarto ou escreva o nome — nome é opcional.',
      'A comanda aberta aparece no mapa; o garçom lança os itens nela.',
      'Na barra "Nº da comanda ou nome": nome filtra a lista, número + Abrir abre direto, e o botão QR lê o QR da comanda pela câmera.',
      'Comandas antigas mudam de cor no mapa: amarelo após 1h, vermelho após 3h.',
    ],
    atalhos: ['Grade de mesas 1–20', 'Último tipo lembrado'],
  },
  ADMINISTRADOR: {
    passos: [
      'Dashboard mostra vendas, ticket médio, fiado e estoque baixo.',
      'Produtos: preço, custo, margem, estoque mínimo e inventário em lote.',
      'Usuários: crie a equipe (Garçom, Caixa, Portaria) — cada um troca a senha no 1º acesso.',
      'Relatórios exportam CSV e guardam o backup do bar. Baixe backup ao fechar o caixa.',
      'Configurações: nome do bar, taxa, comissão, cardápio público com QR e NFC-e.',
    ],
    atalhos: ['Backup em Relatórios', 'QR do cardápio', 'Auditoria completa'],
  },
};
async function carregarAjuda() {
  const el = document.getElementById('ajuda');
  if (!el || !eu) return;
  el.innerHTML = '<div class="skeleton" aria-hidden="true"></div><div class="skeleton" aria-hidden="true"></div>';
  let dados = null;
  try { dados = await api('/api/ajuda'); } catch { dados = null; } // 404/offline: roteiro local
  const local = AJUDA_LOCAL[eu.perfil] || AJUDA_LOCAL.GARCOM;
  const passos = (dados && Array.isArray(dados.passos) && dados.passos.length) ? dados.passos : local.passos;
  const atalhos = (dados && Array.isArray(dados.atalhos) && dados.atalhos.length) ? dados.atalhos : local.atalhos;
  const textoPasso = (passo) => typeof passo === 'string' ? passo : (passo.texto || passo.titulo || passo.descricao || '');
  const textoAtalho = (a) => typeof a === 'string' ? a : (a.texto || a.titulo || a.nome || '');
  el.innerHTML = `
  <div class="card"><h2>Ajuda — ${esc(rotuloPerfil(eu.perfil))}</h2>
    ${passos.map((passo, i) => `<div class="ajuda-passo"><span class="n" aria-hidden="true">${i + 1}</span><span>${esc(textoPasso(passo))}</span></div>`).join('')}
    ${atalhos.length ? `<div class="sec-titulo">Atalhos</div><div class="chips u-chips-wrap">${atalhos.map(a => `<span class="chip">${esc(textoAtalho(a))}</span>`).join('')}</div>` : ''}
    <p class="muted u-mt-8">Guia completo: <a href="/ajuda" target="_blank">página de ajuda</a> • <a href="/conheca" target="_blank">conhecer o NOX AUREA</a></p>
  </div>
  <div class="card"><h2>Aparência neste aparelho</h2>
    <label>Tamanho da fonte</label>
    <div class="fonte-controles" role="group" aria-label="Tamanho da fonte">
      <button type="button" data-fonte="0.92" data-acao="aplicarFonte" data-escala="0.92" aria-label="Fonte menor">A-</button>
      <button type="button" data-fonte="1" data-acao="aplicarFonte" data-escala="1" aria-label="Fonte normal">A</button>
      <button type="button" data-fonte="1.15" data-acao="aplicarFonte" data-escala="1.15" aria-label="Fonte maior">A+</button>
    </div>
    <button type="button" class="wide sec" id="btn-tema-ajuda" data-acao="alternarTema">Alternar tema</button>
    <button type="button" class="wide sec btn-instalar hidden" data-acao="instalarApp">⬇ Instalar o NOX AUREA neste aparelho</button>
    ${eu.perfil === 'GARCOM' ? '<button type="button" class="wide sec" data-acao="iniciarTour" data-forcar="true">↻ Rever o tour do garçom</button>' : ''}
  </div>`;
  atualizarControlesAparencia();
  atualizarBotoesInstalar();
}

// ================= TOUR DO GARÇOM (1ª entrada) =================
const TOUR_PASSOS = [
  { titulo: 'Suas comandas', texto: 'Toque numa comanda aberta para entrar nela. A cor da borda mostra há quanto tempo ela está aberta.', alvo: '#lista-comandas' },
  { titulo: 'Abas por classe', texto: 'Dentro da comanda, toque numa aba — Coquetel Tropical, Cervejas, Doses... Tocar entra direto; o voltar retorna para a lista das abas.', alvo: null },
  { titulo: 'Lançar em 3 toques', texto: 'Toque no item, escolha a mistura se pedir e confirme na barra fixa no rodapé. O preço já aparece no botão.', alvo: null },
  { titulo: 'Atalhos de salão', texto: '★ fixa favoritos, toque longo soma quantidade, e "Repetir última rodada" relança a rodada inteira. Errou? Desfazer vale por 30 segundos.', alvo: null },
  { titulo: 'Sem internet, sem perda', texto: 'Offline, o lançamento fica guardado neste aparelho (olhe o indicador no topo) e é enviado sozinho ao reconectar — sem duplicar.', alvo: '#status-conexao' },
];
let tourIndice = 0;
function tourJaVisto() {
  try { return !!localStorage.getItem('nox-tour-' + (eu ? eu.login : '')); } catch { return true; }
}
function iniciarTour(forcar = false) {
  if (!eu || eu.perfil !== 'GARCOM') return;
  if (!forcar && tourJaVisto()) return;
  if (!document.getElementById('modal-wrap').classList.contains('hidden')) return; // troca de senha primeiro
  tourIndice = 0;
  mostrarPassoTour();
}
function mostrarPassoTour() {
  const el = document.getElementById('tour');
  const passo = TOUR_PASSOS[tourIndice];
  document.querySelectorAll('.tour-destaque').forEach(x => x.classList.remove('tour-destaque'));
  if (passo.alvo) document.querySelector(passo.alvo)?.classList.add('tour-destaque');
  el.innerHTML = `<h3>${esc(passo.titulo)} <span class="muted">(${tourIndice + 1}/${TOUR_PASSOS.length})</span></h3>
    <p>${esc(passo.texto)}</p>
    <div class="row u-mt-12">
      <button type="button" class="sec" data-acao="encerrarTour">Pular tour</button>
      <button type="button" data-acao="proximoPassoTour">${tourIndice === TOUR_PASSOS.length - 1 ? 'Entendi, bora!' : 'Próximo'}</button>
    </div>`;
  el.classList.remove('hidden');
}
function proximoPassoTour() {
  tourIndice++;
  if (tourIndice >= TOUR_PASSOS.length) encerrarTour();
  else mostrarPassoTour();
}
function encerrarTour() {
  document.getElementById('tour').classList.add('hidden');
  document.querySelectorAll('.tour-destaque').forEach(x => x.classList.remove('tour-destaque'));
  try { if (eu) localStorage.setItem('nox-tour-' + eu.login, '1'); } catch {}
}
async function api(p, opt = {}) {
  // FASE 3: o erro carrega .rede (fetch falhou/timeout — sem resposta
  // do servidor) ou .status (o servidor respondeu e recusou). É essa
  // distinção que decide se um lançamento vai para a fila offline ou
  // se é erro de negócio para mostrar na hora. timeoutMs opcional:
  // lançamento não pode ficar pendurado para sempre numa rede morta —
  // estourando o prazo, vai para a fila com a MESMA chave de
  // idempotência, e o servidor deduplica se ele já tinha gravado.
  const { timeoutMs, ...fetchOpt } = opt;
  let r;
  const ctrl = timeoutMs ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    r = await fetch(p, { ...fetchOpt, ...(ctrl ? { signal: ctrl.signal } : {}), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opt.headers || {}) } });
  } catch (e) {
    servidorInalcancavel = true; atualizarBannerOffline();
    const err = new Error('Sem conexão com o servidor. Confira a internet e tente de novo.');
    err.rede = true;
    throw err;
  } finally { if (timer) clearTimeout(timer); }
  servidorInalcancavel = false; atualizarBannerOffline();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    // Sessão expirada/inválida (12h) ou conta bloqueada no meio do uso:
    // cai pra tela de login. Senha errada no login/troca de senha NÃO
    // entra aqui (a mensagem do servidor é outra).
    const err = new Error(j.erro || ('Erro ' + r.status));
    err.status = r.status;
    err.codigo = j.codigo || null;
    // Demo expirada: limpa token + nox-demo e volta p/ login com aviso
    // claro (não é senha errada nem sessão comum expirada).
    if (r.status === 401 && j.codigo === 'DEMO_EXPIRADA') {
      token = ''; eu = null;
      try { localStorage.removeItem('nox-token'); localStorage.removeItem(DEMO_LS); } catch {}
      forcarLogin();
      showMsg('Sua demonstração expirou. Toque em "Testar demonstração" para começar uma nova, ou faça login com sua conta.');
      throw err;
    }
    if (r.status === 401 && token && /sessão|autenticado|bloqueado|inativo/i.test(j.erro || '')) forcarLogin();
    throw err;
  }
  return j;
}
// Banner offline: aparece sem rede (navigator) ou com o servidor
// inalcançável (fetch falhou). Deixa claro que estoque/comandas são
// o último estado conhecido e que lançar continua funcionando.
function atualizarBannerOffline() {
  atualizarStatusConexao();
  const el = document.getElementById('banner-offline');
  if (!el) return;
  const offline = !navigator.onLine || servidorInalcancavel;
  el.classList.toggle('hidden', !offline);
  if (!offline) { el.innerHTML = ''; return; }
  const minhas = (eu && window.FilaOffline) ? FilaOffline.doUsuario(filaCache, eu.login) : [];
  const aguardando = minhas.filter(l => l.status === 'AGUARDANDO').length;
  const falhas = minhas.filter(l => l.status === 'FALHA').length;
  el.innerHTML = `📴 Sem conexão — lançamentos serão enviados ao reconectar
    <small>Comandas e estoque mostrados são do último estado conhecido${aguardando ? ` • ${aguardando} lançamento(s) aguardando envio` : ''}${falhas ? ` • ${falhas} com falha (veja a lista abaixo)` : ''}.</small>`;
}
// Último estado conhecido (FASE 3): produtos + comandas abertas + quem
// está logado, guardados no aparelho para abrir e lançar offline.
// Custo/margem NUNCA vão para esse cache (é dado do dono; o lançador
// não precisa). A guarda de verdade continua sendo o servidor.
const ESTADO_LS = 'nox-estado';
function lerEstadoLocal() {
  try { return JSON.parse(localStorage.getItem(ESTADO_LS) || 'null'); } catch { return null; }
}
function salvarEstadoLocal(parcial = {}) {
  try {
    const atual = lerEstadoLocal() || {};
    // O cache offline e DESTE login/bar: trocou de usuario ou de bar
    // (ex.: saiu da demo e entrou no bar de verdade), comandas e
    // produtos do anterior sao descartados — nunca mostrar/lancar
    // na comanda de outro bar com o login novo.
    const dono = eu ? eu.login : (atual.donoLogin || null);
    const mesmoDono = !atual.donoLogin || !dono || atual.donoLogin === dono;
    const base = mesmoDono ? atual : {};
    const novo = { ...base, ...parcial, eu: eu || base.eu || null,
                   donoLogin: dono, salvoEm: new Date().toISOString() };
    if (Array.isArray(novo.produtos))
      novo.produtos = novo.produtos.map(({ precoCustoCentavos, margemCentavos, margemPercentual, ...resto }) => resto);
    localStorage.setItem(ESTADO_LS, JSON.stringify(novo));
  } catch { /* aparelho sem espaço: offline degrada, online segue normal */ }
}
function esconderTelas() { ['tela-setup', 'tela-login', 'tela-app'].forEach(id => document.getElementById(id).classList.add('hidden')); }
// Volta pra tela de login limpando a sessão local (expirou/bloqueou).
function resetarDetalhe() {
  // Troca de perfil/sessao nao herda detalhe, selecao nem barra do
  // perfil anterior (portaria nao ve lancador do garcom, etc.).
  if (typeof lancSel !== 'undefined') { lancSel = null; lancOpcao = ''; lancQtd = 1; }
  if (typeof comandaAtual !== 'undefined') comandaAtual = null;
  const det = document.getElementById('detalhe');
  if (det) { det.classList.add('hidden'); det.innerHTML = ''; }
  document.documentElement.style.setProperty('--barra-h', '0px');
}
function forcarLogin() {
  token = ''; eu = null; localStorage.removeItem('nox-token');
  fecharModal(true); esconderMsg(); resetarDetalhe();
  document.getElementById('tour')?.classList.add('hidden');
  document.getElementById('banner-demo')?.classList.add('hidden');
  document.getElementById('tabs').classList.add('hidden');
  document.documentElement.style.setProperty('--barra-h', '0px');
  esconderTelas(); document.getElementById('tela-login').classList.remove('hidden');
}
async function boot() {
  aplicarTema(temaAtual());
  atualizarAlturaHeader();
  atualizarStatusConexao();
  atualizarBotoesInstalar();
  // Rodapé de versão: v3.2.0 sempre visível; o health só sobrescreve
  // se trouxer versão igual/maior (backend antigo não rebaixa a tela).
  api('/api/health').then(h => {
    const partes = String(h.versao || '').split('.').map(Number);
    const maiorOuIgual3 = partes[0] > 3 || (partes[0] === 3);
    document.querySelectorAll('.versao-app').forEach(el => {
      el.textContent = 'NOX AUREA v' + (maiorOuIgual3 ? h.versao : '3.2.0');
    });
  }).catch(() => {});
  // PRIORIDADE: sessão guardada (demo ou real) vence o setup-needed.
  // A demo pode existir antes de o dono fazer o setup: com token/nox-demo
  // válidos, entra direto — onboarding NÃO aparece por cima da demo.
  const demoGuardada = lerDemoLocal();
  if (token || demoGuardada) {
    if (!token && demoGuardada) {
      // Só o slug guardado (token se perdeu): reentra na demo no
      // último perfil usado, se ela ainda estiver válida.
      try {
        const j = await api('/api/demo/entrar', { method: 'POST',
          body: JSON.stringify({ slug: demoGuardada.slug, perfil: demoGuardada.perfil || 'GARCOM' }) });
        if (j.token && j.usuario) {
          token = j.token; localStorage.setItem('nox-token', token);
          guardarDemo(j.demo || demoGuardada, j.usuario.perfil);
          entrar(j.usuario);
          return;
        }
      } catch (e) {
        if (e.codigo === 'DEMO_EXPIRADA') return; // api() já limpou e avisou
        // Erro de rede NAO destroi a demo guardada: so 404 (demo nao
        // existe mais) limpa o slug. Offline, segue p/ login e a demo
        // continua la para a proxima abertura com rede.
        if (e.status === 404) { try { localStorage.removeItem(DEMO_LS); } catch {} }
        // segue para setup/login abaixo
      }
    } else {
      try {
        const m = await api('/api/me');
        entrar(m.usuario);
        return;
      } catch (e) {
        if (e.codigo === 'DEMO_EXPIRADA') return; // api() já limpou e avisou
        const est = lerEstadoLocal();
        if (e.rede && est && est.eu) {
          entrar(est.eu);
          showMsg('Sem conexão: mostrando o último estado conhecido. Lançamentos ficam guardados e são enviados ao reconectar.');
          return;
        }
        if (!e.rede) {
          // Sessão inválida: se o bar ainda não foi criado (banco
          // zerado), o onboarding é o caminho; senão, login.
          try {
            const sn = await api('/api/setup-needed');
            if (sn.setupNeeded) {
              token = ''; localStorage.removeItem('nox-token');
              esconderTelas(); document.getElementById('tela-setup').classList.remove('hidden');
              return;
            }
          } catch {}
          forcarLogin();
          return;
        }
        if (e.rede) {
          esconderTelas(); document.getElementById('tela-login').classList.remove('hidden');
          showMsg(erroAmigavel(e));
          return;
        }
      }
    }
  }
  try {
    const s = await api('/api/setup-needed');
    if (s.setupNeeded) { esconderTelas(); document.getElementById('tela-setup').classList.remove('hidden'); return; }
  } catch (e) {
    esconderTelas(); document.getElementById('tela-login').classList.remove('hidden');
    showMsg(erroAmigavel(e)); return;
  }
  esconderTelas(); document.getElementById('tela-login').classList.remove('hidden');
}
async function setup() {
  const senha = document.getElementById('setup-senha').value;
  if (senha.length < 8) { showMsg('A senha do administrador precisa de no mínimo 8 caracteres.'); return; }
  if (!document.getElementById('setup-aceite').checked) {
    showMsg('Marque o aceite dos Termos de Uso e da Política de Privacidade para continuar.'); return;
  }
  const usuariosPadrao = [];
  for (const [perfil, rotulo] of [['PORTARIA', 'portaria'], ['CAIXA', 'caixa'], ['GARCOM', 'garcom']]) {
    if (!document.getElementById('setup-criar-' + rotulo).checked) continue;
    const loginU = document.getElementById('setup-' + rotulo + '-login').value.trim();
    const senhaU = document.getElementById('setup-' + rotulo + '-senha').value;
    if (senhaU.length < 8) { showMsg(`A senha do usuário ${loginU || rotulo} precisa de no mínimo 8 caracteres.`); return; }
    usuariosPadrao.push({ perfil, nome: rotulo[0].toUpperCase() + rotulo.slice(1), login: loginU, senha: senhaU });
  }
  try {
    const j = await api('/api/setup', { method: 'POST', body: JSON.stringify({
      nomeBar: document.getElementById('setup-bar').value.trim() || undefined,
      nome: document.getElementById('setup-nome').value,
      login: document.getElementById('setup-login').value, senha,
      usuariosPadrao,
      cardapioInicial: document.querySelector('input[name="setup-cardapio"]:checked')?.value || 'padrao',
      dadosDemonstracao: document.getElementById('setup-demo').checked,
      aceiteTermos: true,
    }) });
    if (j.codigoRecuperacao) mostrarCodigoRecuperacao(j.codigoRecuperacao, j);
    else { showMsg('Administrador criado! Faça login.', true); boot(); }
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// O código de recuperação aparece UMA vez. Sem ele, se o admin esquecer
// a senha e bloquear a conta, não há como recuperar sem zerar o banco.
function mostrarCodigoRecuperacao(codigo, j = {}) {
  esconderTelas();
  const tela = document.getElementById('tela-setup');
  tela.innerHTML = `<div class="card"><h2>Bar criado!</h2>
    ${j.estabelecimento ? `<p class="u-mb-8"><b>${esc(j.estabelecimento.nome)}</b> está pronto.
      Cardápio público: <a href="${esc(j.estabelecimento.cardapioPath)}" target="_blank" >${esc(j.estabelecimento.cardapioPath)}</a>
      ${j.usuariosCriados?.length ? `<br>Usuários criados: ${j.usuariosCriados.map(esc).join(', ')} (trocam a senha no primeiro acesso).` : ''}</p>` : ''}
    <p class="u-mb-10">Este é o seu <b>código de recuperação</b>. Se um dia você esquecer a senha do admin ou bloquear a conta, é ele que destrava tudo.</p>
    <p class="codigo-recuperacao">${codigo}</p>
    <p class="u-aviso-amarelo">⚠ Anote e guarde em lugar seguro — ele não aparece de novo.</p>
    <button class="wide" data-acao="recarregarPagina">Anotei, ir para o login</button></div>`;
  tela.classList.remove('hidden');
}
// "Esqueci a senha do admin": usa o código de recuperação anotado.
function recuperarForm() {
  abrirModal(`<h3>Recuperar acesso do admin</h3>
    <p class="muted u-mb-10">Digite o login do admin e o código de recuperação que você anotou na primeira abertura. Ele desbloqueia o admin, troca a senha e gera um código novo.</p>
    <label>Login do admin</label><input id="md-rec-login" placeholder="Ex.: admin" autocapitalize="none" autocorrect="off" spellcheck="false">
    <label>Código de recuperação</label><input id="md-rec-codigo" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocorrect="off" spellcheck="false" class="u-maiusculas">
    <label>Nova senha do admin (mín. 8 caracteres)</label><input id="md-rec-senha" type="password" autocomplete="new-password">
    <label>Repita a nova senha</label><input id="md-rec-senha2" type="password" autocomplete="new-password">
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="confirmarRecuperar">Recuperar</button></div>`);
}
async function confirmarRecuperar() {
  const codigo = document.getElementById('md-rec-codigo')?.value || '';
  const nova = document.getElementById('md-rec-senha')?.value || '';
  const nova2 = document.getElementById('md-rec-senha2')?.value || '';
  if (!codigo.trim()) { showMsg('Digite o código de recuperação.'); return; }
  if (nova.length < 8) { showMsg('A nova senha do admin precisa de no mínimo 8 caracteres.'); return; }
  if (nova !== nova2) { showMsg('A nova senha e a repetição não são iguais.'); return; }
  try {
    const loginRec = document.getElementById('md-rec-login')?.value || '';
    const j = await api('/api/recuperar-admin', { method: 'POST', body: JSON.stringify({ login: loginRec, codigo, novaSenha: nova }) });
    abrirModal(`<h3>Acesso recuperado!</h3>
      <p class="u-mb-10">Senha do admin redefinida e conta desbloqueada. Este é o seu <b>novo código de recuperação</b> (o antigo não funciona mais):</p>
      <p class="codigo-recuperacao">${j.novoCodigoRecuperacao}</p>
      <p class="u-aviso-amarelo">⚠ Anote e guarde — ele não aparece de novo.</p>
      <button class="wide" data-acao="fecharModal">Anotei</button>`, { fechavel: false });
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function login() {
  try {
    const j = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: document.getElementById('login-login').value, senha: document.getElementById('login-senha').value }) });
    token = j.token; localStorage.setItem('nox-token', token); entrar(j.usuario);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
let nomeBarAtual = '';
function atualizarQuem() {
  if (!eu) return;
  // Nome + perfil + estabelecimento. Login NÃO entra (longo e quebrava
  // o cabeçalho — ex.: demo.garcom.75bb96ac). Perfil não repete se o
  // nome já o traz (ex.: "Garçom (demonstração)").
  const perfil = rotuloPerfil(eu.perfil);
  const partes = [eu.nome];
  if (!String(eu.nome).toLowerCase().includes(perfil.toLowerCase())) partes.push(perfil);
  if (nomeBarAtual && !String(eu.nome).includes(nomeBarAtual)) partes.push(nomeBarAtual);
  const quem = document.getElementById('quem');
  quem.textContent = partes.join(' • ');
  quem.title = quem.textContent;
  atualizarAlturaHeader();
}
function entrar(u) {
  eu = u;
  resetarDetalhe(); fecharModal(true);
  atualizarQuem();
  esconderTelas(); document.getElementById('tela-app').classList.remove('hidden');
  const tabs = document.getElementById('tabs'); tabs.classList.remove('hidden');
  // Navegação inferior por perfil (ícone + rótulo). A guarda real é no servidor.
  const abas = [['comandas', 'Comandas', '▦']];
  if (u.perfil === 'CAIXA' || u.perfil === 'ADMINISTRADOR') abas.push(['dashboard', 'Painel', '◈']);
  if (u.perfil === 'GARCOM' || u.perfil === 'ADMINISTRADOR') abas.push(['vendas', 'Vendas', '★']);
  if (u.perfil === 'CAIXA' || u.perfil === 'ADMINISTRADOR') { abas.push(['relatorios', 'Relatórios', '▤']); abas.push(['clientes', 'Clientes', '☺']); }
  if (u.perfil === 'ADMINISTRADOR') { abas.push(['produtos', 'Produtos', '⬢']); abas.push(['usuarios', 'Equipe', '⚑']); abas.push(['config', 'Config', '⚙']); abas.push(['auditoria', 'Auditoria', '☰']); }
  abas.push(['ajuda', 'Ajuda', '?']);
  abas.push(['sair', 'Sair', '⎋']);
  tabs.innerHTML = abas.map(([id, nome, ico]) =>
    `<button data-acao="aba" data-id="${id}" id="tab-${id}" aria-label="${nome}"><span class="nav-ico" aria-hidden="true">${ico}</span>${nome}</button>`).join('');
  // Abrir comanda: PORTARIA, CAIXA e ADMIN (a guarda real é no servidor).
  document.getElementById('barra-abrir').style.display =
    (u.perfil === 'PORTARIA' || u.perfil === 'CAIXA' || u.perfil === 'ADMINISTRADOR') ? '' : 'none';
  prepararAbrirComanda();
  aba('comandas');
  if (u.perfil === 'ADMINISTRADOR') checarBannerBackup();
  // FASE 3: guarda quem entrou (p/ abrir offline depois), mostra a
  // fila deste aparelho e tenta enviar o que ficou pendente do turno
  // anterior — só os lançamentos DESTE login (ver fila-offline.js).
  salvarEstadoLocal({});
  atualizarBannerOffline();
  renderFila();
  sincronizarFila('abertura');
  // v3: banner de demonstração, nome do bar no header e atalhos do
  // garçom (favoritos/recentes) — tudo tolerando backend antigo.
  const demoU = demoDoUsuario(u);
  if (demoU) guardarDemo(demoU, u.perfil);
  renderBannerDemo();
  if (navigator.onLine && token) {
    api('/api/estabelecimento').then(j => {
      const est = j.estabelecimento || j;
      if (est && est.nome) { nomeBarAtual = est.nome; atualizarQuem(); }
      if (est && (est.demo || est.demoExpiraEm)) {
        guardarDemo(typeof est.demo === 'object' ? est.demo : { slug: (lerDemoLocal() || {}).slug || est.slug || '', expiraEm: est.demoExpiraEm || null });
        renderBannerDemo();
      }
    }).catch(() => {});
  }
  if ((u.perfil === 'GARCOM' || u.perfil === 'ADMINISTRADOR') && typeof carregarAtalhos === 'function')
    carregarAtalhos();
  // Conta criada pelo admin (ou com senha redefinida): trocar a senha no 1º acesso.
  if (u.trocarSenha && navigator.onLine && !servidorInalcancavel) trocarSenhaForm(true); // offline não trava: troca quando houver rede
  else if (u.perfil === 'GARCOM') setTimeout(() => iniciarTour(false), 700);
}
async function sair() {
  const eraDemo = !!(demoDoUsuario(eu) || lerDemoLocal());
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  token = ''; localStorage.removeItem('nox-token');
  if (eraDemo) { try { localStorage.removeItem(DEMO_LS); } catch {} }
  // A fila NÃO é apagada ao sair: lançamento pendente é venda feita.
  // Ele continua guardado e só é enviado quando o MESMO login entrar
  // de novo neste aparelho. O "quem está logado" do cache offline sai.
  try { const est = lerEstadoLocal(); if (est) { est.eu = null; est.comandas = []; est.produtos = []; localStorage.setItem(ESTADO_LS, JSON.stringify(est)); } } catch {}
  location.reload();
}
// Trocar a própria senha. Se obrigatória (1º acesso), não dá para fechar sem trocar.
function trocarSenhaForm(obrigatoria) {
  const min = eu && eu.perfil === 'ADMINISTRADOR' ? 8 : 4;
  abrirModal(`<h3>${obrigatoria ? 'Troque sua senha para continuar' : 'Trocar minha senha'}</h3>
    ${obrigatoria ? '<p class="muted u-mb-10">O admin criou sua conta com uma senha inicial. Crie uma senha só sua para entrar.</p>' : ''}
    <label>Senha atual</label><input id="md-senha-atual" type="password" autocomplete="current-password">
    <label>Nova senha (mín. ${min} caracteres)</label><input id="md-senha-nova" type="password" autocomplete="new-password">
    <label>Repita a nova senha</label><input id="md-senha-nova2" type="password" autocomplete="new-password">
    <div class="row u-mt-12">${obrigatoria ? '' : '<button class="sec" data-acao="fecharModal">Voltar</button>'}
    <button data-acao="comGuard" data-fn="confirmarTrocaSenha">Trocar senha</button></div>`,
    { fechavel: !obrigatoria });
}
async function confirmarTrocaSenha() {
  const atual = document.getElementById('md-senha-atual')?.value || '';
  const nova = document.getElementById('md-senha-nova')?.value || '';
  const nova2 = document.getElementById('md-senha-nova2')?.value || '';
  const min = eu && eu.perfil === 'ADMINISTRADOR' ? 8 : 4;
  if (nova.length < min) { showMsg(`A nova senha precisa de no mínimo ${min} caracteres.`); return; }
  if (nova !== nova2) { showMsg('A nova senha e a repetição não são iguais.'); return; }
  try { await api('/api/me/senha', { method: 'POST', body: JSON.stringify({ senhaAtual: atual, novaSenha: nova }) }); fecharModal(); showMsg('Senha trocada!', true); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
function aba(id) {
  if (id === 'sair') return sair();
  if (typeof pararCameraQr === 'function') pararCameraQr();
  ['comandas', 'dashboard', 'vendas', 'relatorios', 'clientes', 'produtos', 'usuarios', 'config', 'auditoria', 'ajuda'].forEach(a => {
    document.getElementById('aba-' + a).classList.toggle('hidden', a !== id);
    const t = document.getElementById('tab-' + a);
    if (t) { t.classList.toggle('on', a === id); t.setAttribute('aria-current', a === id ? 'page' : 'false'); }
  });
  if (id === 'comandas') carregar();
  if (id === 'dashboard') carregarDashboard();
  if (id === 'vendas') carregarVendas();
  if (id === 'relatorios') carregarRelatorios();
  if (id === 'clientes') carregarClientes();
  if (id === 'produtos') carregarProdutos();
  if (id === 'usuarios') carregarUsuarios();
  if (id === 'config') carregarConfig();
  if (id === 'auditoria') carregarAuditoria();
  if (id === 'ajuda') carregarAjuda();
  document.getElementById('barra-wrap')?.classList.toggle('hidden', id !== 'comandas');
  medirBarraDepois();
  document.getElementById('tab-' + id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  window.scrollTo({ top: 0 });
}
// ================= FILA OFFLINE DE LANÇAMENTOS (FASE 3) =================
// Lançar sem rede não perde a venda: o lançamento entra numa fila
// persistente NESTE aparelho (IndexedDB; localStorage só se o
// navegador não tiver IndexedDB) com chave de idempotência UUID. Ao
// voltar a rede (evento online, abertura do app ou botão "tentar
// agora"), a fila é enviada EM ORDEM, um a um, com a mesma chave — o
// servidor deduplica, então reenvio nunca duplica item nem estoque.
// Recusa de negócio (comanda fechada/juntada, produto inativo, sem
// estoque, permissão) marca o item como FALHA visível com o motivo:
// nunca some sozinho; o usuário tenta de novo ou descarta na mão.
// Cada lançamento guarda o login de quem lançou e SÓ sincroniza com
// esse mesmo login logado — outro usuário no mesmo aparelho não envia
// lançamento alheio (comissão/autoria seriam erradas). A lógica pura
// (ordem, dedupe local, classificação de erro) vive em
// /fila-offline.js e é testada em Node (test-fase3.js).
const FILA_LS = 'nox-fila-lancamentos';
function idbAbrir() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('sem IndexedDB'));
    const rq = indexedDB.open('nox-aurea', 1);
    // Outra aba com versao antiga pode bloquear a abertura para
    // sempre: timeout + onblocked caem para o localStorage.
    const timer = setTimeout(() => reject(new Error('IndexedDB demorou demais')), 3000);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('fila', { keyPath: 'chave' }); };
    rq.onsuccess = () => { clearTimeout(timer); resolve(rq.result); };
    rq.onerror = () => { clearTimeout(timer); reject(rq.error); };
    rq.onblocked = () => { clearTimeout(timer); reject(new Error('IndexedDB bloqueado por outra aba')); };
  });
}
const filaRemovidas = new Set(); // chaves removidas NESTA aba (merge nao ressuscita)
let filaPersistindo = Promise.resolve();
function filaPersistirTudo() {
  // Serializa as gravacoes e faz MERGE com o que outra aba/instancia
  // gravou: item enfileirado na outra aba nao some porque esta aba
  // persistiu uma copia velha. Remocoes desta aba (filaRemovidas)
  // nao ressuscitam.
  filaPersistindo = filaPersistindo.then(async () => {
    try {
      const db = await idbAbrir();
      const existentes = await new Promise((resolve, reject) => {
        const rq = db.transaction('fila').objectStore('fila').getAll();
        rq.onsuccess = () => resolve(rq.result || []); rq.onerror = () => reject(rq.error);
      });
      const minhasChaves = new Set(filaCache.map(l => l.chave));
      const deOutraAba = existentes.filter(l => l && l.chave
        && !minhasChaves.has(l.chave) && !filaRemovidas.has(l.chave));
      if (deOutraAba.length && window.FilaOffline)
        filaCache = FilaOffline.ordenar([...filaCache, ...deOutraAba]);
      await new Promise((resolve, reject) => {
        const tx = db.transaction('fila', 'readwrite');
        const st = tx.objectStore('fila');
        st.clear();
        for (const l of filaCache) st.put(l);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
      db.close();
      try { localStorage.removeItem(FILA_LS); } catch {}
    } catch {
      try { localStorage.setItem(FILA_LS, JSON.stringify(filaCache)); } catch {}
    }
  });
  return filaPersistindo;
}
async function filaCarregar() {
  let doIdb = [], doLs = [];
  try {
    const db = await idbAbrir();
    doIdb = await new Promise((resolve, reject) => {
      const rq = db.transaction('fila').objectStore('fila').getAll();
      rq.onsuccess = () => resolve(rq.result || []); rq.onerror = () => reject(rq.error);
    });
    db.close();
  } catch { /* sem IndexedDB: usa o localStorage abaixo */ }
  try { doLs = JSON.parse(localStorage.getItem(FILA_LS) || '[]'); } catch { doLs = []; }
  const porChave = new Map();
  for (const l of [...doLs, ...doIdb]) if (l && l.chave) porChave.set(l.chave, l); // IndexedDB vence
  filaCache = window.FilaOffline ? FilaOffline.ordenar([...porChave.values()]) : [...porChave.values()];
  renderFila();
  atualizarBannerOffline();
}
const filaPronta = filaCarregar();
async function enfileirarLancamento(pendente) {
  await filaPronta;
  if (!window.FilaOffline) {
    // fila-offline.js nao carregou: guarda cru no localStorage para
    // a venda nao se perder; na proxima abertura com o script, entra.
    try {
      const atual = JSON.parse(localStorage.getItem(FILA_LS) || '[]');
      if (!atual.some(l => l.chave === pendente.chave)) atual.push(pendente);
      localStorage.setItem(FILA_LS, JSON.stringify(atual));
    } catch {}
    filaCache = [...filaCache, pendente];
    return true;
  }
  const r = FilaOffline.enfileirar(filaCache, pendente);
  filaCache = r.fila;
  await filaPersistirTudo();
  renderFila(); atualizarBannerOffline();
  return r.adicionado;
}
function horaCurta(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
function renderFila() {
  atualizarStatusConexao();
  const el = document.getElementById('fila-offline');
  if (!el) return;
  if (!eu || !window.FilaOffline) { el.innerHTML = ''; return; }
  const minhas = FilaOffline.doUsuario(filaCache, eu.login);
  const outros = FilaOffline.deOutros(filaCache, eu.login);
  if (!minhas.length && !outros.length) { el.innerHTML = ''; return; }
  const aguardando = minhas.filter(l => l.status === 'AGUARDANDO').length;
  const falhas = minhas.filter(l => l.status === 'FALHA').length;
  el.innerHTML = `<div class="card"><h2>📥 Lançamentos pendentes neste aparelho (${minhas.length})</h2>
    ${minhas.length ? `<p class="muted u-mb-8">${aguardando} aguardando envio${falhas ? ` • <span class="fila-falha">${falhas} com falha — confira o motivo</span>` : ''}. Enviados na ordem, sem duplicar, quando houver conexão.</p>` : ''}
    ${minhas.map(l => {
      const chaveSegura = /^[A-Za-z0-9_-]+$/.test(l.chave) ? l.chave : '';
      return `<div class="item"><span>${l.qtd}x ${esc(l.produtoNome)}${l.opcao ? ' (' + esc(l.opcao) + ')' : ''} → comanda #${l.comandaNumero}
        <small>${horaCurta(l.criadoEm)}${l.obs ? ' • ' + esc(l.obs) : ''}</small><br>
        ${l.status === 'FALHA'
          ? `<span class="badge red">FALHOU</span> <span class="fila-falha">${esc(l.erro || 'Recusado pelo servidor.')}</span>`
          : '<span class="badge">AGUARDANDO ENVIO</span>'}</span>
        ${l.status === 'FALHA' && chaveSegura ? `<span class="fila-acoes">
          <button type="button" class="sec" data-acao="retentarFalha" data-chave="${chaveSegura}">Tentar de novo</button>
          <button type="button" class="danger" data-acao="descartarFalhaForm" data-chave="${chaveSegura}">Descartar</button></span>` : ''}
      </div>`;
    }).join('')}
    ${aguardando ? `<button type="button" class="wide sec" data-acao="sincronizarFila" data-motivo="botao">↻ Tentar enviar agora</button>` : ''}
    ${outros.length ? `<p class="muted u-mt-8">Há ${outros.length} lançamento(s) pendente(s) de outro usuário neste aparelho. Eles só são enviados quando esse usuário entrar de novo aqui — nunca como se fossem seus.</p>` : ''}
  </div>`;
}
async function retentarFalha(chave) {
  filaCache = FilaOffline.marcarAguardando(filaCache, chave);
  await filaPersistirTudo();
  renderFila(); atualizarBannerOffline();
  sincronizarFila('retentar');
}
function descartarFalhaForm(chave) {
  const l = filaCache.find(x => x.chave === chave);
  if (!l) return;
  abrirModal(`<h3>Descartar lançamento com falha?</h3>
    <p class="u-mb-10">${l.qtd}x ${esc(l.produtoNome)}${l.opcao ? ' (' + esc(l.opcao) + ')' : ''} para a comanda #${l.comandaNumero} <b>não foi lançado</b> no servidor (${esc(l.erro || 'recusado')}). Descartar apaga esse registro deste aparelho — a venda não entra no sistema.</p>
    <div class="row"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button class="danger" data-acao="confirmarDescartarFalha" data-chave="${chave}">Descartar mesmo assim</button></div>`);
}
async function confirmarDescartarFalha(chave) {
  filaCache = FilaOffline.removerDaFila(filaCache, chave);
  filaRemovidas.add(chave);
  await filaPersistirTudo();
  fecharModal(); renderFila(); atualizarBannerOffline();
  showMsg('Lançamento com falha descartado deste aparelho.', true);
}
// Envia a fila EM ORDEM, um a um. Sucesso remove; falha de negócio
// marca FALHA visível e segue para o próximo; sem rede/sessão/5xx
// para e mantém o resto aguardando (tentar depois não duplica, pela
// chave de idempotência).
let filaRetryTimer = null;
let filaRetryEsperaMs = 15000;
function agendarRetryFila() {
  // Servidor fora com Wi-Fi ligado nao dispara evento 'online':
  // tenta de novo sozinho com espera crescente (15s -> 30s -> 60s).
  clearTimeout(filaRetryTimer);
  if (!eu || !token) return;
  const aguardando = window.FilaOffline
    ? FilaOffline.doUsuario(filaCache, eu.login).some(l => l.status === 'AGUARDANDO') : false;
  if (!aguardando) { filaRetryEsperaMs = 15000; return; }
  filaRetryTimer = setTimeout(() => sincronizarFila('retry'), filaRetryEsperaMs);
  filaRetryEsperaMs = Math.min(60000, filaRetryEsperaMs * 2);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sincronizarFila('visibilidade');
});
async function sincronizarFila(_motivo) {
  if (!window.FilaOffline || sincronizandoFila || !eu || !token) return;
  sincronizandoFila = true; // SINCRONO, antes de qualquer await (corrida)
  try {
  await filaPronta;
  if (!eu || !token) return;
  const loginInicio = eu.login;
  if (!FilaOffline.proximoParaEnviar(filaCache, loginInicio)) { renderFila(); return; }
  if (!navigator.onLine) { atualizarBannerOffline(); renderFila(); agendarRetryFila(); return; }
  let enviados = 0, falhasNovas = 0;
  try {
    for (;;) {
      if (!eu || eu.login !== loginInicio) break; // trocou de usuário no meio: para
      const l = FilaOffline.proximoParaEnviar(filaCache, loginInicio);
      if (!l) break;
      try {
        await api(`/api/comandas/${l.comandaNumero}/itens`, {
          method: 'POST', timeoutMs: 12000,
          body: JSON.stringify({ produtoId: l.produtoId, qtd: l.qtd, obs: l.obs || '', opcao: l.opcao || undefined, chaveIdempotencia: l.chave, ...(l.rodadaId ? { rodadaId: l.rodadaId } : {}) }),
        });
        filaCache = FilaOffline.removerDaFila(filaCache, l.chave);
        filaRemovidas.add(l.chave);
        enviados++;
      } catch (e) {
        const classe = FilaOffline.classificarErroEnvio(e);
        if (classe === 'NEGOCIO') {
          filaCache = FilaOffline.marcarFalha(filaCache, l.chave, e.message);
          falhasNovas++;
        } else {
          filaCache = FilaOffline.registrarTentativaSemRede(filaCache, l.chave);
          break; // sem rede / sessão expirada / servidor com erro: espera
        }
      }
      await filaPersistirTudo();
      renderFila(); atualizarBannerOffline();
    }
  } finally {
    await filaPersistirTudo();
    renderFila(); atualizarBannerOffline();
  }
  if (enviados) {
    showMsg(`✓ ${enviados} lançamento(s) pendente(s) enviado(s) e confirmado(s)!`, true);
    if (typeof carregar === 'function') carregar();
    const det = document.getElementById('detalhe');
    const naComanda = comandaAtual && det && !det.classList.contains('hidden')
      && !document.getElementById('aba-comandas')?.classList.contains('hidden');
    if (naComanda && typeof verComanda === 'function')
      verComanda(comandaAtual.numero, false);
  }
  if (falhasNovas)
    showMsg(`⚠ ${falhasNovas} lançamento(s) pendente(s) foram recusados pelo servidor. Veja o motivo na lista de pendências — nada foi perdido sem aviso.`);
  if (enviados) filaRetryEsperaMs = 15000;
  agendarRetryFila();
  } finally {
    sincronizandoFila = false;
  }
}
window.addEventListener('online', () => { atualizarBannerOffline(); sincronizarFila('online'); });
window.addEventListener('offline', () => { atualizarBannerOffline(); renderFila(); });

// ---- Modal genérico (substitui os prompt() feios do celular) ----
// opcoes.fechavel=false: toque fora e Escape NAO fecham (troca de
// senha obrigatoria, codigo de recuperacao que so aparece uma vez).
// opcoes.classe/classeWrap: variante visual (ex.: leitor de QR
// imersivo em tela cheia, v3.4.0); limpas ao fechar para o próximo
// modal voltar ao padrão. opcoes.rotulo vira aria-label do diálogo.
let modalFechavel = true;
let modalFocoAnterior = null;
function abrirModal(html, opcoes = {}) {
  const modal = document.getElementById('modal');
  const wrap = document.getElementById('modal-wrap');
  modalFechavel = opcoes.fechavel !== false;
  modalFocoAnterior = document.activeElement;
  modal.className = opcoes.classe || '';
  wrap.className = opcoes.classeWrap || '';
  if (opcoes.rotulo) modal.setAttribute('aria-label', opcoes.rotulo);
  else modal.removeAttribute('aria-label');
  modal.innerHTML = html;
  wrap.classList.remove('hidden');
  associarRotulos(modal);
  const campo = modal.querySelector('input:not([type="checkbox"]):not([type="file"]), select, textarea');
  if (campo && window.matchMedia('(pointer:fine)').matches) campo.focus();
}
function fecharModal(forcar) {
  if (!modalFechavel && !forcar) return;
  if (typeof pararCameraQr === 'function') pararCameraQr(); // câmera do QR nunca fica ligada
  modalFechavel = true;
  const modal = document.getElementById('modal');
  const wrap = document.getElementById('modal-wrap');
  wrap.classList.add('hidden');
  modal.className = '';
  wrap.className = 'hidden';
  modal.removeAttribute('aria-label');
  if (modalFocoAnterior && document.contains(modalFocoAnterior)) {
    try { modalFocoAnterior.focus(); } catch {}
  }
  modalFocoAnterior = null;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('modal-wrap').classList.contains('hidden'))
    fecharModal();
});
// Rotulos associados aos campos (leitor de tela + tocar no rotulo
// foca o campo). Roda no boot e sempre que um modal abre.
let rotuloSeq = 0;
function associarRotulos(raiz) {
  (raiz || document).querySelectorAll('label:not([for])').forEach(label => {
    if (label.querySelector('input, select, textarea')) return; // checkbox ja envolve
    let el = label.nextElementSibling;
    while (el && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el = el.nextElementSibling;
    if (!el) return;
    if (!el.id) el.id = 'campo-' + (++rotuloSeq);
    label.setAttribute('for', el.id);
  });
}
// ---- parte 2 (antes: segundo <script> inline) ----
let produtosCache = [];
let comandasCache = []; // últimas comandas abertas conhecidas (p/ abrir e lançar offline)
function tempoAberta(abertura) {
  const inicio = new Date(String(abertura || '').replace(' ', 'T') + 'Z').getTime();
  if (!inicio) return { texto: '', classe: '' };
  const min = Math.max(0, Math.floor((Date.now() - inicio) / 60000));
  const texto = min < 60 ? min + ' min' : Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0');
  // Cor por tempo: verde <1h, amarelo 1-3h, vermelho >3h.
  const classe = min >= 180 ? ' tempo-vermelho' : min >= 60 ? ' tempo-amarelo' : '';
  return { texto, classe };
}
async function carregar() {
  const listaEl = document.getElementById('lista-comandas');
  if (listaEl && !listaEl.innerHTML.trim())
    listaEl.innerHTML = '<div class="skeleton" aria-hidden="true"></div><div class="skeleton" aria-hidden="true"></div>';
  let produtosNovos = null;
  try {
    produtosNovos = await api('/api/produtos');
    const lista = await api('/api/comandas?status=ABERTA');
    produtosCache = produtosNovos;
    comandasCache = lista;
    salvarEstadoLocal({ produtos: produtosCache, comandas: lista }); // último estado conhecido (offline)
    renderListaComandas(lista);
  } catch (e) {
    // Sem rede: mostra o último estado conhecido deste aparelho
    // (banner offline avisa). Dá para abrir a comanda e lançar —
    // o lançamento vai para a fila e é enviado ao reconectar.
    const est = lerEstadoLocal();
    if (e.rede && est && (!est.donoLogin || !eu || est.donoLogin === eu.login)
        && (Array.isArray(est.comandas) || Array.isArray(est.produtos))) {
      produtosCache = produtosNovos || est.produtos || produtosCache;
      comandasCache = est.comandas || [];
      renderListaComandas(comandasCache);
      atualizarBannerOffline();
    } else showMsg(erroAmigavel(e));
  }
}
let buscaComandaTermo = ''; // termo da barra de busca do mapa (número ou nome)
function renderListaComandas(lista) {
    const filtrada = window.BuscaComanda
      ? BuscaComanda.filtrarComandas(lista, buscaComandaTermo) : lista;
    const buscando = buscaComandaTermo.trim() !== '';
    document.getElementById('lista-comandas').innerHTML = filtrada.length
      ? '<div class="sec-titulo">Mapa de comandas abertas (' + filtrada.length
        + (buscando ? ' de ' + lista.length : '') + ')</div><div class="mapa">' + filtrada.map(c => {
        const t = tempoAberta(c.abertura);
        const nItens = c.itens.filter(i => i.status === 'ATIVO').length;
        return `
      <div class="card comanda${t.classe}" role="button" tabindex="0" aria-label="Abrir comanda ${c.numero}, ${esc(c.tipo)} ${esc(c.cliente)}, total ${R$(c.subtotalRestanteCentavos)}"
        data-acao="verComanda" data-acao-keydown="verComandaSeTecla" data-num="${c.numero}">
        <strong>#${c.numero} [${esc(c.tipo)}] ${esc(c.cliente)}</strong>
        <span class="badge" title="Responsável: ${esc(c.responsavelNome || c.responsavel)}">${esc(c.responsavelNome || c.responsavel)}</span>
        <span class="tempo">⏱ ${t.texto}</span><br>
        <span class="muted">${nItens} ${nItens === 1 ? 'item' : 'itens'}</span>
        <span class="total dinheiro">${R$(c.subtotalRestanteCentavos)}</span>
      </div>`;
      }).join('') + '</div>'
      : buscando
        ? '<div class="vazio"><b>Nenhuma comanda aberta com “' + esc(buscaComandaTermo.trim()) + '”</b>'
          + 'Confira o número/nome ou limpe a busca para ver todas. Se a comanda já foi fechada, '
          + 'digite o número e toque em Abrir para consultar.</div>'
        : '<div class="vazio"><b>Nenhuma comanda aberta</b>Quando a portaria abrir uma comanda, ela aparece aqui no mapa.</div>';
    // Grade de mesas da abertura rápida reflete as ocupadas.
    if (typeof renderAbrirComanda === 'function') renderAbrirComanda();
}
// ================= BUSCA DE COMANDA (número / nome / QR) =================
// Barra fixa no topo do mapa: texto filtra a lista na hora; número +
// Enter/botão Abrir consulta o servidor (GET /api/comandas/:numero),
// que decide permissão e isolamento — comanda de outro bar responde
// "não encontrada", sem vazar nada. QR usa BarcodeDetector nativo.
function buscaComandaInput(valor) {
  buscaComandaTermo = valor;
  renderListaComandas(comandasCache);
}
function buscaComandaTecla(evento) {
  if (evento.key === 'Enter') { evento.preventDefault(); abrirComandaBuscada(); }
}
function abrirComandaBuscada() {
  const campo = document.getElementById('busca-comanda');
  const termo = (campo ? campo.value : buscaComandaTermo).trim();
  const numero = window.BuscaComanda ? BuscaComanda.extrairNumeroComanda(termo) : null;
  if (!numero) {
    showMsg(termo
      ? 'Para abrir direto, digite só o número da comanda (ex.: 12). Nome filtra a lista abaixo.'
      : 'Digite o número da comanda para abrir, ou o nome para filtrar a lista.');
    campo?.focus();
    return;
  }
  verComanda(numero);
}
// ---- Leitor de QR (câmera traseira + BarcodeDetector, sem biblioteca) ----
// v3.3.1: erro de câmera vira explicação acionável (não genérica), com
// "Tentar de novo" e fallback "Fotografar o QR" (input capture), que
// funciona mesmo onde o vídeo ao vivo é bloqueado.
// v3.4.0: refinamento visual — glifo de QR desenhado em SVG (nada de
// emoji), leitura imersiva em tela cheia com moldura dourada e
// varredura suave, ações em pílulas de vidro. Só design: a lógica de
// leitura, permissão e fallback é exatamente a mesma.
const QR_GLIFO = `<svg class="qr-glifo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 7h.01M17 7h.01M7 17h.01" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M14 14h2.4v2.4H14zM18.2 17.8H20V20h-1.8zM14 18.6h1.8V20H14z" fill="currentColor"/></svg>`;
// "Fotografar" mantém glifo de câmera (desenhado, sem emoji): a ação
// é tirar foto, e o desenho diferente separa as duas ações de relance.
const CAMERA_GLIFO = `<svg class="qr-glifo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.6-2.2a1 1 0 0 1 .8-.4h4.2a1 1 0 0 1 .8.4L16.5 7h2A1.5 1.5 0 0 1 20 8.5v8A1.5 1.5 0 0 1 18.5 18h-13A1.5 1.5 0 0 1 4 16.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12.4" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;
let qrStream = null;
let qrTimer = null;
function pararCameraQr() {
  if (qrTimer) { clearInterval(qrTimer); qrTimer = null; }
  if (qrStream) { qrStream.getTracks().forEach(t => t.stop()); qrStream = null; }
}
function qrBotaoFoto(classeExtra = '') {
  // Label estilizado como botão + input escondido: no Android abre a
  // câmera de foto; em aparelho sem câmera, o seletor de imagem. O
  // input fica focável (não display:none) para teclado/leitor de tela,
  // com o anel de foco desenhado no label via :focus-within.
  return `<label class="qr-foto-rotulo ${classeExtra}">${CAMERA_GLIFO}<span>Fotografar o QR</span>
    <input type="file" accept="image/*" capture="environment" class="qr-foto-input"
      data-acao-change="fotoQrComanda" aria-label="Fotografar o QR da comanda"></label>`;
}
function qrErroModal(titulo, passos, opcoes = {}) {
  pararCameraQr();
  const lista = (passos || []).map(p => `<li>${p}</li>`).join('');
  abrirModal(`<div class="qr-erro-icone" aria-hidden="true">${QR_GLIFO}</div>
    <h3 class="qr-erro-titulo">${titulo}</h3>
    ${lista ? `<ol class="qr-passos">${lista}</ol>` : ''}
    <div class="qr-erro-acoes">
    ${opcoes.tentar ? '<button type="button" class="wide qr-btn-ouro" data-acao="escanearQrComanda">Tentar de novo</button>' : ''}
    ${opcoes.fotografar ? qrBotaoFoto('qr-foto-larga') : ''}
    <button type="button" class="wide sec qr-btn-vidro" data-acao="cancelarQrComanda">Digitar o número</button>
    </div>`, { classe: 'qr-erro', classeWrap: 'qr-erro-wrap', rotulo: titulo });
}
async function obterDetectorQr() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formatos = await BarcodeDetector.getSupportedFormats();
    if (!formatos.includes('qr_code')) return null;
    return new BarcodeDetector({ formats: ['qr_code'] });
  } catch { return null; }
}
function qrTextoLido(texto) {
  const numero = window.BuscaComanda
    ? BuscaComanda.extrairNumeroComanda(texto) : null;
  pararCameraQr();
  fecharModal(true);
  if (numero) { vibrar(); verComanda(numero); }
  else {
    showMsg('QR lido, mas sem número de comanda reconhecível. Digite o número na barra de busca.');
    document.getElementById('busca-comanda')?.focus();
  }
}
async function escanearQrComanda() {
  pararCameraQr();
  const detector = await obterDetectorQr();
  if (!detector) {
    // Sem leitor nativo nem a foto decodifica: honesto + campo manual.
    qrErroModal('Este navegador não lê QR code', [
      'O leitor de QR nativo (BarcodeDetector) não existe neste navegador/aparelho — nem a foto do QR dá para decodificar aqui.',
      'Use o Chrome atualizado no Android, ou digite o número da comanda na barra de busca.',
    ]);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    qrErroModal('Câmera ao vivo indisponível aqui', [
      'Este navegador não libera vídeo da câmera para a página.',
      'Fotografe o QR abaixo que eu leio da foto, ou digite o número da comanda.',
    ], { fotografar: true });
    return;
  }
  abrirModal(`<div class="qr-palco">
    <video id="qr-video" class="qr-video" playsinline muted
      aria-label="Imagem da câmera para leitura do QR code"></video>
    <div class="qr-veu" aria-hidden="true"></div>
    <div class="qr-topo">
      <div class="qr-topo-texto">
        <p class="qr-selo">NOX ◆ ÁUREA</p>
        <h3 class="qr-titulo">Aponte para o QR da comanda</h3>
      </div>
      <button type="button" class="qr-fechar" data-acao="cancelarQrComanda"
        aria-label="Fechar o leitor de QR"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
    </div>
    <div class="qr-moldura" aria-hidden="true">
      <span class="qr-canto qr-canto-tl"></span><span class="qr-canto qr-canto-tr"></span>
      <span class="qr-canto qr-canto-bl"></span><span class="qr-canto qr-canto-br"></span>
      <span class="qr-varredura"></span>
    </div>
    <p class="qr-dica">Enquadre o código dentro da moldura dourada</p>
    <div class="qr-acoes">
      ${qrBotaoFoto('qr-pilula')}
      <button type="button" class="qr-pilula qr-pilula-btn" data-acao="cancelarQrComanda">Digitar o número</button>
    </div>
  </div>`, { classe: 'qr-leitor', classeWrap: 'qr-leitor-wrap', rotulo: 'Leitor de QR code da comanda' });
  if (window.matchMedia('(pointer:fine)').matches)
    document.querySelector('.qr-fechar')?.focus();
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' }, audio: false,
    });
  } catch (e) {
    const info = window.BuscaComanda
      ? BuscaComanda.mensagemErroCamera(e && e.name)
      : { titulo: 'Não consegui ligar a câmera', passos: [] };
    qrErroModal(info.titulo, info.passos, { tentar: true, fotografar: true });
    return;
  }
  const video = document.getElementById('qr-video');
  if (!video) { pararCameraQr(); return; } // modal fechado no meio
  video.srcObject = qrStream;
  try { await video.play(); } catch { /* detect() ainda pode ler o frame */ }
  let lendo = false;
  qrTimer = setInterval(async () => {
    if (lendo || !qrStream) return;
    lendo = true;
    try {
      const codigos = await detector.detect(video);
      const texto = codigos && codigos[0] && codigos[0].rawValue;
      if (texto) qrTextoLido(texto);
    } catch { /* frame ainda não pronto: tenta no próximo ciclo */ }
    lendo = false;
  }, 250);
}
// Fallback: foto do QR (câmera de foto do aparelho) decodificada aqui.
async function fotoQrComanda(el) {
  const arquivo = el && el.files && el.files[0];
  if (el) el.value = ''; // permite fotografar de novo o mesmo arquivo
  if (!arquivo) return;
  pararCameraQr();
  const detector = await obterDetectorQr();
  if (!detector) {
    qrErroModal('Este navegador não lê QR code', [
      'Sem o leitor nativo (BarcodeDetector) não dá para decodificar nem a foto.',
      'Digite o número da comanda na barra de busca.',
    ]);
    return;
  }
  let bitmap = null;
  let url = null;
  try {
    let fonte;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(arquivo);
      fonte = bitmap;
    } else {
      url = URL.createObjectURL(arquivo);
      fonte = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    }
    const codigos = await detector.detect(fonte);
    const texto = codigos && codigos[0] && codigos[0].rawValue;
    if (texto) { qrTextoLido(texto); return; }
    qrErroModal('Não achei QR nessa foto', [
      'Fotografe de novo, com o QR inteiro no quadro, sem reflexo e sem tremer.',
      'Ou digite o número da comanda na barra de busca.',
    ], { tentar: true, fotografar: true });
  } catch {
    qrErroModal('Não consegui ler essa foto', [
      'Tente fotografar de novo, mais de perto e com boa luz.',
      'Ou digite o número da comanda na barra de busca.',
    ], { tentar: true, fotografar: true });
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
    if (url) URL.revokeObjectURL(url);
  }
}
function cancelarQrComanda() {
  pararCameraQr();
  fecharModal(true);
  document.getElementById('busca-comanda')?.focus();
}
// ================= ABRIR COMANDA RÁPIDO (portaria/caixa/admin) =================
// Tipo em chips grandes (último tipo lembrado neste aparelho), grade
// de números 1–20 para mesa/quarto (ocupados marcados), nome opcional.
let abTipo = 'MESA';
try { const t = localStorage.getItem('nox-ab-tipo'); if (['MESA', 'QUARTO', 'BALCAO', 'CLIENTE'].includes(t)) abTipo = t; } catch {}
let abNumero = null;
function prepararAbrirComanda() { renderAbrirComanda(); }
function renderAbrirComanda() {
  const wrap = document.getElementById('ab-tipos');
  if (!wrap) return;
  wrap.querySelectorAll('[data-tipo]').forEach(b => {
    b.classList.toggle('on', b.dataset.tipo === abTipo);
    b.setAttribute('aria-pressed', b.dataset.tipo === abTipo);
  });
  const comNumero = abTipo === 'MESA' || abTipo === 'QUARTO';
  document.getElementById('ab-mesas-wrap')?.classList.toggle('hidden', !comNumero);
  const rotulo = document.getElementById('ab-mesas-rotulo');
  if (rotulo) rotulo.textContent = abTipo === 'QUARTO' ? 'Toque no número do quarto' : 'Toque no número da mesa';
  const grade = document.getElementById('ab-mesas');
  if (!grade || !comNumero) return;
  const prefixo = abTipo === 'QUARTO' ? 'Quarto' : 'Mesa';
  const ocupados = new Set(comandasCache
    .filter(c => c.tipo === abTipo)
    .map(c => { const m = String(c.cliente || '').trim().match(new RegExp('^(?:' + prefixo + '\\s*)?(\\d+)$', 'i')); return m ? Number(m[1]) : null; })
    .filter(n => n !== null));
  grade.innerHTML = Array.from({ length: 20 }, (_, i) => i + 1).map(n =>
    `<button type="button" class="${abNumero === n ? 'on' : ''}${ocupados.has(n) ? ' ocupada' : ''}"
      aria-label="${prefixo} ${n}${ocupados.has(n) ? ' (já tem comanda aberta)' : ''}" aria-pressed="${abNumero === n}"
      data-acao="escolherNumeroAbrir" data-n="${n}">${n}</button>`).join('');
}
function escolherTipoAbrir(tipo) {
  abTipo = tipo; abNumero = null;
  try { localStorage.setItem('nox-ab-tipo', tipo); } catch {}
  renderAbrirComanda();
}
function escolherNumeroAbrir(n) {
  abNumero = n;
  const prefixo = abTipo === 'QUARTO' ? 'Quarto' : 'Mesa';
  document.getElementById('ab-cliente').value = prefixo + ' ' + n;
  renderAbrirComanda();
  vibrar(20);
}
function abrirComandaForm() {
  const form = document.getElementById('form-abrir');
  form.classList.toggle('hidden');
  if (!form.classList.contains('hidden')) { renderAbrirComanda(); form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
}
async function abrirComanda() {
  try {
    const c = await api('/api/comandas', { method: 'POST', body: JSON.stringify({
      tipo: abTipo,
      cliente: document.getElementById('ab-cliente').value.trim(),
      obs: document.getElementById('ab-obs').value.trim(),
    }) });
    showMsg('Comanda #' + c.numero + ' aberta!', true);
    vibrar();
    document.getElementById('form-abrir').classList.add('hidden');
    document.getElementById('ab-cliente').value = '';
    document.getElementById('ab-obs').value = '';
    abNumero = null;
    await carregar();
    verComanda(c.numero);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
let comandaAtual = null; // última comanda aberta no detalhe (p/ fechamento/impressão)
let clientesCache = [];
let comandasRecentes = []; // números visitados nesta sessão (troca rápida)
let verComandaSeq = 0;
async function verComanda(num, rolar = true) {
  num = Number(num);
  const seq = ++verComandaSeq; // resposta velha nao sobrescreve a tela
  comandasRecentes = [num, ...comandasRecentes.filter(n => n !== num)].slice(0, 8);
  // Trocar de comanda = rodada nova e seleção limpa (categoria e
  // busca do lançador ficam, para continuar lançando a mesma classe).
  if (typeof lancComandaNumero !== 'undefined' && lancComandaNumero !== num) {
    lancComandaNumero = num;
    lancRodadaId = window.FilaOffline ? FilaOffline.gerarChaveIdempotencia() : null;
    lancSel = null; lancOpcao = ''; lancQtd = 1;
    ultimaRodada = null;
  }
  try {
    const c = await api('/api/comandas/' + num);
    if (seq !== verComandaSeq) return; // usuario ja foi para outra comanda
    // Atualiza o último estado conhecido (abrir/lançar offline depois).
    comandasCache = comandasCache.some(x => x.numero === c.numero)
      ? comandasCache.map(x => (x.numero === c.numero ? c : x)) : [...comandasCache, c];
    salvarEstadoLocal({ comandas: comandasCache });
    renderDetalhe(c, rolar);
  } catch (e) {
    if (seq !== verComandaSeq) return;
    const conhecida = comandasCache.find(x => x.numero === Number(num))
      || (lerEstadoLocal()?.comandas || []).find(x => x.numero === Number(num));
    if (e.rede && conhecida) {
      renderDetalhe(conhecida, rolar);
      showMsg(`Sem conexão: comanda #${num} no último estado conhecido. Lançar aqui guarda na fila deste aparelho.`);
    } else showMsg(erroAmigavel(e));
  }
}
function fecharDetalhe() {
  lancSel = null; lancOpcao = ''; lancQtd = 1; // selecao nao sobrevive ao voltar
  document.documentElement.style.setProperty('--barra-h', '0px');
  document.getElementById('detalhe').classList.add('hidden');
  document.getElementById('detalhe').innerHTML = '';
  comandaAtual = null;
  document.getElementById('lista-comandas')?.scrollIntoView({ behavior: 'smooth' });
}
function renderDetalhe(c, rolar = true) {
    const num = c.numero;
    // Re-render da MESMA comanda (lancar/desfazer/sincronizar) nao
    // apaga o que o caixa ja digitou/marcou.
    const preservar = (comandaAtual && comandaAtual.numero === num) ? {
      marcados: itensMarcados(),
      fecharAberto: !document.getElementById('form-fechar')?.classList.contains('hidden')
        && !!document.getElementById('form-fechar'),
      taxa: document.getElementById('fc-taxa-pct')?.value,
      desc: document.getElementById('fc-desc')?.value,
      pessoas: document.getElementById('fc-pessoas')?.value,
      modo: document.getElementById('fc-modo')?.value,
      forma: document.getElementById('fc-forma')?.value,
      recebido: document.getElementById('fc-recebido')?.value,
      cliente: document.getElementById('fc-cliente')?.value,
      parcelas: [...document.querySelectorAll('.fc-parcela')].map(div => ({
        forma: div.querySelector('.fc-parcela-forma')?.value,
        valor: div.querySelector('.fc-parcela-valor')?.value,
        recebido: div.querySelector('.fc-parcela-recebido')?.value,
      })),
    } : null;
    comandaAtual = c;
    if (!produtosCache.length) { const est = lerEstadoLocal(); if (est && est.produtos) produtosCache = est.produtos; }
    // Botões por perfil (a guarda real é no servidor; aqui é só esconder):
    // fechar/cancelar/transferir: só CAIXA e ADMIN. Lançar: só GARCOM e ADMIN.
    // PORTARIA não lança, não cancela, não fecha e não transfere.
    const podeFechar = eu.perfil === 'CAIXA' || eu.perfil === 'ADMINISTRADOR',
          podeCancelar = podeFechar, podeTransferir = podeFechar,
          podeLancar = eu.perfil === 'GARCOM' || eu.perfil === 'ADMINISTRADOR';
    const itensAtivos = c.itens.filter(i => i.status === 'ATIVO');
    const taxaPadrao = c.configEfetiva?.taxaServicoPadraoPercentual ?? 10;
    const tempo = tempoAberta(c.abertura);
    const detalhe = document.getElementById('detalhe');
    detalhe.classList.remove('hidden');
    // Cabeçalho FIXO da comanda (número, tipo/cliente, total parcial,
    // tempo aberta) + lançador logo abaixo p/ quem lança; itens e
    // fechamento depois. Quem fecha (caixa) vê itens primeiro.
    detalhe.innerHTML = `
    <div class="detalhe-head">
      <div class="linha1">
        <button type="button" class="btn-fechar-detalhe" data-acao="fecharDetalhe" aria-label="Voltar para a lista de comandas">←</button>
        <div class="detalhe-info">
          <div class="detalhe-titulo"><span class="num">#${c.numero}</span> <span class="badge">${esc(c.status)}</span></div>
          <div class="detalhe-meta">
            <span class="meta-item" title="${esc(c.tipo)} • ${esc(c.cliente) || 'sem nome'}">${esc(c.tipo)} • ${esc(c.cliente) || 'sem nome'}</span>
            <span class="meta-item" title="Responsável: ${esc(c.responsavelNome || c.responsavel)}">Resp: ${esc(c.responsavelNome || c.responsavel)}</span>
            ${tempo.texto ? `<span class="meta-item">⏱ ${tempo.texto} aberta</span>` : ''}
          </div>
        </div>
        <div class="total"><b class="dinheiro" id="detalhe-total">${R$(c.subtotalRestanteCentavos)}</b>
          <small id="detalhe-total-nota">a pagar (subtotal) • ${itensAtivos.length} ${itensAtivos.length === 1 ? 'item' : 'itens'}${c.valorPagoParcialCentavos ? ' • já pago ' + R$(c.valorPagoParcialCentavos) : ''}</small></div>
      </div>
    </div>
    ${podeLancar && c.status === 'ABERTA' ? '<div class="card"><div id="lancador"></div></div>' : ''}
    <div class="card"><h2>Itens (${itensAtivos.length})</h2>
      <div id="itens-otimmistas"></div>
      ${c.itens.map(i => `<div class="item"><span class="item-nome ${i.status !== 'ATIVO' ? 'cancelado' : ''}">
        ${i.status === 'ATIVO' && !i.pago && podeFechar && c.status === 'ABERTA' ? `<input type="checkbox" class="sel-item u-check-24" value="${i.id}" aria-label="Marcar item ${esc(i.produtoNome)} para divisão">` : ''}
        ${i.qtd}x ${esc(i.produtoNome)} <small>${R$(i.precoUnitCentavos)} • ${i.status}${i.pago ? ' • PAGO' : ''}${i.obs ? ' • ' + esc(i.obs) : ''}</small></span>
        <span class="item-acoes"><b class="dinheiro">${R$(i.subtotalCentavos)}</b>
        ${i.status === 'ATIVO' && !i.pago && podeCancelar && c.status === 'ABERTA' ? `<button class="danger u-alvo-56" data-acao="cancelarItem" data-id="${i.id}" data-num="${c.numero}">Cancelar</button>` : ''}
        ${i.status === 'ATIVO' && !i.pago && podeTransferir && c.status === 'ABERTA' ? `<button class="sec u-alvo-56" data-acao="transferirItem" data-id="${i.id}" data-qtd-max="${i.qtd}" data-num="${c.numero}">Transferir</button>` : ''}
        </span>
      </div>`).join('') || '<div class="vazio"><b>Sem itens ainda</b>Os lançamentos aparecem aqui.</div>'}
      <p class="u-mt-10">Subtotal: <b>${R$(c.subtotalCentavos)}</b> • Taxa ${taxaPadrao}%: ${R$(Math.round(c.subtotalRestanteCentavos * taxaPadrao / 100))}</p>
      ${c.pagamentos?.length ? `<p class="muted">Pagamentos: ${c.pagamentos.map(pg => `${pg.forma} ${R$(pg.valorCentavos)}${pg.tipo === 'PARCIAL_SELECAO' ? ' (parcial)' : ''}`).join(' + ')}</p>` : ''}
      <div class="row u-mt-10">
        <button class="sec" data-acao="imprimirRecibo" data-num="${c.numero}">🖨 Recibo 80mm</button>
        <button class="sec" data-acao="imprimirTicket" data-num="${c.numero}">🖨 Ticket cozinha/bar</button>
      </div>
    </div>
    ${c.status === 'ABERTA' && podeFechar ? `
    <div class="card"><h2>Caixa</h2>
      <button class="wide" data-acao="fecharForm" data-num="${c.numero}">Fechar comanda / Pagamento</button>
      <div class="row u-mt-8">
        <button class="sec" data-acao="calcularSelecao" data-num="${c.numero}">Dividir por itens marcados</button>
        <button class="sec" data-acao="pagarSelecaoForm" data-num="${c.numero}">Pagar itens marcados</button>
      </div><div id="res-selecao"></div>
      <button class="wide sec" data-acao="juntarForm" data-num="${c.numero}">Juntar com outra comanda</button>
      <div id="form-fechar" class="hidden u-mt-12">
        <div class="resumo-fechar" aria-label="Resumo do fechamento">
          <div class="linha"><span>Subtotal a pagar</span><b id="fc-res-subtotal">${R$(c.subtotalRestanteCentavos)}</b></div>
          <div class="linha"><span>Taxa de serviço</span><b id="fc-res-taxa">—</b></div>
          <div class="linha"><span>Desconto</span><b id="fc-res-desc">—</b></div>
          <div class="linha total-linha"><span><b>Total a fechar</b></span><b class="big" id="fc-total"></b></div>
        </div>
        <label>Taxa de serviço % (padrão da casa: ${taxaPadrao}%)</label>
        <input id="fc-taxa-pct" type="number" min="0" max="100" step="0.5" value="${taxaPadrao}" data-acao-input="atualizarTotalFechar">
        <label>Desconto R$</label><input id="fc-desc" type="text" inputmode="decimal" value="0" data-acao-input="atualizarTotalFechar">
        <label>Dividir igualmente por quantas pessoas?</label>
        <div class="row"><input id="fc-pessoas" type="number" min="1" max="100" placeholder="Ex.: 3">
        <button class="sec" data-acao="calcularDivisao" data-num="${c.numero}">Calcular divisão</button></div>
        <div id="res-divisao"></div>
        <label class="u-mt-10">Pagamento</label>
        <select id="fc-modo" data-acao-change="modoPagamento">
          <option value="simples">Uma forma só</option>
          <option value="misto">Pagamento misto (várias formas)</option>
        </select>
        <div id="fc-simples">
          <label>Forma</label><select id="fc-forma" data-acao-change="modoPagamento"><option>DINHEIRO</option><option>PIX</option><option>DEBITO</option><option>CREDITO</option><option>FIADO</option></select>
          <label>Valor recebido R$ (só dinheiro)</label><input id="fc-recebido" type="text" inputmode="decimal" placeholder="Ex.: 100,00" data-acao-input="atualizarTroco">
          <div class="recebido-presets" role="group" aria-label="Valor recebido rápido">
            <button type="button" data-acao="recebidoRapido" data-centavos="5000">R$ 50</button>
            <button type="button" data-acao="recebidoRapido" data-centavos="10000">R$ 100</button>
            <button type="button" data-acao="recebidoRapido" data-centavos="20000">R$ 200</button>
            <button type="button" data-acao="recebidoRapido" data-centavos="0">Exato</button>
          </div>
          <p class="troco-vivo" id="fc-troco" aria-live="polite"></p>
        </div>
        <div id="fc-misto" class="hidden">
          <div id="fc-parcelas"></div>
          <button class="wide sec" data-acao="addParcela">+ Adicionar forma</button>
          <p class="muted" id="fc-soma-parcelas"></p>
          <p class="troco-vivo" id="fc-troco-misto" aria-live="polite"></p>
        </div>
        <div id="fc-cliente-wrap" class="hidden">
          <label>Cliente do fiado (obrigatório)</label>
          <select id="fc-cliente"><option value="">Selecione o cliente...</option></select>
        </div>
        <button class="wide" data-acao="comGuard" data-fn="fechar" data-num="${c.numero}">Confirmar fechamento</button>
        <button class="wide sec" data-acao="imprimirRecibo" data-num="${c.numero}">🖨 Imprimir recibo 80mm</button>
      </div>
    </div>` : ''}
    ${c.status !== 'ABERTA' ? `<div class="card">
      <p>Fechada: <b>${R$(c.totalFinalCentavos)}</b> • ${esc(c.formaPagamento)} • taxa ${R$(c.taxaServicoCentavos)} • desconto ${R$(c.descontoCentavos)}</p>
      ${c.demonstracao ? '<p class="muted">[DEMONSTRAÇÃO] comanda de exemplo.</p>' : ''}
      ${c.nfce_status === 'emitida' ? `<p>🧾 NFC-e emitida${c.nfce_chave ? ' • chave ' + esc(c.nfce_chave) : ''}${c.nfce_url ? ` • <a href="${esc(c.nfce_url)}" target="_blank">ver nota</a>` : ''}</p>`
        : c.nfce_status ? `<p>🧾 NFC-e: ${esc(c.nfce_status)}${c.nfce_erro ? ' — ' + esc(c.nfce_erro) : ''}</p>
          ${podeFechar ? `<button class="wide sec" data-acao="tentarNfce" data-num="${c.numero}">🧾 Tentar emitir NFC-e de novo</button>` : ''}`
        : (podeFechar && !String(c.formaPagamento || '').startsWith('JUNTADA')
          ? `<button class="wide sec" data-acao="tentarNfce" data-num="${c.numero}">🧾 Emitir NFC-e (se configurada)</button>` : '')}
    </div>` : ''}`;
    if (podeLancar && c.status === 'ABERTA') {
      renderLancar(num);
      carregarUltimaRodada(num);
    }
    renderOtimmistas(num);
    if (preservar) {
      document.querySelectorAll('.sel-item').forEach(el => {
        el.checked = preservar.marcados.includes(Number(el.value));
      });
      const set = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = v; };
      set('fc-taxa-pct', preservar.taxa); set('fc-desc', preservar.desc);
      set('fc-pessoas', preservar.pessoas); set('fc-modo', preservar.modo);
      set('fc-forma', preservar.forma); set('fc-recebido', preservar.recebido);
      if (preservar.fecharAberto) {
        document.getElementById('form-fechar')?.classList.remove('hidden');
        if (preservar.parcelas.length) {
          const wrap = document.getElementById('fc-parcelas');
          if (wrap) wrap.innerHTML = '';
          preservar.parcelas.forEach(parc => {
            addParcela();
            const div = document.querySelector('.fc-parcela:last-child');
            if (div) {
              div.querySelector('.fc-parcela-forma').value = parc.forma || 'DINHEIRO';
              div.querySelector('.fc-parcela-valor').value = parc.valor || '';
              div.querySelector('.fc-parcela-recebido').value = parc.recebido || '';
            }
          });
        }
        modoPagamento(); atualizarTotalFechar();
        set('fc-cliente', preservar.cliente);
      }
    }
    if (rolar) detalhe.scrollIntoView();
}
// ---- Itens otimistas (enviando / pendente offline) no detalhe ----
// Aparecem NA HORA ao confirmar, antes da resposta do servidor, e
// somem quando o item de verdade entra (sem duplicar visual: a
// reconciliação troca o temporário pela comanda retornada).
let itensEnviando = []; // {chave, comandaNumero, produtoNome, qtd, opcao, precoUnitCentavos}
function precoPendente(l) {
  if (Number.isFinite(l.precoUnitCentavos)) return l.precoUnitCentavos;
  const prod = produtosCache.find(x => x.id === l.produtoId);
  return prod ? prod.precoCentavos : 0;
}
function pendentesDaComanda(num) {
  const enviando = itensEnviando.filter(i => i.comandaNumero === num)
    .map(i => ({ ...i, estado: 'enviando' }));
  const naFila = (eu && window.FilaOffline)
    ? FilaOffline.doUsuario(filaCache, eu.login)
        .filter(l => l.comandaNumero === num && l.status === 'AGUARDANDO')
        .map(l => ({ chave: l.chave, produtoNome: l.produtoNome, qtd: l.qtd, opcao: l.opcao,
                     precoUnitCentavos: precoPendente(l), estado: 'pendente' }))
    : [];
  // Mesmo lançamento não aparece duas vezes (enviando que caiu p/ fila).
  const chavesEnviando = new Set(enviando.map(i => i.chave));
  return [...enviando, ...naFila.filter(i => !chavesEnviando.has(i.chave))];
}
function renderOtimmistas(num) {
  const el = document.getElementById('itens-otimmistas');
  if (el) {
    const pendentes = pendentesDaComanda(num);
    el.innerHTML = pendentes.map(i => `<div class="item otimista">
      <span class="item-nome">${i.qtd}x ${esc(i.produtoNome)}${i.opcao ? ' (' + esc(i.opcao) + ')' : ''}
      <span class="badge warn">${i.estado === 'enviando' ? 'ENVIANDO…' : 'PENDENTE OFFLINE'}</span></span>
      <b class="dinheiro">${R$(i.precoUnitCentavos * i.qtd)}</b></div>`).join('');
  }
  atualizarTotalDetalhe();
}
function atualizarTotalDetalhe() {
  if (!comandaAtual) return;
  const totalEl = document.getElementById('detalhe-total');
  const notaEl = document.getElementById('detalhe-total-nota');
  if (!totalEl) return;
  const pendentes = pendentesDaComanda(comandaAtual.numero);
  const somaPendente = pendentes.reduce((soma, i) => soma + i.precoUnitCentavos * i.qtd, 0);
  totalEl.textContent = R$(comandaAtual.subtotalRestanteCentavos + somaPendente);
  if (notaEl && somaPendente > 0)
    notaEl.textContent = `a pagar (subtotal) • inclui ${R$(somaPendente)} pendente de envio`;
}
// ---- Fechamento: total, divisão, misto, fiado ----
function totalFecharCentavos() {
  if (!comandaAtual) return 0;
  const pctBruto = Number(document.getElementById('fc-taxa-pct')?.value ?? 0);
  const pct = Number.isFinite(pctBruto) ? Math.max(0, Math.min(100, pctBruto)) : 0;
  const desc = parseReais(document.getElementById('fc-desc')?.value || '0');
  const sub = comandaAtual.subtotalRestanteCentavos;
  return Math.max(0, sub + Math.round(sub * pct / 100) - (Number.isNaN(desc) ? 0 : Math.max(0, desc)));
}
function atualizarTotalFechar() {
  const total = totalFecharCentavos();
  const el = document.getElementById('fc-total');
  if (el) el.textContent = R$(total);
  if (comandaAtual) {
    const pctBruto = Number(document.getElementById('fc-taxa-pct')?.value ?? 0);
    const pct = Number.isFinite(pctBruto) ? Math.max(0, Math.min(100, pctBruto)) : 0;
    const desc = parseReais(document.getElementById('fc-desc')?.value || '0');
    const taxaEl = document.getElementById('fc-res-taxa');
    const descEl = document.getElementById('fc-res-desc');
    if (taxaEl) taxaEl.textContent = R$(Math.round(comandaAtual.subtotalRestanteCentavos * pct / 100));
    if (descEl) descEl.textContent = '−' + R$(Number.isNaN(desc) ? 0 : Math.max(0, desc));
  }
  atualizarSomaParcelas();
  atualizarTroco();
}
// Troco ao vivo (simples): digita o recebido, o troco aparece na hora.
function atualizarTroco() {
  const el = document.getElementById('fc-troco');
  if (!el) return;
  const forma = document.getElementById('fc-forma')?.value;
  const recebidoTxt = document.getElementById('fc-recebido')?.value || '';
  if (forma !== 'DINHEIRO' || !recebidoTxt.trim()) { el.textContent = ''; el.classList.remove('falta'); return; }
  const recebido = parseReais(recebidoTxt);
  const total = totalFecharCentavos();
  if (Number.isNaN(recebido)) { el.textContent = 'Valor recebido inválido.'; el.classList.add('falta'); return; }
  if (recebido >= total) { el.textContent = 'Troco: ' + R$(recebido - total); el.classList.remove('falta'); }
  else { el.textContent = 'Faltam ' + R$(total - recebido); el.classList.add('falta'); }
}
function recebidoRapido(centavos) {
  const input = document.getElementById('fc-recebido');
  if (!input) return;
  input.value = reaisTxt(centavos || totalFecharCentavos());
  const forma = document.getElementById('fc-forma');
  if (forma) forma.value = 'DINHEIRO';
  modoPagamento();
  atualizarTroco();
}
async function fecharForm(_num) {
  document.getElementById('form-fechar').classList.toggle('hidden');
  atualizarTotalFechar();
  // Clientes p/ o fiado (CAIXA/ADMIN).
  try {
    clientesCache = await api('/api/clientes');
    const sel = document.getElementById('fc-cliente');
    if (sel) sel.innerHTML = '<option value="">Selecione o cliente...</option>' +
      clientesCache.filter(cl => cl.ativo).map(cl =>
        `<option value="${cl.id}">${esc(cl.nome)} — limite ${R$(cl.limiteFiadoCentavos)}, em aberto ${R$(cl.saldoFiadoCentavos)}</option>`).join('');
  } catch { /* sem clientes: o servidor recusa fiado sem cliente */ }
}
function modoPagamento() {
  const misto = document.getElementById('fc-modo')?.value === 'misto';
  document.getElementById('fc-simples')?.classList.toggle('hidden', misto);
  document.getElementById('fc-misto')?.classList.toggle('hidden', !misto);
  if (misto && !document.querySelector('.fc-parcela')) { addParcela(); addParcela(); }
  const formaSimples = document.getElementById('fc-forma')?.value;
  const temFiado = misto
    ? [...document.querySelectorAll('.fc-parcela-forma')].some(s => s.value === 'FIADO')
    : formaSimples === 'FIADO';
  document.getElementById('fc-cliente-wrap')?.classList.toggle('hidden', !temFiado);
  atualizarSomaParcelas();
  atualizarTroco();
}
function addParcela() {
  const wrap = document.getElementById('fc-parcelas');
  if (!wrap) return;
  const div = document.createElement('div');
  div.className = 'fc-parcela row';
  div.innerHTML = `<select class="fc-parcela-forma" data-acao-change="modoPagamento">
      <option>DINHEIRO</option><option>PIX</option><option>DEBITO</option><option>CREDITO</option><option>FIADO</option></select>
    <input class="fc-parcela-valor" type="text" inputmode="decimal" placeholder="Valor R$" data-acao-input="atualizarSomaParcelas">
    <input class="fc-parcela-recebido" type="text" inputmode="decimal" placeholder="Recebido (dinheiro)" data-acao-input="atualizarSomaParcelas">`;
  wrap.appendChild(div);
}
function parcelasDaTela() {
  return [...document.querySelectorAll('.fc-parcela')].map(div => {
    const forma = div.querySelector('.fc-parcela-forma').value;
    const valorCentavos = parseReais(div.querySelector('.fc-parcela-valor').value);
    const recebidoTxt = div.querySelector('.fc-parcela-recebido').value.trim();
    return { forma, valorCentavos, ...(forma === 'DINHEIRO' && recebidoTxt ? { recebidoCentavos: parseReais(recebidoTxt) } : {}) };
  }).filter(pg => pg.valorCentavos > 0);
}
function atualizarSomaParcelas() {
  const el = document.getElementById('fc-soma-parcelas');
  const trocoEl = document.getElementById('fc-troco-misto');
  if (!el || document.getElementById('fc-modo')?.value !== 'misto') { if (trocoEl) trocoEl.textContent = ''; return; }
  const parcelas = parcelasDaTela();
  const soma = parcelas.reduce((s, pg) => s + pg.valorCentavos, 0);
  const total = totalFecharCentavos();
  el.textContent = `Parcelas: ${R$(soma)} de ${R$(total)}${soma === total ? ' ✓' : soma < total ? ' • faltam ' + R$(total - soma) : ' • passou ' + R$(soma - total) + ' (precisa fechar exato; dinheiro pode passar p/ troco)'}`;
  // Troco do misto: o que o cliente entregou em dinheiro acima da parcela.
  const troco = parcelas
    .filter(pg => pg.forma === 'DINHEIRO' && pg.recebidoCentavos)
    .reduce((s, pg) => s + Math.max(0, pg.recebidoCentavos - pg.valorCentavos), 0);
  if (trocoEl) trocoEl.textContent = troco > 0 ? 'Troco: ' + R$(troco) : '';
}
async function calcularDivisao(num) {
  const pessoas = Number(document.getElementById('fc-pessoas')?.value);
  if (!pessoas) { showMsg('Informe o número de pessoas.'); return; }
  try {
    const d = await api(`/api/comandas/${num}/divisao`, { method: 'POST', body: JSON.stringify({
      pessoas, taxaServicoPercentual: Number(document.getElementById('fc-taxa-pct').value),
      descontoCentavos: parseReais(document.getElementById('fc-desc').value),
    }) });
    document.getElementById('res-divisao').innerHTML =
      `<p class="u-mt-8">Total ${R$(d.totalCentavos)} ÷ ${d.pessoas}: <b>${d.valoresPorPessoaCentavos.map(v => R$(v)).join(' • ')}</b>${d.restoCentavos ? ` <span class="muted">(resto de ${d.restoCentavos} centavo(s) nas primeiras pessoas)</span>` : ''}</p>`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
function itensMarcados() {
  return [...document.querySelectorAll('.sel-item:checked')].map(el => Number(el.value));
}
async function calcularSelecao(num) {
  const itemIds = itensMarcados();
  if (!itemIds.length) { showMsg('Marque os itens da seleção primeiro.'); return; }
  try {
    const d = await api(`/api/comandas/${num}/divisao-itens`, { method: 'POST', body: JSON.stringify({ itemIds }) });
    document.getElementById('res-selecao').innerHTML =
      `<p class="u-mt-8">Seleção: subtotal ${R$(d.subtotalCentavos)} + taxa ${R$(d.taxaServicoCentavos)} = <b>${R$(d.totalCentavos)}</b></p>`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function pagarSelecaoForm(num) {
  const itemIds = itensMarcados();
  if (!itemIds.length) { showMsg('Marque os itens que serão pagos agora.'); return; }
  try {
    const d = await api(`/api/comandas/${num}/divisao-itens`, { method: 'POST', body: JSON.stringify({ itemIds }) });
    clientesCache = await api('/api/clientes').catch(() => []);
    abrirModal(`<h3>Pagar itens marcados</h3>
      <p class="muted u-mb-10">${d.itens.map(i => `${i.qtd}x ${esc(i.produtoNome)}`).join(', ')}<br>
      Subtotal ${R$(d.subtotalCentavos)} + taxa ${R$(d.taxaServicoCentavos)} = <b>${R$(d.totalCentavos)}</b>. A comanda continua aberta com o restante.</p>
      <label>Forma</label><select id="md-parcial-forma" data-acao-change="alternarClienteFiadoParcial">
        <option>DINHEIRO</option><option>PIX</option><option>DEBITO</option><option>CREDITO</option><option>FIADO</option></select>
      <label>Valor recebido R$ (só dinheiro)</label><input id="md-parcial-recebido" type="text" inputmode="decimal">
      <div id="md-parcial-cliente-wrap" class="hidden"><label>Cliente do fiado</label>
        <select id="md-parcial-cliente"><option value="">Selecione...</option>
        ${clientesCache.filter(cl => cl.ativo).map(cl => `<option value="${cl.id}">${esc(cl.nome)} — em aberto ${R$(cl.saldoFiadoCentavos)} / limite ${R$(cl.limiteFiadoCentavos)}</option>`).join('')}</select></div>
      <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
      <button data-acao="comGuard" data-fn="confirmarPagarSelecao" data-num="${num}" data-total-centavos="${d.totalCentavos}">Registrar pagamento</button></div>`);
    window._parcialItemIds = itemIds;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function confirmarPagarSelecao(num, totalCentavos) {
  const forma = document.getElementById('md-parcial-forma').value;
  const recebidoTxt = document.getElementById('md-parcial-recebido').value.trim();
  const recebido = recebidoTxt ? parseReais(recebidoTxt) : totalCentavos;
  if (forma === 'DINHEIRO' && (Number.isNaN(recebido) || recebido < totalCentavos)) {
    showMsg('Valor recebido inválido ou menor que o total da seleção.'); return;
  }
  try {
    const j = await api(`/api/comandas/${num}/pagamento-parcial`, { method: 'POST', body: JSON.stringify({
      chaveIdempotencia: chaveOperacao('parcial', num),
      itemIds: window._parcialItemIds, formaPagamento: forma,
      ...(forma === 'DINHEIRO' ? { recebidoCentavos: recebido } : {}),
      ...(forma === 'FIADO' ? { clienteId: Number(document.getElementById('md-parcial-cliente').value) || undefined } : {}),
    }) });
    limparChaveOperacao('parcial', num);
    fecharModal();
    showMsg(`Pagamento parcial registrado: ${R$(j.totalCentavos)}${j.trocoCentavos ? ' • Troco ' + R$(j.trocoCentavos) : ''}`, true);
    await carregar(); verComanda(num, false);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// v3.1.1: chave de idempotência por confirmação de pagamento.
// Se a resposta se perder (internet caiu), repetir a MESMA
// confirmação devolve o resultado original sem cobrar de novo.
const _chavesOperacao = {};
function chaveOperacao(tipo, num) {
  const k = tipo + ':' + num;
  if (!_chavesOperacao[k])
    _chavesOperacao[k] = (crypto.randomUUID ? crypto.randomUUID() : 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
  return _chavesOperacao[k];
}
function limparChaveOperacao(tipo, num) { delete _chavesOperacao[tipo + ':' + num]; }
async function fechar(num) {
  const misto = document.getElementById('fc-modo').value === 'misto';
  const corpo = {
    taxaServicoPercentual: Number(document.getElementById('fc-taxa-pct').value),
    descontoCentavos: parseReais(document.getElementById('fc-desc').value),
  };
  if (Number.isNaN(corpo.descontoCentavos) || corpo.descontoCentavos < 0) { showMsg('Desconto inválido.'); return; }
  if (!Number.isFinite(corpo.taxaServicoPercentual)
      || corpo.taxaServicoPercentual < 0 || corpo.taxaServicoPercentual > 100) {
    showMsg('Taxa de serviço inválida: use de 0 a 100%.'); return;
  }
  const totalFechar = totalFecharCentavos();
  if (misto) {
    // Parcela digitada invalida/negativa NAO some em silencio.
    const brutas = [...document.querySelectorAll('.fc-parcela')].map(div => ({
      forma: div.querySelector('.fc-parcela-forma').value,
      valorTxt: div.querySelector('.fc-parcela-valor').value.trim(),
      recebidoTxt: div.querySelector('.fc-parcela-recebido').value.trim(),
    })).filter(x => x.valorTxt || x.recebidoTxt);
    for (const b of brutas) {
      const v = parseReais(b.valorTxt);
      if (!b.valorTxt || Number.isNaN(v) || v <= 0) { showMsg('Confira os valores das parcelas: tem parcela inválida.'); return; }
      if (b.forma === 'DINHEIRO' && b.recebidoTxt) {
        const r = parseReais(b.recebidoTxt);
        if (Number.isNaN(r) || r < v) { showMsg('Valor recebido em dinheiro menor que a parcela. Confira.'); return; }
      }
    }
    corpo.parcelas = parcelasDaTela();
    if (!corpo.parcelas.length) { showMsg('Informe os valores das parcelas.'); return; }
    const somaParcelas = corpo.parcelas.reduce((soma, pg) => soma + pg.valorCentavos, 0);
    if (somaParcelas !== totalFechar) {
      showMsg(`As parcelas somam ${R$(somaParcelas)} e o total é ${R$(totalFechar)}. Ajuste para fechar exato.`); return;
    }
  } else {
    corpo.formaPagamento = document.getElementById('fc-forma').value;
    if (corpo.formaPagamento === 'DINHEIRO') {
      const recebidoTxt = document.getElementById('fc-recebido').value.trim();
      corpo.recebidoCentavos = recebidoTxt ? parseReais(recebidoTxt) : totalFechar;
      if (Number.isNaN(corpo.recebidoCentavos)) { showMsg('Valor recebido inválido.'); return; }
      if (corpo.recebidoCentavos < totalFechar) {
        showMsg(`Valor recebido menor que o total: faltam ${R$(totalFechar - corpo.recebidoCentavos)}.`); return;
      }
    }
  }
  const clienteId = Number(document.getElementById('fc-cliente')?.value);
  if (clienteId) corpo.clienteId = clienteId;
  try {
    corpo.chaveIdempotencia = chaveOperacao('fechar', num);
    const j = await api(`/api/comandas/${num}/fechar`, { method: 'POST', body: JSON.stringify(corpo) });
    limparChaveOperacao('fechar', num);
    showMsg(`Comanda fechada! Total ${R$(j.totalGeralCentavos)}${j.trocoCentavos ? ' • Troco ' + R$(j.trocoCentavos) : ''}`, true);
    fecharDetalhe();
    carregar();
    if (j.imprimirAutomatico) imprimirRecibo(num);
    else abrirModal(`<h3>Comanda #${num} fechada</h3>
      <p class="u-mb-12">Total ${R$(j.totalGeralCentavos)}${j.trocoCentavos ? ' • Troco ' + R$(j.trocoCentavos) : ''}
      ${j.nfce ? (j.nfce.status === 'emitida' ? '<br>🧾 NFC-e emitida.' : '<br>🧾 NFC-e não emitida: ' + esc(j.nfce.erro || '') + ' (dá para tentar de novo na comanda)') : ''}</p>
      <div class="row"><button class="sec" data-acao="fecharModal">Fechar</button>
      <button data-acao="fecharEImprimirRecibo" data-num="${num}">🖨 Imprimir recibo</button></div>`);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function tentarNfce(num) {
  try {
    const j = await api(`/api/comandas/${num}/nfce/emitir`, { method: 'POST' });
    if (j.nfce?.status === 'emitida') showMsg('NFC-e emitida!', true);
    else showMsg('NFC-e não emitida: ' + (j.nfce?.erro || 'erro desconhecido') + ' A comanda continua fechada.');
    verComanda(num, false);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// ---- Impressão térmica 80mm pelo navegador ----
function imprimirHtml(html) {
  document.getElementById('print-area').innerHTML = html;
  window.print();
}
async function imprimirRecibo(num) {
  try {
    const r = await api(`/api/comandas/${num}/recibo`);
    imprimirHtml(`<h2>${esc(r.nomeBar)}</h2>
      <p class="centro">Comanda #${r.numero} — ${esc(r.tipo)} ${esc(r.cliente)}</p>
      <p class="centro">${esc(r.fechamento || r.emitidoEm)} • Atendente: ${esc(r.responsavelNome || r.responsavel)}</p><hr>
      ${r.itens.map(i => `<div class="linha"><span>${i.qtd}x ${esc(i.produtoNome)}${i.obs ? '<br><small>' + esc(i.obs) + '</small>' : ''}</span><span>${R$(i.subtotalCentavos)}</span></div>`).join('')}
      <hr>
      <div class="linha"><span>Subtotal</span><span>${R$(r.subtotalCentavos)}</span></div>
      <div class="linha"><span>Taxa de serviço${r.taxaServicoPercentual != null ? ' ' + r.taxaServicoPercentual + '%' : ''}</span><span>${R$(r.taxaServicoCentavos)}</span></div>
      <div class="linha"><span>Desconto</span><span>-${R$(r.descontoCentavos)}</span></div>
      <div class="linha"><b>TOTAL</b><b>${R$(r.totalFinalCentavos ?? (r.subtotalCentavos + r.taxaServicoCentavos - r.descontoCentavos))}</b></div>
      ${r.parcelas.map(pg => `<div class="linha"><span>${pg.forma}${pg.tipo === 'PARCIAL_SELECAO' ? ' (parcial)' : ''}</span><span>${R$(pg.valorCentavos)}</span></div>${pg.trocoCentavos ? `<div class="linha"><span>Troco</span><span>${R$(pg.trocoCentavos)}</span></div>` : ''}`).join('')}
      ${r.clienteFiado ? `<p>Fiado: ${esc(r.clienteFiado)}</p>` : ''}
      <hr><p class="centro">${esc(r.textoRecibo)}</p>`);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function imprimirTicket(num) {
  try {
    const t = await api(`/api/comandas/${num}/ticket-pedido`);
    imprimirHtml(`<h2>${esc(t.nomeBar)}</h2>
      <p class="centro"><b>PEDIDO — Comanda #${t.numero}</b></p>
      <p class="centro">${esc(t.tipo)} ${esc(t.cliente)} • ${esc(t.emitidoEm)}</p><hr>
      ${t.itens.map(i => `<div><b>${i.qtd}x ${esc(i.produtoNome)}</b>${i.obs ? '<br><small>' + esc(i.obs) + '</small>' : ''}<br><small>${esc(i.lancadoPorNome || i.lancadoPor)} • ${esc(i.hora || '')}</small></div>`).join('<hr>')}`);
  } catch (e) { showMsg(erroAmigavel(e)); }
}

// ================= LANÇADOR (o coração do garçom) =================
// REGRAS INEGOCIÁVEIS: abre nas ABAS nesta ordem — Coquetel Tropical,
// Coquetel Brasil, Coquetel Sunset, Cervejas, Doses, Não Alcoólico,
// Outros. Tocar numa aba ENTRA direto nela; o voltar retorna para a
// lista das abas. Nada de lista/grade enorme de produtos. Fluxo:
// tocar item -> mistura -> Confirmar na barra FIXA sempre visível,
// com preço no botão e mistura obrigatória bloqueando o Confirmar.
// v3 soma: favoritos/recentes do servidor em fileiras compactas,
// última mistura pré-selecionada, presets de quantidade, toque
// longo, repetir rodada, desfazer 30s, busca com debounce + voz,
// UI otimista, troca rápida de comanda. Seleção/mistura/qtd/busca
// atualizam só a barra/classes/corpo — sem reconstruir a tela nem
// perder o foco da busca.
let lancBusca = '';
let lancCategoria = null; // null = lista das abas; com valor = dentro da aba
let lancQtd = 1;
let lancSel = null; // id do produto tocado (aguardando confirmar)
let lancOpcao = ''; // mistura escolhida na barra de confirmação
let lancando = false;
let lancComandaNumero = null;
let lancRodadaId = null; // rodada da visita atual à comanda (v3)
let recentes = []; // ids lançados nesta sessão (fallback local)
let atalhosServidor = { favoritos: [], recentes: [], ultimasMisturas: {} };
let favoritosSet = new Set();
let favoritosOpcao = {}; // produtoId -> mistura favorita (objetos enxutos da API)
let ultimaRodada = null; // {itens, totalCentavos} da comanda aberta
let buscaTimer = null;
let toqueLongoTimer = null;
let toqueLongoSuprimirClique = false;
// Abas do lançador (ordem e nomes do dono): coquetel é o que o
// cliente paga para as garotas beberem; cerveja, dose e sem álcool
// são os preços para os clientes. Quarto, serviço, comida, cigarro
// e couvert não são bebida: caem juntos na aba "Outros".
const ABAS = [
  { id: 'COQUETEL TROPICAL', rotulo: 'Coquetel Tropical' },
  { id: 'COQUETEL BRASIL', rotulo: 'Coquetel Brasil' },
  { id: 'COQUETEL SUNSET', rotulo: 'Coquetel Sunset' },
  { id: 'CERVEJA', rotulo: 'Cervejas' },
  { id: 'DOSE', rotulo: 'Doses' },
  { id: 'SEM ALCOOL', rotulo: 'Não Alcoólico' },
  { id: 'OUTROS', rotulo: 'Outros' },
];
const rotuloAba = (id) => (ABAS.find(a => a.id === id) || {}).rotulo || id;
// A aba de um produto é a categoria dele; o que não é bebida cai em Outros.
const abaDe = (p) => ABAS.some(a => a.id === p.categoria) ? p.categoria : 'OUTROS';
const controlaEstoque = p => p.categoria !== 'QUARTO' && p.categoria !== 'SERVICO';
function opcoesDoProduto(id) {
  const p = produtosCache.find(x => x.id === Number(id));
  try { return p && p.opcoes ? JSON.parse(p.opcoes) : []; } catch { return []; }
}
function categoriasLancar() {
  const presentes = new Set(produtosCache.filter(p => p.ativo).map(abaDe));
  return ABAS.map(a => a.id).filter(id => presentes.has(id));
}
const produtoEsgotado = p => controlaEstoque(p) && p.estoque <= 0;

// ---- Atalhos do garçom (favoritos/recentes/últimas misturas) ----
// GET /api/garcom/atalhos; favoritos podem vir como ids ou objetos.
// Backend antigo (404) ou offline: favoritos locais deste aparelho
// + recentes da sessão — o lançador nunca quebra por falta disso.
function favoritosLocais() {
  try { return JSON.parse(localStorage.getItem('nox-favoritos-' + (eu ? eu.login : '')) || '[]'); }
  catch { return []; }
}
function salvarFavoritosLocais() {
  try { localStorage.setItem('nox-favoritos-' + (eu ? eu.login : ''), JSON.stringify([...favoritosSet])); } catch {}
}
function favoritosPendentes() {
  try { return JSON.parse(localStorage.getItem('nox-fav-pend-' + (eu ? eu.login : '')) || '{}'); }
  catch { return {}; }
}
function salvarFavoritosPendentes(obj) {
  try { localStorage.setItem('nox-fav-pend-' + (eu ? eu.login : ''), JSON.stringify(obj)); } catch {}
}
async function carregarAtalhos() {
  favoritosSet = new Set(favoritosLocais().map(Number));
  try {
    const j = await api('/api/garcom/atalhos');
    const favs = Array.isArray(j.favoritos) ? j.favoritos : [];
    favoritosOpcao = {};
    favs.forEach(f => {
      if (f && typeof f === 'object' && f.opcao) favoritosOpcao[Number(f.produtoId ?? f.id)] = f.opcao;
    });
    atalhosServidor = {
      favoritos: favs.map(f => Number(typeof f === 'object' && f !== null ? (f.produtoId ?? f.id) : f)).filter(Boolean),
      recentes: Array.isArray(j.recentes) ? j.recentes : [],
      ultimasMisturas: (j.ultimasMisturas && typeof j.ultimasMisturas === 'object') ? j.ultimasMisturas : {},
    };
    favoritosSet = new Set(atalhosServidor.favoritos);
    // Favorito marcado/desmarcado offline manda sobre a lista do
    // servidor e e reenviado agora que ha rede.
    const pend = favoritosPendentes();
    for (const [idTxt, fav] of Object.entries(pend)) {
      const id = Number(idTxt);
      if (fav) favoritosSet.add(id); else favoritosSet.delete(id);
      api('/api/garcom/favoritos/' + id, { method: 'POST', body: JSON.stringify({ favorito: !!fav }) })
        .then(() => { const p2 = favoritosPendentes(); delete p2[idTxt]; salvarFavoritosPendentes(p2); })
        .catch(() => {});
    }
    salvarFavoritosLocais();
  } catch { /* 404/offline: fica o local */ }
  if (lancComandaNumero && !document.getElementById('lanc-corpo')?.dataset.dentroAba) renderCorpo(lancComandaNumero);
  atualizarEstrelas();
}
function atualizarEstrelas() {
  document.querySelectorAll('[data-estrela]').forEach(b => {
    const id = Number(b.dataset.estrela);
    const on = favoritosSet.has(id);
    b.classList.toggle('on', on);
    b.textContent = on ? '★' : '☆';
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', on ? 'Desafixar dos favoritos' : 'Fixar nos favoritos');
  });
}
async function alternarFavorito(id, evento) {
  if (evento) { evento.stopPropagation(); evento.preventDefault(); }
  const era = favoritosSet.has(id);
  if (era) favoritosSet.delete(id); else favoritosSet.add(id);
  salvarFavoritosLocais();
  atualizarEstrelas();
  if (!lancCategoria && !lancBusca.trim() && lancComandaNumero) renderCorpo(lancComandaNumero);
  vibrar(20);
  try {
    await api('/api/garcom/favoritos/' + id, { method: 'POST', body: JSON.stringify({ favorito: !era }) });
  } catch (e) {
    if (e.rede) { // offline: guarda pendente p/ reenviar (nao some no proximo carregar)
      const pend = favoritosPendentes(); pend[id] = !era; salvarFavoritosPendentes(pend);
      return;
    }
    if (e.status === 404) return; // backend antigo: favorito local vale neste aparelho
    if (era) favoritosSet.add(id); else favoritosSet.delete(id);
    salvarFavoritosLocais();
    atualizarEstrelas();
    if (!lancCategoria && !lancBusca.trim() && lancComandaNumero) renderCorpo(lancComandaNumero);
    showMsg(erroAmigavel(e));
  }
}

// ---- Cards e fileiras ----
function cardProduto(p, num) {
  const semEstoque = produtoEsgotado(p);
  const baixo = controlaEstoque(p) && p.estoque > 0 && p.estoque <= p.estoqueMinimo;
  const sel = lancSel === p.id ? ' sel' : '';
  const fav = favoritosSet.has(p.id);
  return `<div class="prod-wrap">
    <button type="button" class="prod${sel}${semEstoque ? ' off' : ''}" data-prod-id="${p.id}"
      ${semEstoque ? 'disabled aria-disabled="true"' : ''}
      aria-label="${esc(p.nome)}, ${R$(p.precoCentavos)}${semEstoque ? ', esgotado' : ''}"
      data-acao="escolherProduto"
      data-acao-pointerdown="inicioToqueLongo" data-id="${p.id}" data-num="${num}"
      data-acao-pointerup="fimToqueLongo" data-acao-pointerleave="fimToqueLongo" data-acao-pointercancel="fimToqueLongo"
      data-acao-contextmenu="impedirMenuContexto">
      <b>${esc(p.nome)}</b><span class="preco">${R$(p.precoCentavos)}</span>
      <span class="est${baixo ? ' baixo' : ''}">${semEstoque ? 'Esgotado' : controlaEstoque(p) ? (baixo ? `⚠ só ${p.estoque} restantes` : `est. ${p.estoque}`) : 'serviço'}</span>
    </button>
    <button type="button" class="btn-estrela${fav ? ' on' : ''}" data-estrela="${p.id}"
      aria-pressed="${fav}" aria-label="${fav ? 'Desafixar dos favoritos' : 'Fixar nos favoritos'}: ${esc(p.nome)}"
      data-acao="alternarFavorito" data-id="${p.id}">${fav ? '★' : '☆'}</button>
  </div>`;
}
function atalhoHtml(p, num, opcao, rotuloExtra, qtdSugerida) {
  const semEstoque = produtoEsgotado(p);
  const sel = lancSel === p.id ? ' sel' : '';
  return `<button type="button" class="atalho${sel}" data-prod-id="${p.id}" data-opcao-atalho="${esc(opcao || '')}" data-qtd-atalho="${Number(qtdSugerida) || 1}" ${semEstoque ? 'disabled' : ''}
    aria-label="${esc(p.nome)}${opcao ? ' com ' + esc(opcao) : ''}, ${R$(p.precoCentavos)}${semEstoque ? ', esgotado' : ''}"
    data-acao="escolherProduto" data-id="${p.id}" data-num="${num}">
    <b>${esc(p.nome)}</b>
    ${rotuloExtra ? `<small>${esc(rotuloExtra)}</small>` : ''}
    <span class="preco">${R$(p.precoCentavos)}</span>
    ${semEstoque ? '<small>Esgotado</small>' : ''}
  </button>`;
}
function fileirasAtalhosHtml(num) {
  const favs = [...favoritosSet]
    .map(id => produtosCache.find(p => p.id === id && p.ativo)).filter(Boolean).slice(0, 8);
  // Recentes do servidor (produto+opção); sem servidor, os da sessão.
  let recs = (atalhosServidor.recentes || [])
    .map(r => {
      const p = produtosCache.find(x => x.id === Number(r.produtoId) && x.ativo);
      return p ? { p, opcao: r.opcao || '', qtd: Number(r.qtd) || 1, rotulo: (r.opcao ? 'com ' + r.opcao : '') + (Number(r.qtd) > 1 ? ' • ' + r.qtd + 'x' : '') } : null;
    }).filter(Boolean).slice(0, 8);
  if (!recs.length)
    recs = recentes.map(id => produtosCache.find(p => p.id === id && p.ativo)).filter(Boolean)
      .slice(0, 8).map(p => ({ p, opcao: '', qtd: 1, rotulo: '' }));
  return `
    ${favs.length ? `<div class="sec-titulo">★ Favoritos</div>
      <div class="fileira" aria-label="Produtos favoritos">${favs.map(p => {
        const opcaoFav = favoritosOpcao[p.id] || '';
        return atalhoHtml(p, num, opcaoFav, opcaoFav ? 'com ' + opcaoFav : '');
      }).join('')}</div>` : ''}
    ${recs.length ? `<div class="sec-titulo">Recentes</div>
      <div class="fileira" aria-label="Produtos recentes">${recs.map(r => atalhoHtml(r.p, num, r.opcao, r.rotulo, r.qtd)).join('')}</div>` : ''}`;
}

// ---- Troca rápida de comanda (sem sair do lançador) ----
function chipsTrocaRapidaHtml(num, filtro = '') {
  const termo = semAcento(filtro.trim());
  const porNumero = new Map(comandasCache.map(c => [c.numero, c]));
  const ordenadas = [...comandasRecentes.map(n => porNumero.get(n)).filter(Boolean),
                     ...comandasCache.filter(c => !comandasRecentes.includes(c.numero))];
  const filtradas = ordenadas.filter(c => !termo ||
    String(c.numero).includes(termo) ||
    semAcento(c.cliente || '').includes(termo) ||
    semAcento(c.tipo || '').includes(termo)).slice(0, 8);
  let html = filtradas.map(c => `<button type="button" class="chip-comanda${c.numero === num ? ' atual' : ''}"
      aria-label="Ir para a comanda ${c.numero}, ${esc(c.tipo)} ${esc(c.cliente)}"
      data-acao="verComanda" data-num="${c.numero}" data-rolar="false">#${c.numero} ${esc(c.cliente) || esc(c.tipo)}
      <small>${esc(c.tipo)} • ${R$(c.subtotalRestanteCentavos)}</small></button>`).join('');
  const numeroBuscado = Number(termo);
  if (termo && Number.isInteger(numeroBuscado) && numeroBuscado > 0 && !porNumero.has(numeroBuscado))
    html += `<button type="button" class="chip-comanda" data-acao="verComanda" data-num="${numeroBuscado}" data-rolar="false">Abrir #${numeroBuscado}<small>buscar no servidor</small></button>`;
  return html || '<span class="muted">Nenhuma comanda aberta com esse nome/número.</span>';
}
function filtrarTrocaRapida(num, valor) {
  const el = document.getElementById('troca-chips');
  if (el) el.innerHTML = chipsTrocaRapidaHtml(num, valor);
}

// ---- Estrutura do lançador (montada 1x; corpo/barra atualizam sós) ----
function renderLancar(num) {
  const el = document.getElementById('lancador');
  if (!el) return;
  lancComandaNumero = num;
  const vozSuportada = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  el.innerHTML = `
    <div class="sec-titulo u-mt-0">Lançar item na #${num}</div>
    <div class="troca-rapida">
      <input type="search" id="troca-busca" placeholder="Trocar de comanda: número ou nome..." aria-label="Trocar de comanda por número ou nome"
        data-acao-input="filtrarTrocaRapida" data-num="${num}">
      <div class="fileira u-pb-4" id="troca-chips" aria-label="Comandas abertas recentes">${chipsTrocaRapidaHtml(num)}</div>
    </div>
    <div id="repetir-wrap">${botaoRepetirHtml(num)}</div>
    <div class="busca-linha">
      <input class="busca" id="lc-busca" type="search" placeholder="🔍 Buscar produto..." aria-label="Buscar produto"
        value="${esc(lancBusca)}" data-acao-input="buscaProduto" data-num="${num}">
      ${vozSuportada ? `<button type="button" class="btn-voz" id="btn-voz" data-acao="buscaPorVoz" data-num="${num}" aria-label="Buscar produto por voz">🎤</button>` : ''}
    </div>
    <div id="lanc-corpo"></div>
    <div id="barra-wrap"></div>`;
  renderCorpo(num);
  renderBarra(num);
}
function botaoRepetirHtml(num) {
  if (!ultimaRodada || !Array.isArray(ultimaRodada.itens) || !ultimaRodada.itens.length) return '';
  const qtd = ultimaRodada.itens.reduce((soma, i) => soma + (Number(i.qtd) || 0), 0);
  return `<button type="button" class="btn-repetir" data-acao="repetirRodadaForm" data-num="${num}"
    aria-label="Repetir última rodada, ${qtd} itens, ${R$(ultimaRodada.totalCentavos)}">
    ↻ Repetir última rodada — ${qtd} ${qtd === 1 ? 'item' : 'itens'} • ${R$(ultimaRodada.totalCentavos)}</button>`;
}
async function carregarUltimaRodada(num) {
  try {
    const j = await api(`/api/comandas/${num}/ultima-rodada`);
    if (lancComandaNumero !== num) return;
    ultimaRodada = (j && Array.isArray(j.itens) && j.itens.length) ? j : null;
  } catch { ultimaRodada = null; } // 404 backend antigo: sem botão, sem quebrar
  const wrap = document.getElementById('repetir-wrap');
  if (wrap && lancComandaNumero === num) wrap.innerHTML = botaoRepetirHtml(num);
}
function repetirRodadaForm(num) {
  if (!ultimaRodada || !ultimaRodada.itens?.length) return;
  abrirModal(`<h3>Repetir última rodada na #${num}?</h3>
    ${ultimaRodada.itens.map(i => `<div class="item"><span>${i.qtd}x ${esc(i.produtoNome)}${i.opcao ? ' (' + esc(i.opcao) + ')' : ''}</span><b>${R$(i.subtotalCentavos)}</b></div>`).join('')}
    <p class="u-my-12">Total da rodada: <b class="big">${R$(ultimaRodada.totalCentavos)}</b></p>
    <div class="row"><button type="button" class="sec" data-acao="fecharModal">Voltar</button>
    <button type="button" id="btn-confirmar-repetir" data-acao="confirmarRepetirRodada" data-num="${num}">Repetir rodada</button></div>`);
}
async function confirmarRepetirRodada(num) {
  const btn = document.getElementById('btn-confirmar-repetir');
  if (btn) btn.disabled = true;
  try {
    const chave = window.FilaOffline ? FilaOffline.gerarChaveIdempotencia()
      : (crypto.randomUUID ? crypto.randomUUID() : 'chave-' + Date.now() + '-' + Math.random().toString(16).slice(2));
    const j = await api(`/api/comandas/${num}/repetir-rodada`, {
      method: 'POST', timeoutMs: 12000,
      body: JSON.stringify({ chaveIdempotencia: chave }),
    });
    fecharModal();
    vibrar();
    const total = j.comanda ? j.comanda.subtotalRestanteCentavos : null;
    showMsg(`↻ Rodada repetida na #${num}${j.totalCentavos != null ? ' • ' + R$(j.totalCentavos) : ''}${total != null ? ' • Total da comanda ' + R$(total) : ''}`, true);
    if (j.comanda) {
      comandasCache = comandasCache.map(x => x.numero === num ? j.comanda : x);
      if (comandaAtual && comandaAtual.numero === num) renderDetalhe(j.comanda, false);
    } else if (comandaAtual && comandaAtual.numero === num) verComanda(num, false);
    carregar();
    carregarAtalhos();
  } catch (e) {
    if (btn) btn.disabled = false;
    if (e.status === 404) { fecharModal(); showMsg('Repetir rodada ainda não está disponível neste servidor. Lance os itens pela aba.'); }
    else if (e.rede) showMsg('Sem conexão: a rodada NÃO foi repetida. Tente de novo quando a rede voltar (não entra na fila para não duplicar).');
    else showMsg(erroAmigavel(e));
  }
}

// Corpo do lançador: busca -> resultados; sem aba -> favoritos/
// recentes + LISTA DAS ABAS; dentro da aba -> só aquela classe.
function renderCorpo(num) {
  const corpo = document.getElementById('lanc-corpo');
  if (!corpo) return;
  const busca = semAcento(lancBusca.trim());
  corpo.dataset.dentroAba = lancCategoria ? '1' : '';
  if (busca) {
    const achados = produtosCache.filter(p => p.ativo && semAcento(p.nome).includes(busca));
    corpo.innerHTML = `<div class="sec-titulo">Resultados (${achados.length})</div>
      <div class="prod-grid">${achados.map(p => cardProduto(p, num)).join('') ||
        '<div class="vazio"><b>Nada encontrado</b>Confira o nome ou volte para as abas.</div>'}</div>`;
    return;
  }
  if (!lancCategoria) {
    const cats = categoriasLancar();
    corpo.innerHTML = `
      ${fileirasAtalhosHtml(num)}
      <div class="sec-titulo">Escolha a aba</div>
      <div>${cats.map(c => {
        const n = produtosCache.filter(p => p.ativo && abaDe(p) === c).length;
        return `<button type="button" class="aba-btn" data-acao="entrarAba" data-categoria="${c}" data-num="${num}" aria-label="Entrar na aba ${rotuloAba(c)}, ${n} itens"><span><b>${rotuloAba(c)}</b><small>${n} ${n === 1 ? 'item' : 'itens'}</small></span><span class="aba-seta" aria-hidden="true">›</span></button>`;
      }).join('')}</div>`;
    return;
  }
  const ps = produtosCache.filter(p => p.ativo && abaDe(p) === lancCategoria);
  corpo.innerHTML = `
    <button type="button" class="chip btn-voltar" data-acao="voltarAbas" data-num="${num}" aria-label="Voltar para a lista de abas">← Abas</button>
    <div class="sec-titulo">${rotuloAba(lancCategoria)} (${ps.length})</div>
    <div class="prod-grid">${ps.map(p => cardProduto(p, num)).join('') ||
      '<div class="vazio"><b>Aba vazia</b>Nenhum produto ativo nesta classe.</div>'}</div>`;
}
function entrarAba(categoria, num) {
  lancCategoria = categoria;
  renderCorpo(num);
}
function voltarAbas(num) {
  lancCategoria = null;
  lancSel = null; lancOpcao = '';
  renderCorpo(num);
  renderBarra(num);
}
// Busca com debounce curto: digitar não reconstrói a tela a cada tecla
// e o foco fica no campo (só o corpo muda).
function buscaProduto(num, valor) {
  lancBusca = valor;
  clearTimeout(buscaTimer);
  buscaTimer = setTimeout(() => { if (lancComandaNumero === num) renderCorpo(num); }, 120);
}
function buscaPorVoz(num) {
  const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Reconhecimento) return;
  const btn = document.getElementById('btn-voz');
  try {
    const rec = new Reconhecimento();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    if (btn) { btn.classList.add('ouvindo'); btn.setAttribute('aria-label', 'Ouvindo... fale o nome do produto'); }
    rec.onresult = (evento) => {
      const texto = evento.results?.[0]?.[0]?.transcript || '';
      if (texto && lancComandaNumero === num) {
        lancBusca = texto.trim();
        const campo = document.getElementById('lc-busca');
        if (campo) campo.value = lancBusca;
        renderCorpo(num);
      }
    };
    rec.onerror = () => showMsg('Não consegui ouvir. Tente de novo ou digite a busca.');
    rec.onend = () => { if (btn) { btn.classList.remove('ouvindo'); btn.setAttribute('aria-label', 'Buscar produto por voz'); } };
    rec.start();
  } catch { showMsg('Busca por voz indisponível neste aparelho.'); }
}

// ---- Barra fixa de confirmação ----
function renderBarra(num) {
  const wrap = document.getElementById('barra-wrap');
  if (!wrap) return;
  const sel = lancSel ? produtosCache.find(p => p.id === lancSel) : null;
  if (!sel) { wrap.innerHTML = ''; document.documentElement.style.setProperty('--barra-h', '0px'); return; }
  const opcs = opcoesDoProduto(sel.id);
  const obsAtual = document.getElementById('lc-obs')?.value || '';
  wrap.innerHTML = `<div id="barra-lancar" class="barra-lancar" role="region" aria-label="Confirmar lançamento">
    <div class="barra-topo">
      <div class="barra-nome"><b>${esc(sel.nome)}</b> <span class="muted barra-preco-un">${R$(sel.precoCentavos)} un.</span></div>
      <button type="button" class="sec u-alvo-quadrado" data-acao="limparSelecao" data-num="${num}" aria-label="Cancelar seleção">✕</button>
    </div>
    ${opcs.length ? `<div class="sec-titulo u-m-10-0-6">Mistura</div>
      <div class="barra-misturas" role="group" aria-label="Escolha a mistura">${opcs.map(o =>
        `<button type="button" class="opcao-chip${lancOpcao === o ? ' on' : ''}" data-opcao="${esc(o)}" aria-pressed="${lancOpcao === o}"
          data-acao="escolherOpcao" data-num="${num}">${esc(o)}</button>`).join('')}</div>
      <p class="aviso-mistura" id="aviso-mistura" ${lancOpcao ? 'hidden' : ''}>⚠ Escolha a mistura para confirmar.</p>` : ''}
    <div class="preset-qtd" role="group" aria-label="Quantidade rápida">
      ${[1, 2, 3, 4].map(q => `<button type="button" data-preset-qtd="${q}" class="${lancQtd === q ? 'on' : ''}" aria-pressed="${lancQtd === q}" data-acao="definirQtd" data-qtd="${q}" data-num="${num}">${q}x</button>`).join('')}
    </div>
    <div class="barra-qtd-obs">
      <div class="stepper">
        <button type="button" class="sec" data-acao="mudarQtd" data-d="-1" data-num="${num}" aria-label="Diminuir quantidade">−</button>
        <span class="qtd" id="lc-qtd-txt" aria-live="polite">${lancQtd}x</span>
        <button type="button" class="sec" data-acao="mudarQtd" data-d="1" data-num="${num}" aria-label="Aumentar quantidade">+</button>
      </div>
      <input id="lc-obs" placeholder="Obs (opcional)" aria-label="Observação opcional" value="${esc(obsAtual)}">
    </div>
    <button type="button" class="wide btn-lancar" id="btn-lancar" data-acao="lancarSelecionado" data-num="${num}"></button>
  </div>`;
  atualizarBarra(num);
  medirBarraDepois();
}
// Atualiza SÓ textos/classes da barra (mistura, qtd, confirmar).
function atualizarBarra(num) {
  const sel = lancSel ? produtosCache.find(p => p.id === lancSel) : null;
  if (!sel) return;
  document.querySelectorAll('[data-opcao]').forEach(b => {
    const on = b.dataset.opcao === lancOpcao;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  const aviso = document.getElementById('aviso-mistura');
  if (aviso) aviso.hidden = !!lancOpcao;
  document.querySelectorAll('[data-preset-qtd]').forEach(b => {
    const on = Number(b.dataset.presetQtd) === lancQtd;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  const qtdTxt = document.getElementById('lc-qtd-txt');
  if (qtdTxt) qtdTxt.textContent = lancQtd + 'x';
  const btn = document.getElementById('btn-lancar');
  if (btn) {
    const opcs = opcoesDoProduto(sel.id);
    const bloqueado = opcs.length > 0 && !lancOpcao;
    btn.disabled = bloqueado || lancando;
    btn.innerHTML = bloqueado
      ? 'Escolha a mistura acima<small>Confirmar libera depois da mistura</small>'
      : `Confirmar — ${lancQtd}x • ${R$(sel.precoCentavos * lancQtd)}<small>${esc(sel.nome)}${lancOpcao ? ' (' + esc(lancOpcao) + ')' : ''} • na comanda #${num}</small>`;
    btn.setAttribute('aria-label', bloqueado
      ? 'Escolha a mistura para confirmar'
      : `Confirmar ${lancQtd} vezes ${sel.nome} na comanda ${num}, ${R$(sel.precoCentavos * lancQtd)}`);
  }
}
function limparSelecao(num) {
  lancSel = null; lancOpcao = ''; lancQtd = 1;
  document.querySelectorAll('[data-prod-id].sel').forEach(el => el.classList.remove('sel'));
  renderBarra(num);
}
function tetoQtd() {
  const p = lancSel ? produtosCache.find(x => x.id === lancSel) : null;
  return p && controlaEstoque(p) ? Math.max(1, Math.min(99, p.estoque)) : 99;
}
function definirQtd(qtd, num) {
  lancQtd = Math.max(1, Math.min(tetoQtd(), qtd));
  atualizarBarra(num);
}
function mudarQtd(d, num) {
  lancQtd = Math.max(1, Math.min(tetoQtd(), lancQtd + d));
  atualizarBarra(num);
}
function escolherProduto(id, num, opcaoPreferida = '', qtdSugerida = 1) {
  if (lancando) return;
  // O clique que segue um toque longo nao desseleciona (vale mesmo
  // segurando mais de 1s: suprime o PRIMEIRO clique apos disparar).
  if (toqueLongoSuprimirClique) { toqueLongoSuprimirClique = false; return; }
  const p = produtosCache.find(x => x.id === id);
  if (!p || produtoEsgotado(p)) return;
  if (lancSel === id && !opcaoPreferida) { limparSelecao(num); return; }
  selecionarProduto(id, num, opcaoPreferida, qtdSugerida);
}
function selecionarProduto(id, num, opcaoPreferida = '', qtdSugerida = 1) {
  const p = produtosCache.find(x => x.id === id);
  if (!p) return;
  const trocou = lancSel !== id;
  lancSel = id;
  if (trocou) lancQtd = Math.max(1, Math.min(controlaEstoque(p) ? Math.max(1, p.estoque) : 99, Number(qtdSugerida) || 1));
  // Mistura: a do atalho/recente manda; senão a última usada neste
  // produto (servidor); senão nenhuma (Confirmar bloqueia e avisa).
  const opcs = opcoesDoProduto(id);
  const ultima = atalhosServidor.ultimasMisturas[id] ?? atalhosServidor.ultimasMisturas[String(id)] ?? '';
  lancOpcao = opcs.includes(opcaoPreferida) ? opcaoPreferida
    : opcs.includes(ultima) ? ultima : '';
  document.querySelectorAll('[data-prod-id]').forEach(el =>
    el.classList.toggle('sel', Number(el.dataset.prodId) === id));
  renderBarra(num);
}
// Toque longo no produto: soma 1 na quantidade da seleção (com
// vibração de feedback), sem disparar o clique de selecionar/desselecionar.
function inicioToqueLongo(evento, id, num) {
  fimToqueLongo();
  toqueLongoTimer = setTimeout(() => {
    toqueLongoSuprimirClique = true;
    setTimeout(() => { toqueLongoSuprimirClique = false; }, 3000);
    const p = produtosCache.find(x => x.id === id);
    if (!p || produtoEsgotado(p) || lancando) return;
    if (lancSel === id) {
      lancQtd = Math.min(tetoQtd(), lancQtd + 1);
      atualizarBarra(num);
    } else {
      selecionarProduto(id, num);
      lancQtd = Math.min(tetoQtd(), lancQtd + 1);
      atualizarBarra(num);
    }
    vibrar(60);
    showMsg(`${lancQtd}x ${p.nome} selecionado. Toque em Confirmar na barra.`, true);
  }, 500);
}
function fimToqueLongo() {
  if (toqueLongoTimer) { clearTimeout(toqueLongoTimer); toqueLongoTimer = null; }
}
function escolherOpcao(opcao, num) {
  lancOpcao = opcao;
  atualizarBarra(num);
}
function lancarSelecionado(num) {
  if (!lancSel) { showMsg('Toque num produto pra lançar.'); return; }
  const opcs = opcoesDoProduto(lancSel);
  if (opcs.length > 0 && !lancOpcao) { showMsg('Escolha uma mistura antes de confirmar.'); return; }
  lancarAgora(num, lancSel, lancOpcao);
}
async function lancarAgora(num, produtoId, opcao) {
  if (lancando) return;
  const p = produtosCache.find(x => x.id === produtoId);
  if (!p) return;
  lancando = true;
  atualizarBarra(num);
  const obs = (document.getElementById('lc-obs')?.value || '').trim();
  const qtd = lancQtd;
  // Todo lançamento nasce com chave de idempotência (UUID do aparelho)
  // e rodadaId da visita — online ou offline é o MESMO caminho. Se a
  // rede cair no meio, entra na fila com a mesma chave e o servidor
  // deduplica o reenvio: nunca duplica item nem estoque.
  let pendente = null;
  const concluirLocal = () => {
    recentes = [produtoId, ...recentes.filter(id => id !== produtoId)].slice(0, 12);
    if (opcao) atalhosServidor.ultimasMisturas[produtoId] = opcao;
    lancQtd = 1; lancSel = null; lancOpcao = '';
  };
  try {
    pendente = FilaOffline.criarLancamentoPendente({
      comandaNumero: num, produtoId, produtoNome: p.nome, qtd,
      opcao: opcao || '', obs, login: eu.login,
      rodadaId: lancRodadaId || undefined,
      precoUnitCentavos: p.precoCentavos,
    });
    // UI otimista: o item temporário aparece na hora no detalhe.
    itensEnviando.push({ chave: pendente.chave, comandaNumero: num, produtoNome: p.nome,
                         qtd, opcao: opcao || '', precoUnitCentavos: p.precoCentavos });
    renderOtimmistas(num);
    if (!navigator.onLine) { const e = new Error('offline'); e.rede = true; throw e; }
    const j = await api(`/api/comandas/${num}/itens`, {
      method: 'POST', timeoutMs: 12000,
      body: JSON.stringify({ produtoId, qtd, obs, opcao: opcao || undefined,
                             chaveIdempotencia: pendente.chave,
                             ...(lancRodadaId ? { rodadaId: lancRodadaId } : {}) }),
    });
    itensEnviando = itensEnviando.filter(i => i.chave !== pendente.chave);
    concluirLocal();
    vibrar();
    const totalComanda = j.comanda ? j.comanda.subtotalRestanteCentavos : null;
    // Desfazer por 30s (só online confirmado; offline não promete).
    showMsg(`✓ ${qtd}x ${p.nome}${opcao ? ' (' + opcao + ')' : ''} na #${num}${totalComanda != null ? ' • Total ' + R$(totalComanda) : ''}`, true,
      j.itemId ? { acaoTexto: 'Desfazer', duracaoMs: 30000,
                   onAcao: () => desfazerLancamento(j.itemId, num) } : {});
    if (j.comanda) {
      comandasCache = comandasCache.some(x => x.numero === num)
        ? comandasCache.map(x => x.numero === num ? j.comanda : x) : [...comandasCache, j.comanda];
      salvarEstadoLocal({ comandas: comandasCache });
      // So reconcilia a tela se o garcom ainda esta NESTA comanda
      // (trocou pelo chip enquanto enviava: nao joga ele de volta).
      if (lancComandaNumero === num && comandaAtual && comandaAtual.numero === num)
        renderDetalhe(j.comanda, false);
    } else if (lancComandaNumero === num) {
      renderOtimmistas(num);
      verComanda(num, false);
    }
    carregar(); // estoque/lista em segundo plano
    carregarUltimaRodada(num);
    carregarAtalhos();
  } catch (e) {
    itensEnviando = itensEnviando.filter(i => !pendente || i.chave !== pendente.chave);
    if (e.rede && pendente) {
      // Sem rede: guarda na fila persistente deste aparelho. A venda
      // não se perde; o item fica visível como PENDENTE OFFLINE.
      await enfileirarLancamento(pendente);
      concluirLocal();
      servidorInalcancavel = true; atualizarBannerOffline();
      showMsg(`📴 Sem conexão: ${qtd}x ${p.nome}${opcao ? ' (' + opcao + ')' : ''} guardado neste aparelho para a comanda #${num}. Será enviado ao reconectar.`);
      document.querySelectorAll('[data-prod-id].sel').forEach(el => el.classList.remove('sel'));
      renderBarra(num);
      renderOtimmistas(num);
      if (!lancCategoria && !lancBusca.trim()) renderCorpo(num);
    } else {
      // Erro de negócio (sem estoque, comanda fechada, mistura
      // inválida): mostra na hora, NÃO enfileira.
      renderOtimmistas(num);
      showMsg(erroAmigavel(e));
    }
  } finally {
    lancando = false;
    atualizarBarra(num);
  }
}
async function desfazerLancamento(itemId, num) {
  try {
    const j = await api(`/api/itens/${itemId}/desfazer`, { method: 'POST', body: JSON.stringify({}) });
    vibrar();
    showMsg('Lançamento desfeito. Estoque devolvido.', true);
    if (j.comanda) {
      comandasCache = comandasCache.map(x => x.numero === num ? j.comanda : x);
      if (comandaAtual && comandaAtual.numero === num) renderDetalhe(j.comanda, false);
    } else if (comandaAtual && comandaAtual.numero === num) verComanda(num, false);
    carregar();
    carregarUltimaRodada(num);
  } catch (e) {
    if (e.status === 404) showMsg('Desfazer ainda não está disponível neste servidor. Peça ao caixa para cancelar o item.');
    else showMsg(erroAmigavel(e));
  }
}
function cancelarItem(id, num) {
  const motivos = ['Cliente desistiu', 'Pedido errado', 'Produto em falta', 'Erro de lançamento'];
  abrirModal(`<h3>Cancelar item</h3>
    <p class="muted u-mb-10">O estoque volta automaticamente.</p>
    <div class="motivos">${motivos.map(m => `<button type="button" class="chip" data-acao="preencherMotivo" data-motivo="${esc(m)}">${m}</button>`).join('')}</div>
    <label>Motivo (obrigatório)</label><input id="md-motivo" placeholder="Ex.: cliente desistiu">
    <div class="row"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button class="danger" data-acao="comGuard" data-fn="confirmarCancelar" data-id="${id}" data-num="${num}">Cancelar item</button></div>`);
}
async function confirmarCancelar(id, num) {
  const motivo = (document.getElementById('md-motivo')?.value || '').trim();
  if (!motivo) { showMsg('Escreva o motivo do cancelamento.'); return; }
  try { await api(`/api/itens/${id}/cancelar`, { method: 'POST', body: JSON.stringify({ motivo }) }); fecharModal(); showMsg('Item cancelado. Estoque devolvido.', true); await carregar(); verComanda(num, false); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
function transferirItem(id, qtdMax, num) {
  abrirModal(`<h3>Transferir item</h3>
    <p class="muted u-mb-10">O preço original é preservado na comanda de destino.</p>
    <label>Comanda de destino (número)</label><input id="md-dest" type="number" inputmode="numeric" placeholder="Ex.: 12">
    <label>Quantidade (máx ${qtdMax})</label>
    <div class="stepper"><button type="button" class="sec" data-acao="mdQtd" data-d="-1" data-max="${qtdMax}">−</button><span class="qtd" id="md-qtd-txt">${qtdMax}x</span><button type="button" class="sec" data-acao="mdQtd" data-d="1" data-max="${qtdMax}">+</button></div>
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="confirmarTransferir" data-id="${id}" data-qtd-max="${qtdMax}" data-num="${num}">Transferir</button></div>`);
}
function mdQtd(d, max) {
  const el = document.getElementById('md-qtd-txt');
  const cur = parseInt((el?.textContent || '1').replace('x', ''), 10) || 1;
  el.textContent = Math.max(1, Math.min(max, cur + d)) + 'x';
}
async function confirmarTransferir(id, qtdMax, num) {
  const dest = Number(document.getElementById('md-dest')?.value);
  const qtd = parseInt((document.getElementById('md-qtd-txt')?.textContent || '1').replace('x', ''), 10) || 0;
  if (!dest) { showMsg('Informe o número da comanda de destino.'); return; }
  if (!qtd || qtd > qtdMax) { showMsg('Quantidade inválida.'); return; }
  try { await api(`/api/comandas/${num}/transferir`, { method: 'POST', body: JSON.stringify({ itemId: id, qtd, destinoNumero: dest }) }); fecharModal(); showMsg('Transferido! Preço original preservado.', true); await carregar(); verComanda(num, false); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
function juntarForm(num) {
  abrirModal(`<h3>Juntar comandas</h3>
    <p class="muted u-mb-10">Todos os itens desta comanda passam para a outra. Esta comanda fecha como JUNTADA.</p>
    <label>Comanda de destino (número)</label><input id="md-juntar-dest" type="number" inputmode="numeric" placeholder="Ex.: 12">
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="confirmarJuntar" data-num="${num}">Juntar</button></div>`);
}
async function confirmarJuntar(num) {
  const dest = Number(document.getElementById('md-juntar-dest')?.value);
  if (!dest || dest === num) { showMsg('Informe um número de comanda válido e diferente desta.'); return; }
  try { const j = await api(`/api/comandas/${num}/juntar`, { method: 'POST', body: JSON.stringify({ destinoNumero: dest }) }); fecharModal(); showMsg(`Juntada! ${j.movidos} ${j.movidos === 1 ? 'item' : 'itens'} foram para a #${dest}.`, true); fecharDetalhe(); carregar(); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
async function carregarVendas() {
  try {
    const v = await api('/api/minhas-vendas');
    document.getElementById('minhas-vendas').innerHTML = `<div class="card"><h2>MINHAS VENDAS — ${v.mes}</h2>
      <p class="big">${R$(v.totalVendidoCentavos)}</p><p class="muted">Comandas atendidas: ${v.comandasAtendidas} • Comissão ${v.taxaComissao}%: <b>${R$(v.comissaoCentavos)}</b></p>
      <p class="muted u-mt-8">Base: ${esc(v.base)}</p>
      <h2 class="u-mt-14">Por dia</h2>${Object.entries(v.vendasPorDiaCentavos).map(([d, t]) => `<div class="item"><span>${d}</span><span>${R$(t)}</span></div>`).join('') || '<p class="muted">Sem vendas no mês.</p>'}
      <h2 class="u-mt-14">Histórico</h2>${v.historico.map(c => `<div class="item"><span>#${c.numero} ${esc(c.cliente)}</span><span>seus itens ${R$(c.subtotalGarcomCentavos)} <small>(total ${R$(c.totalFinalCentavos)})</small></span></div>`).join('') || '<p class="muted">Sem vendas no mês.</p>'}
    </div>`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function carregarRelatorios() {
  const el = document.getElementById('relatorios');
  el.innerHTML = `<div class="card"><h2>Relatórios</h2>
    <div class="row"><div><label>De</label><input id="rel-de" type="date"></div><div><label>Até</label><input id="rel-ate" type="date"></div></div>
    <label>Funcionário (login, vazio = todos)</label><input id="rel-func" placeholder="ex.: garcom">
    <button class="wide" data-acao="buscarRelatorios">Buscar</button><div id="rel-res"></div>
    <h2 class="u-mt-14">Exportar CSV (Excel)</h2>
    <div class="row"><button class="sec" data-acao="baixarCsv" data-rota="/api/export/comandas.csv" data-nome="nox-aurea-comandas-fechadas.csv">Comandas fechadas</button>
    <button class="sec" data-acao="baixarCsv" data-rota="/api/export/funcionarios.csv" data-nome="nox-aurea-funcionarios.csv">Por funcionário</button></div>
    <div class="row u-mt-8"><button class="sec" data-acao="baixarCsv" data-rota="/api/export/produtos.csv" data-nome="nox-aurea-produtos-vendidos.csv">Produtos vendidos</button>
    <button class="sec" data-acao="baixarCsv" data-rota="/api/export/fiado.csv" data-nome="nox-aurea-fiado-em-aberto.csv">Fiado em aberto</button></div>
    <p class="muted">Usa o período De/Até acima.</p></div>
  ${eu.perfil === 'ADMINISTRADOR' ? `<div class="card"><h2>Backup e restauração</h2>
    <p class="muted">O plano gratuito apaga os dados quando o serviço reinicia. Baixe o backup sempre que fechar o caixa.</p>
    <button class="wide" data-acao="baixarBackup">Baixar backup (tudo)</button>
    <label class="u-mt-10">Restaurar de um arquivo de backup</label><input id="bk-arquivo" type="file" accept=".json,application/json">
    <button class="wide sec" data-acao="restaurarBackup">Restaurar backup</button>
    <div id="backup-status" class="muted u-mt-10"></div></div>` : ''}`;
  if (eu.perfil === 'ADMINISTRADOR') api('/api/backup/status').then(st => {
    const el = document.getElementById('backup-status');
    if (el) el.innerHTML = st.ultimo
      ? `Último backup: ${esc(st.ultimo.data)} por ${esc(st.ultimo.quem)} (${st.ultimo.tamanhoBytes} bytes) • ${st.totalBackups} registrado(s)${st.alerta ? ' • <b>⚠ mais de 7 dias!</b>' : ''}`
      : 'Nenhum backup gerado ainda. ⚠';
  }).catch(() => {});
  buscarRelatorios();
}
let backupPendente = null;
async function baixarBackup() {
  try {
    const b = await api('/api/backup');
    const nome = 'nox-aurea-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = nome; a.click();
    URL.revokeObjectURL(url);
    showMsg('Backup baixado e registrado: ' + nome, true); checarBannerBackup(); carregarRelatorios();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function restaurarBackup() {
  const arq = document.getElementById('bk-arquivo')?.files?.[0];
  if (!arq) { showMsg('Escolha o arquivo de backup primeiro.'); return; }
  try { backupPendente = JSON.parse(await arq.text()); }
  catch { showMsg('Esse arquivo não é um backup válido.'); return; }
  abrirModal(`<h3>Restaurar backup?</h3>
    <p class="muted u-mb-10">Isso APAGA tudo o que está no app agora (comandas, produtos, usuários) e coloca os dados do arquivo no lugar. Não dá para desfazer.</p>
    <div class="row"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button class="danger" data-acao="confirmarRestaurar">Sim, restaurar</button></div>`);
}
async function confirmarRestaurar() {
  if (!backupPendente) return;
  try { await api('/api/restore', { method: 'POST', body: JSON.stringify(backupPendente) }); backupPendente = null; fecharModal(); showMsg('Backup restaurado!', true); carregarRelatorios(); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
async function buscarRelatorios() {
  try {
    const q = new URLSearchParams({ de: document.getElementById('rel-de')?.value || '', ate: document.getElementById('rel-ate')?.value || '', funcionario: document.getElementById('rel-func')?.value || '' });
    const r = await api('/api/relatorios?' + q);
    document.getElementById('rel-res').innerHTML = `
      <p class="u-mt-10">Abertas: <b>${r.abertas.qtd}</b> • parcial ${R$(r.abertas.totalParcialCentavos)}</p>
      <p>Fechadas: <b>${r.fechadas.qtd}</b> • total ${R$(r.fechadas.totalCentavos)}</p>
      ${Object.entries(r.fechadas.porFormaCentavos).map(([f, t]) => `<div class="item"><span>${esc(f)}</span><span>${R$(t)}</span></div>`).join('')}
      <p>Cancelados: <b>${r.cancelados.qtd}</b> itens • ${R$(r.cancelados.valorCentavos)}</p>
      <p>Caixa (sem fiado): <b>${R$(r.caixaCentavos)}</b></p>`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
let produtosBusca = '';
let produtosOrdem = 'nome';
function renderListaProdutosAdmin() {
  const el = document.getElementById('produtos-lista');
  if (!el) return;
  const termo = semAcento(produtosBusca.trim());
  let ps = produtosCache.filter(prod => !termo ||
    semAcento(prod.nome).includes(termo) || semAcento(prod.categoria).includes(termo));
  const ordenadores = {
    'nome': (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
    'preco-desc': (a, b) => b.precoCentavos - a.precoCentavos,
    'preco-asc': (a, b) => a.precoCentavos - b.precoCentavos,
    'estoque-asc': (a, b) => a.estoque - b.estoque,
    'margem-desc': (a, b) => (b.margemCentavos ?? -Infinity) - (a.margemCentavos ?? -Infinity),
  };
  ps = [...ps].sort(ordenadores[produtosOrdem] || ordenadores.nome);
  el.innerHTML = ps.map(prod => `<div class="item"><span>${esc(prod.nome)} <small>${esc(prod.categoria)} • est. ${prod.estoque}${prod.estoqueBaixo ? ' <span class="baixo-estoque">⚠ BAIXO (mín. ' + prod.estoqueMinimo + ')</span>' : ''}
      ${prod.precoCustoCentavos != null ? `<br>custo ${R$(prod.precoCustoCentavos)} • margem ${R$(prod.margemCentavos)} (${prod.margemPercentual}%)` : '<br>sem custo cadastrado'}</small></span>
      <span class="u-direita">${R$(prod.precoCentavos)}<br>
      <button class="sec u-alvo-52" data-acao="editarProdutoForm" data-id="${prod.id}">Editar</button></span></div>`).join('')
    || '<div class="vazio"><b>Nenhum produto encontrado</b>Ajuste a busca.</div>';
}
async function carregarProdutos() {
  const el = document.getElementById('produtos');
  if (el && !el.innerHTML.trim()) el.innerHTML = '<div class="skeleton" aria-hidden="true"></div><div class="skeleton" aria-hidden="true"></div>';
  try {
    const ps = await api('/api/produtos');
    produtosCache = ps;
    document.getElementById('produtos').innerHTML = `<div class="card"><h2>Produtos e estoque (ADMIN)</h2>
      <div class="lista-controles">
        <input type="search" placeholder="Buscar produto ou categoria..." aria-label="Buscar produto" value="${esc(produtosBusca)}"
          data-acao-input="buscarProdutosAdmin">
        <select aria-label="Ordenar produtos" data-acao-change="ordenarProdutosAdmin">
          <option value="nome" ${produtosOrdem === 'nome' ? 'selected' : ''}>Nome</option>
          <option value="preco-desc" ${produtosOrdem === 'preco-desc' ? 'selected' : ''}>Maior preço</option>
          <option value="preco-asc" ${produtosOrdem === 'preco-asc' ? 'selected' : ''}>Menor preço</option>
          <option value="estoque-asc" ${produtosOrdem === 'estoque-asc' ? 'selected' : ''}>Menor estoque</option>
          <option value="margem-desc" ${produtosOrdem === 'margem-desc' ? 'selected' : ''}>Maior margem</option>
        </select>
      </div>
      <div id="produtos-lista"></div>
      <label class="u-mt-10">Entrada de estoque — ID do produto</label><input id="est-id" type="number"><label>Quantidade</label><input id="est-qtd" type="number">
      <button class="wide" data-acao="entradaEstoque">Dar entrada</button></div>
    <div class="card"><h2>Inventário rápido (contagem em lote)</h2>
      <p class="muted">Confira a prateleira, ajuste os números e salve tudo de uma vez. As diferenças ficam no histórico.</p>
      ${ps.filter(prod => prod.ativo).map(prod => `<div class="item"><span>${esc(prod.nome)} <small>atual ${prod.estoque}</small></span>
        <input class="inv-contagem u-campo-curto" data-id="${prod.id}" type="number" min="0" value="${prod.estoque}" aria-label="Contagem de ${esc(prod.nome)}"></div>`).join('')}
      <button class="wide" data-acao="comGuard" data-fn="salvarInventario">Salvar contagem</button></div>
    <div class="card"><h2>Margem dos produtos vendidos</h2>
      <div class="row"><div><label>De</label><input id="mg-de" type="date"></div>
      <div><label>Até</label><input id="mg-ate" type="date"></div></div>
      <button class="wide" data-acao="buscarMargem">Ver margem</button><div id="mg-res"></div></div>`;
    renderListaProdutosAdmin();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
function editarProdutoForm(id) {
  const p = produtosCache.find(x => x.id === id);
  if (!p) return;
  abrirModal(`<h3>Editar produto</h3>
    <label>Nome</label><input id="md-pr-nome" value="${esc(p.nome)}">
    <label>Categoria</label><input id="md-pr-cat" value="${esc(p.categoria)}">
    <label>Preço de venda R$</label><input id="md-pr-preco" type="text" inputmode="decimal" value="${reaisTxt(p.precoCentavos)}">
    <label>Preço de custo R$ (vazio = sem custo)</label><input id="md-pr-custo" type="text" inputmode="decimal" value="${p.precoCustoCentavos != null ? reaisTxt(p.precoCustoCentavos) : ''}">
    <label>Estoque</label><input id="md-pr-est" type="number" min="0" value="${p.estoque}">
    <label>Estoque mínimo</label><input id="md-pr-min" type="number" min="0" value="${p.estoqueMinimo}">
    <label>Ativo?</label><select id="md-pr-ativo"><option value="1" ${p.ativo ? 'selected' : ''}>Sim</option><option value="0" ${!p.ativo ? 'selected' : ''}>Não</option></select>
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="salvarProduto" data-id="${id}">Salvar</button></div>`);
}
async function salvarProduto(id) {
  const custoTxt = document.getElementById('md-pr-custo').value.trim();
  try {
    await api('/api/produtos/' + id, { method: 'PUT', body: JSON.stringify({
      nome: document.getElementById('md-pr-nome').value,
      categoria: document.getElementById('md-pr-cat').value,
      precoCentavos: parseReais(document.getElementById('md-pr-preco').value),
      precoCustoCentavos: custoTxt ? parseReais(custoTxt) : null,
      estoque: Number(document.getElementById('md-pr-est').value),
      estoqueMinimo: Number(document.getElementById('md-pr-min').value),
      ativo: document.getElementById('md-pr-ativo').value === '1',
    }) });
    fecharModal(); showMsg('Produto salvo!', true); carregarProdutos();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function salvarInventario() {
  const campos = [...document.querySelectorAll('.inv-contagem')];
  const invalido = campos.find(el => el.value.trim() === ''
    || !Number.isInteger(Number(el.value)) || Number(el.value) < 0);
  if (invalido) {
    showMsg('Tem contagem vazia ou inválida no inventário. Confira antes de salvar (campo vazio não vira zero).');
    invalido.focus(); invalido.scrollIntoView({ block: 'center' });
    return;
  }
  const contagens = campos
    .map(el => ({ produtoId: Number(el.dataset.id), quantidade: Number(el.value) }));
  try {
    const j = await api('/api/produtos/inventario', { method: 'POST', body: JSON.stringify({ contagens }) });
    const difs = j.diferencas.filter(d => d.diferenca !== 0);
    showMsg(difs.length ? `Inventário salvo! ${difs.length} diferença(s) registrada(s).` : 'Inventário salvo! Nenhuma diferença.', true);
    carregarProdutos();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function buscarMargem() {
  try {
    const q = new URLSearchParams({ de: document.getElementById('mg-de')?.value || '', ate: document.getElementById('mg-ate')?.value || '' });
    const m = await api('/api/relatorios/margem?' + q);
    document.getElementById('mg-res').innerHTML = `
      <p class="u-mt-10">Receita <b>${R$(m.totais.receitaCentavos)}</b> • Custo estimado ${R$(m.totais.custoCentavos)} •
      Margem <b>${R$(m.totais.margemCentavos)}</b>${m.totais.produtosSemCusto ? ` • ${m.totais.produtosSemCusto} produto(s) sem custo` : ''}</p>
      ${m.produtos.map(pr => `<div class="item"><span>${esc(pr.nome)} <small>${pr.qtd}x</small></span>
        <span>${R$(pr.receitaCentavos)}${pr.semCusto ? ' <small>(sem custo)</small>' : ` • margem ${R$(pr.margemCentavos)} (${pr.margemPercentual}%)`}</span></div>`).join('')
        || '<p class="muted">Nada vendido no período.</p>'}`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function entradaEstoque() {
  try { await api(`/api/produtos/${document.getElementById('est-id').value}/entrada`, { method: 'POST', body: JSON.stringify({ qtd: Number(document.getElementById('est-qtd').value) }) }); showMsg('Entrada registrada!', true); carregarProdutos(); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
let usuariosCache = [];
let usuariosBusca = '';
let usuariosOrdem = 'nome';
function renderListaUsuarios() {
  const el = document.getElementById('usuarios-lista');
  if (!el) return;
  const termo = semAcento(usuariosBusca.trim());
  let us = usuariosCache.filter(u => !termo ||
    semAcento(u.nome).includes(termo) || semAcento(u.login).includes(termo) ||
    semAcento(rotuloPerfil(u.perfil)).includes(termo));
  us = [...us].sort(usuariosOrdem === 'perfil'
    ? (a, b) => rotuloPerfil(a.perfil).localeCompare(rotuloPerfil(b.perfil), 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR')
    : (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  el.innerHTML = us.map(u => `<div class="item"><span>${esc(u.nome)} (${esc(u.login)}) — ${esc(rotuloPerfil(u.perfil))} ${u.bloqueado ? '<span class="badge red">BLOQUEADO</span>' : ''} ${u.ativo ? '' : '<span class="badge red">INATIVO</span>'}</span>
    <span>${u.bloqueado ? `<button class="sec u-alvo-52" data-acao="desbloquear" data-id="${u.id}">Desbloquear</button>` : ''}</span></div>`).join('')
    || '<div class="vazio"><b>Nenhum usuário encontrado</b>Ajuste a busca.</div>';
}
async function carregarUsuarios() {
  const el = document.getElementById('usuarios');
  if (el && !el.innerHTML.trim()) el.innerHTML = '<div class="skeleton" aria-hidden="true"></div>';
  try {
    usuariosCache = await api('/api/usuarios');
    document.getElementById('usuarios').innerHTML = `<div class="card"><h2>Usuários (ADMIN)</h2>
      <div class="lista-controles">
        <input type="search" placeholder="Buscar nome, login ou perfil..." aria-label="Buscar usuário" value="${esc(usuariosBusca)}"
          data-acao-input="buscarUsuariosAdmin">
        <select aria-label="Ordenar usuários" data-acao-change="ordenarUsuariosAdmin">
          <option value="nome" ${usuariosOrdem === 'nome' ? 'selected' : ''}>Nome</option>
          <option value="perfil" ${usuariosOrdem === 'perfil' ? 'selected' : ''}>Perfil</option>
        </select>
      </div>
      <div id="usuarios-lista"></div>
      <h2 class="u-mt-14">Criar usuário</h2>
      <label>Nome</label><input id="us-nome"><label>Login</label><input id="us-login" autocapitalize="none" autocorrect="off" spellcheck="false">
      <label>Perfil</label><select id="us-perfil"><option>GARCOM</option><option>CAIXA</option><option>ADMINISTRADOR</option><option>PORTARIA</option></select>
      <label>Senha (mín. 4; administrador mín. 8)</label><input id="us-senha" type="password">
      <button class="wide" data-acao="comGuard" data-fn="criarUsuario">Criar</button></div>`;
    renderListaUsuarios();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function criarUsuario() {
  try { await api('/api/usuarios', { method: 'POST', body: JSON.stringify({ nome: document.getElementById('us-nome').value, login: document.getElementById('us-login').value, senha: document.getElementById('us-senha').value, perfil: document.getElementById('us-perfil').value }) }); showMsg('Usuário criado! Ele troca a senha no primeiro acesso.', true); carregarUsuarios(); }
  catch (e) { showMsg(erroAmigavel(e)); }
}
async function desbloquear(id) { try { await api(`/api/usuarios/${id}/desbloquear`, { method: 'POST' }); showMsg('Desbloqueado!', true); carregarUsuarios(); } catch (e) { showMsg(erroAmigavel(e)); } }
// ================= DASHBOARD (CAIXA/ADMIN) =================
// Largura das barras do dashboard: o template guarda o percentual em
// data-largura-pct e aqui ele vira estilo via CSSOM (el.style), porque
// atributo de estilo inline é bloqueado pela CSP sem 'unsafe-inline';
// CSSOM a partir do JS externo é permitido e o visual é o mesmo.
function aplicarLargurasBarras(raiz) {
  (raiz || document).querySelectorAll('[data-largura-pct]').forEach(el => {
    const pct = Math.min(100, Math.max(0, Number(el.dataset.larguraPct) || 0));
    el.style.width = pct + '%';
  });
}
function barrasHtml(mapaCentavos) {
  const entradas = Object.entries(mapaCentavos || {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entradas.map(([, v]) => v));
  return entradas.map(([rotulo, v]) => `<div class="barra-linha">
    <div class="rotulo"><span>${esc(rotulo)}</span><b>${R$(v)}</b></div>
    <div class="barra"><div data-largura-pct="${Math.round(v / max * 100)}"></div></div></div>`).join('')
    || '<p class="muted">Sem dados no período.</p>';
}
// Gráfico de barras SVG próprio (sem biblioteca): vendas dos
// últimos 7 dias quando a API traz vendasUltimos7Dias.
function grafico7DiasHtml(dias) {
  const lista = (Array.isArray(dias) ? dias : []).slice(-7);
  if (!lista.length) return '';
  const max = Math.max(1, ...lista.map(d => Number(d.totalCentavos) || 0));
  const largura = 340, altura = 170, base = 138, topo = 26;
  const passo = largura / lista.length;
  const larguraBarra = Math.min(34, passo * 0.58);
  const rotuloDia = (dia) => {
    const m = String(dia || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(dia || '');
    const data = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return data.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
  };
  const barras = lista.map((d, i) => {
    const valor = Number(d.totalCentavos) || 0;
    const h = Math.max(2, Math.round((valor / max) * (base - topo)));
    const x = Math.round(i * passo + (passo - larguraBarra) / 2);
    const y = base - h;
    const hoje = i === lista.length - 1;
    return `<rect class="barra-svg${hoje ? ' hoje' : ''}" x="${x}" y="${y}" width="${Math.round(larguraBarra)}" height="${h}" rx="4"><title>${esc(String(d.dia || ''))}: ${R$(valor)}</title></rect>
      <text class="valor" x="${Math.round(i * passo + passo / 2)}" y="${y - 5}" text-anchor="middle">${valor ? Math.round(valor / 100) : ''}</text>
      <text x="${Math.round(i * passo + passo / 2)}" y="${base + 16}" text-anchor="middle">${esc(rotuloDia(d.dia))}</text>`;
  }).join('');
  return `<svg class="grafico7" viewBox="0 0 ${largura} ${altura}" role="img"
    aria-label="Gráfico de vendas dos últimos ${lista.length} dias, maior dia ${R$(max)}">
    <line class="grade" x1="0" y1="${topo}" x2="${largura}" y2="${topo}"></line>
    <line class="grade" x1="0" y1="${base}" x2="${largura}" y2="${base}"></line>
    ${barras}</svg>
    <p class="muted">Valores em R$ por dia (passe o dedo/mouse para o valor exato).</p>`;
}
async function carregarDashboard() {
  const el = document.getElementById('dashboard');
  if (el && !el.innerHTML.trim()) el.innerHTML = '<div class="skeleton" aria-hidden="true"></div><div class="skeleton" aria-hidden="true"></div>';
  try {
    const d = await api('/api/dashboard');
    document.getElementById('dashboard').innerHTML = `
    <div class="card"><h2>Dashboard</h2>
      <div class="kpis">
        <div class="kpi"><small>Vendas hoje (${d.hoje.comandas} comandas)</small><b>${R$(d.hoje.totalCentavos)}</b></div>
        <div class="kpi"><small>Vendas na semana</small><b>${R$(d.semana.totalCentavos)}</b></div>
        <div class="kpi"><small>Vendas no mês (${d.mes.comandas} comandas)</small><b>${R$(d.mes.totalCentavos)}</b></div>
        <div class="kpi"><small>Ticket médio do mês</small><b>${R$(d.mes.ticketMedioCentavos)}</b></div>
        <div class="kpi"><small>Comandas abertas (${d.abertas.qtd})</small><b>${R$(d.abertas.valorParcialCentavos)}</b></div>
        <div class="kpi"><small>Fiado em aberto (${d.fiado.clientesDevendo} cliente(s))</small><b>${R$(d.fiado.abertoCentavos)}</b></div>
        <div class="kpi"><small>Estoque baixo</small><b>${d.estoqueBaixo.qtd} produto(s)</b></div>
        <div class="kpi"><small>Caixa acumulado (sem fiado)</small><b>${R$(d.caixaCentavos)}</b></div>
      </div>
      <p class="muted u-mt-8">Fiado conta como venda pelo total fechado e aparece separado: vendido no fiado no mês ${R$(d.fiado.vendidoNoMesCentavos)}.</p>
    </div>
    ${Array.isArray(d.vendasUltimos7Dias) && d.vendasUltimos7Dias.length
      ? `<div class="card"><h2>Vendas dos últimos 7 dias</h2>${grafico7DiasHtml(d.vendasUltimos7Dias)}</div>` : ''}
    <div class="card"><h2>Vendas por forma de pagamento (mês)</h2>${barrasHtml(d.porFormaCentavos)}</div>
    <div class="card"><h2>Top 5 produtos do mês</h2>
      ${barrasHtml(Object.fromEntries(d.topProdutos.map(pr => [`${pr.nome} (${pr.qtd}x)`, pr.receitaCentavos])))}
    </div>
    <div class="card"><h2>Vendas e comissão por garçom (mês)</h2>
      ${d.porGarcom.map(g => `<div class="item"><span>${esc(g.nome)} (${esc(g.login)})</span>
        <span>${R$(g.vendasCentavos)} • comissão ${g.taxaComissao}%: <b>${R$(g.comissaoCentavos)}</b></span></div>`).join('')
        || '<p class="muted">Sem vendas de garçom no mês.</p>'}
    </div>
    ${d.estoqueBaixo.qtd ? `<div class="card"><h2>⚠ Estoque mínimo</h2>
      ${d.estoqueBaixo.produtos.map(pr => `<div class="item"><span>${esc(pr.nome)} <small>${esc(pr.categoria)}</small></span>
        <span class="baixo-estoque">${pr.estoque} (mín. ${pr.estoqueMinimo})</span></div>`).join('')}</div>` : ''}`;
    aplicarLargurasBarras(document.getElementById('dashboard'));
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// ================= CLIENTES E FIADO (CAIXA/ADMIN) =================
let clientesBusca = '';
let clientesOrdem = 'nome';
function renderListaClientes() {
  const el = document.getElementById('clientes-lista');
  if (!el) return;
  const termo = semAcento(clientesBusca.trim());
  let lista = clientesCache.filter(cl => !termo ||
    semAcento(cl.nome).includes(termo) || String(cl.telefone || '').includes(termo));
  lista = [...lista].sort(clientesOrdem === 'saldo'
    ? (a, b) => b.saldoFiadoCentavos - a.saldoFiadoCentavos
    : (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  el.innerHTML = lista.map(cl => `<div class="item"><span>${esc(cl.nome)} ${cl.ativo ? '' : '<span class="badge red">INATIVO</span>'}
      <small>${esc(cl.telefone || '')} • limite ${R$(cl.limiteFiadoCentavos)} • em aberto ${R$(cl.saldoFiadoCentavos)}</small></span>
      <span class="item-acoes">
        <button class="sec u-alvo-52" data-acao="extratoCliente" data-id="${cl.id}">Extrato</button>
        ${cl.saldoFiadoCentavos > 0 ? `<button class="u-alvo-52" data-acao="baixaForm" data-id="${cl.id}">Baixa</button>` : ''}
        <button class="sec u-alvo-52" data-acao="editarClienteForm" data-id="${cl.id}">Editar</button>
      </span></div>`).join('')
    || '<div class="vazio"><b>Nenhum cliente encontrado</b>Ajuste a busca ou cadastre abaixo.</div>';
}
async function carregarClientes() {
  const el = document.getElementById('clientes');
  if (el && !el.innerHTML.trim()) el.innerHTML = '<div class="skeleton" aria-hidden="true"></div>';
  try {
    clientesCache = await api('/api/clientes');
    const fiado = await api('/api/fiado');
    document.getElementById('clientes').innerHTML = `
    <div class="card"><h2>Fiado em aberto: ${R$(fiado.totalAbertoCentavos)}</h2>
      ${fiado.clientes.map(cl => `<div class="item"><span>${esc(cl.nome)} <small>${esc(cl.telefone || '')}</small></span>
        <span><b>${R$(cl.saldoFiadoCentavos)}</b> / limite ${R$(cl.limiteFiadoCentavos)}</span></div>`).join('')
        || '<p class="muted">Ninguém devendo. 🎉</p>'}
    </div>
    <div class="card"><h2>Clientes</h2>
      <div class="lista-controles">
        <input type="search" placeholder="Buscar nome ou telefone..." aria-label="Buscar cliente" value="${esc(clientesBusca)}"
          data-acao-input="buscarClientesAdmin">
        <select aria-label="Ordenar clientes" data-acao-change="ordenarClientesAdmin">
          <option value="nome" ${clientesOrdem === 'nome' ? 'selected' : ''}>Nome</option>
          <option value="saldo" ${clientesOrdem === 'saldo' ? 'selected' : ''}>Maior saldo</option>
        </select>
      </div>
      <div id="clientes-lista"></div>
      <h2 class="u-mt-14">Novo cliente</h2>
      <label>Nome</label><input id="cl-nome">
      <label>Telefone</label><input id="cl-telefone" inputmode="tel">
      <label>Limite de fiado R$</label><input id="cl-limite" type="text" inputmode="decimal" placeholder="Ex.: 200,00">
      <button class="wide" data-acao="comGuard" data-fn="criarCliente">Cadastrar cliente</button>
    </div>`;
    renderListaClientes();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function criarCliente() {
  try {
    await api('/api/clientes', { method: 'POST', body: JSON.stringify({
      nome: document.getElementById('cl-nome').value,
      telefone: document.getElementById('cl-telefone').value,
      limiteFiadoCentavos: parseReais(document.getElementById('cl-limite').value),
    }) });
    showMsg('Cliente cadastrado!', true); carregarClientes();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
function editarClienteForm(id) {
  const cl = clientesCache.find(x => x.id === id);
  if (!cl) return;
  abrirModal(`<h3>Editar cliente</h3>
    <label>Nome</label><input id="md-cl-nome" value="${esc(cl.nome)}">
    <label>Telefone</label><input id="md-cl-tel" value="${esc(cl.telefone || '')}">
    <label>Limite de fiado R$</label><input id="md-cl-limite" type="text" inputmode="decimal" value="${reaisTxt(cl.limiteFiadoCentavos)}">
    <label>Ativo?</label><select id="md-cl-ativo"><option value="1" ${cl.ativo ? 'selected' : ''}>Sim</option><option value="0" ${!cl.ativo ? 'selected' : ''}>Não</option></select>
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="salvarCliente" data-id="${id}">Salvar</button></div>`);
}
async function salvarCliente(id) {
  try {
    await api('/api/clientes/' + id, { method: 'PUT', body: JSON.stringify({
      nome: document.getElementById('md-cl-nome').value,
      telefone: document.getElementById('md-cl-tel').value,
      limiteFiadoCentavos: parseReais(document.getElementById('md-cl-limite').value),
      ativo: document.getElementById('md-cl-ativo').value === '1',
    }) });
    fecharModal(); showMsg('Cliente atualizado!', true); carregarClientes();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function extratoCliente(id) {
  try {
    const e = await api(`/api/clientes/${id}/extrato`);
    abrirModal(`<h3>Extrato — ${esc(e.cliente.nome)}</h3>
      <p class="u-mb-10">Saldo em aberto: <b>${R$(e.saldoFiadoCentavos)}</b> (limite ${R$(e.cliente.limiteFiadoCentavos)})</p>
      ${e.movimentos.map(m => `<div class="item"><span>${m.tipo === 'DEBITO' ? 'Débito' : 'Baixa ' + esc(m.forma || '')}
        ${m.comanda_numero ? 'comanda #' + m.comanda_numero : ''}<br><small>${esc(m.data || '')} • ${esc(m.registradoPorNome || m.registradoPor || '')}</small></span>
        <span>${m.tipo === 'DEBITO' ? '+' : '−'}${R$(m.valorCentavos)}<br><small>saldo ${R$(m.saldoAposCentavos)}</small></span></div>`).join('')
        || '<p class="muted">Sem movimentos.</p>'}
      <button class="wide" data-acao="fecharModal">Fechar</button>`);
  } catch (err) { showMsg(erroAmigavel(err)); }
}
function baixaForm(id) {
  const cl = clientesCache.find(x => x.id === id);
  if (!cl) return;
  abrirModal(`<h3>Baixa de fiado — ${esc(cl.nome)}</h3>
    <p class="muted u-mb-10">Em aberto: <b>${R$(cl.saldoFiadoCentavos)}</b>. Baixa parcial ou total.</p>
    <label>Valor pago R$</label><input id="md-baixa-valor" type="text" inputmode="decimal" value="${reaisTxt(cl.saldoFiadoCentavos)}">
    <label>Forma</label><select id="md-baixa-forma"><option>DINHEIRO</option><option>PIX</option><option>DEBITO</option><option>CREDITO</option></select>
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="confirmarBaixa" data-id="${id}">Registrar baixa</button></div>`);
}
async function confirmarBaixa(id) {
  try {
    const j = await api(`/api/clientes/${id}/baixas`, { method: 'POST', body: JSON.stringify({
      valorCentavos: parseReais(document.getElementById('md-baixa-valor').value),
      forma: document.getElementById('md-baixa-forma').value,
    }) });
    fecharModal(); showMsg(`Baixa registrada! Saldo: ${R$(j.saldoFiadoCentavos)}`, true); carregarClientes();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// ================= CONFIGURAÇÕES DA CASA (ADMIN) =================
async function carregarConfig() {
  try {
    const cfg = await api('/api/configuracoes');
    const nfce = await api('/api/configuracoes/nfce').catch(() => null);
    const estab = cfg.estabelecimento || {};
    const linkCardapio = location.origin + (estab.cardapioPath || '/cardapio');
    document.getElementById('configuracoes').innerHTML = `<div class="card"><h2>Configurações da casa</h2>
      <label>Nome do bar (recibo e cardápio)</label><input id="cfg-nome" value="${esc(cfg.nomeBar)}">
      <label>Taxa de serviço padrão %</label><input id="cfg-taxa" type="number" min="0" max="100" step="0.5" value="${cfg.taxaServicoPadraoPercentual}">
      <label>Comissão padrão % (usuário novo sem taxa)</label><input id="cfg-comissao" type="number" min="0" max="100" step="0.5" value="${cfg.comissaoPadraoPercentual}">
      <label>Texto do recibo</label><input id="cfg-texto" value="${esc(cfg.textoRecibo)}">
      <label>Imprimir automaticamente ao fechar?</label>
      <select id="cfg-imprimir"><option value="0" ${!cfg.imprimirAutomaticoAoFechar ? 'selected' : ''}>Não</option>
      <option value="1" ${cfg.imprimirAutomaticoAoFechar ? 'selected' : ''}>Sim</option></select>
      <button class="wide" data-acao="comGuard" data-fn="salvarConfig">Salvar configurações</button>
      <p class="muted u-mt-10">Estabelecimento: <b>${esc(estab.nome || '')}</b>
        ${estab.plano ? ' • plano ' + esc(estab.plano) : ''}
        ${estab.trialAte ? ' • teste até ' + esc(String(estab.trialAte).slice(0, 10)) : ''}</p>
    </div>
    <div class="card"><h2>Cardápio público (QR da mesa)</h2>
      <p class="muted u-mb-8">Link do cardápio do seu bar (sem login, só nome e preço).
      Imprima o QR e cole na mesa.</p>
      <p class="u-quebra-tudo"><a href="${esc(linkCardapio)}" target="_blank" >${esc(linkCardapio)}</a></p>
      <div id="cfg-qr" class="u-centro u-my-10"></div>
      <div class="row"><button class="sec" data-acao="copiarLinkCardapio" data-link="${esc(linkCardapio)}">Copiar link</button>
      <button class="sec" data-acao="imprimirQrCardapio">🖨 Imprimir QR</button></div>
    </div>
    <div class="card"><h2>NFC-e (nota fiscal do consumidor)</h2>
      <p class="muted u-mb-8">Estrutura pronta, <b>desativada sem credenciais</b>.
      Para emitir de verdade o bar precisa de contador, certificado digital A1, credenciamento
      na SEFAZ do estado, CSC e conta num provedor (Focus NFe, PlugNotas ou outro).
      Se a emissão falhar, a comanda fecha do mesmo jeito e dá para tentar de novo.</p>
      <label>Ativar NFC-e?</label>
      <select id="nfce-ativo"><option value="0" ${!nfce?.ativo ? 'selected' : ''}>Não</option>
      <option value="1" ${nfce?.ativo ? 'selected' : ''}>Sim</option></select>
      <label>Provedor</label>
      <select id="nfce-provedor">
        <option value="" ${!nfce?.provedor ? 'selected' : ''}>— escolher —</option>
        <option value="focusnfe" ${nfce?.provedor === 'focusnfe' ? 'selected' : ''}>Focus NFe</option>
        <option value="plugnotas" ${nfce?.provedor === 'plugnotas' ? 'selected' : ''}>PlugNotas</option>
        <option value="outro" ${nfce?.provedor === 'outro' ? 'selected' : ''}>Outro (URL base)</option>
      </select>
      <label>URL base do provedor</label><input id="nfce-url" placeholder="https://..." value="${esc(nfce?.urlBase || '')}">
      <label>Token da API ${nfce?.tokenConfigurado ? '(guardado: ' + esc(nfce.tokenMascarado) + ' — deixe vazio p/ manter)' : ''}</label>
      <input id="nfce-token" type="password" autocomplete="off" placeholder="${nfce?.tokenConfigurado ? '••••••••' : 'cole o token do provedor'}">
      <label>CSC ${nfce?.cscConfigurado ? '(guardado: ' + esc(nfce.cscMascarado) + ' — deixe vazio p/ manter)' : ''}</label>
      <input id="nfce-csc" type="password" autocomplete="off" placeholder="código de segurança do contribuinte">
      <label>ID do CSC</label><input id="nfce-idcsc" value="${esc(nfce?.idCsc || '')}">
      <label>Série</label><input id="nfce-serie" type="number" min="1" max="999" value="${nfce?.serie || 1}">
      <label>Ambiente</label>
      <select id="nfce-ambiente">
        <option value="homologacao" ${nfce?.ambiente !== 'producao' ? 'selected' : ''}>Homologação (teste)</option>
        <option value="producao" ${nfce?.ambiente === 'producao' ? 'selected' : ''}>Produção (nota de verdade)</option>
      </select>
      <label>Emitir automaticamente ao fechar a comanda?</label>
      <select id="nfce-auto"><option value="0" ${!nfce?.emitirAutomaticoAoFechar ? 'selected' : ''}>Não (só pelo botão)</option>
      <option value="1" ${nfce?.emitirAutomaticoAoFechar ? 'selected' : ''}>Sim</option></select>
      <button class="wide" data-acao="comGuard" data-fn="salvarNfce">Salvar NFC-e</button>
    </div>
    <div class="card"><h2>Dados de demonstração</h2>
      <p class="muted u-mb-8">Cliente e comandas de exemplo, sempre marcados
      [DEMONSTRAÇÃO]. Apagar devolve o estoque e tira o valor do caixa.</p>
      <div class="row"><button class="sec" data-acao="comGuard" data-fn="criarDemonstracao">Criar demonstração</button>
      <button class="danger" data-acao="apagarDemonstracaoForm">Apagar dados de demonstração</button></div>
    </div>
    <div class="card"><h2>Seus dados (LGPD)</h2>
      <p class="muted u-mb-8">Exportação completa dos dados do seu estabelecimento
      (JSON). Guarde o arquivo em lugar seguro: ele contém hashes de senha e segredos de configuração.</p>
      <button class="wide sec" data-acao="baixarExportacao">⬇ Exportar todos os dados</button>
      <p class="muted u-mt-10"><a href="/termos" target="_blank" >Termos de Uso</a> •
      <a href="/privacidade" target="_blank" >Política de Privacidade</a></p>
    </div>
    <div class="card"><h2>Código de recuperação do admin</h2>
      <p class="muted u-mb-8">Perdeu o papel com o código, ou o admin foi criado antes de existir código de recuperação? Gere um novo aqui, com a sua senha atual. O código anterior para de funcionar na hora e o novo aparece <b>uma única vez</b> — anote e guarde.</p>
      <button class="wide sec" data-acao="gerarNovoCodigoForm">🔑 Gerar novo código de recuperação</button>
    </div>`;
    // QR do cardápio (SVG gerado no servidor, sem CDN).
    try {
      const qr = await api('/api/estabelecimento/cardapio-qr');
      const el = document.getElementById('cfg-qr');
      if (el && qr.qrSvg) el.innerHTML = `<div class="u-qr-fundo">${qr.qrSvg}</div>`;
    } catch { /* sem QR, o link continua valendo */ }
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function copiarLinkCardapio(link) {
  try { await navigator.clipboard.writeText(link); showMsg('Link do cardápio copiado!', true); }
  catch { showMsg('Link do cardápio: ' + link); }
}
function imprimirQrCardapio() {
  const qr = document.getElementById('cfg-qr')?.innerHTML || '';
  imprimirHtml(`<h2>Cardápio</h2><p>Aponte a câmera do celular</p>${qr}`);
}
async function salvarNfce() {
  try {
    await api('/api/configuracoes/nfce', { method: 'PUT', body: JSON.stringify({
      ativo: document.getElementById('nfce-ativo').value === '1',
      provedor: document.getElementById('nfce-provedor').value,
      urlBase: document.getElementById('nfce-url').value.trim(),
      token: document.getElementById('nfce-token').value,
      csc: document.getElementById('nfce-csc').value,
      idCsc: document.getElementById('nfce-idcsc').value.trim(),
      serie: Number(document.getElementById('nfce-serie').value),
      ambiente: document.getElementById('nfce-ambiente').value,
      emitirAutomaticoAoFechar: document.getElementById('nfce-auto').value === '1',
    }) });
    showMsg('Configuração de NFC-e salva!', true); carregarConfig();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function criarDemonstracao() {
  try {
    const j = await api('/api/demonstracao', { method: 'POST' });
    showMsg(j.jaExistia ? 'Já existem dados de demonstração.' : 'Dados de demonstração criados (marcados [DEMONSTRAÇÃO]).', true);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
function apagarDemonstracaoForm() {
  abrirModal(`<h3>Apagar dados de demonstração?</h3>
    <p class="u-mb-12">Apaga só o cliente e as comandas marcados [DEMONSTRAÇÃO],
    devolve o estoque e tira o valor do caixa. Dados de verdade não são tocados.</p>
    <div class="row"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button class="danger" data-acao="comGuard" data-fn="confirmarApagarDemonstracao">Apagar demonstração</button></div>`);
}
async function confirmarApagarDemonstracao() {
  try {
    const j = await api('/api/demonstracao', { method: 'DELETE' });
    fecharModal();
    showMsg(`Demonstração apagada: ${j.apagados.comandas} comanda(s), ${j.apagados.clientes} cliente(s).`, true);
    carregar();
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function baixarExportacao() {
  try {
    const r = await fetch('/api/estabelecimento/exportacao', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.erro || 'Erro ' + r.status); }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = 'nox-aurea-exportacao.json'; a.click();
    URL.revokeObjectURL(url);
    showMsg('Exportação baixada. Guarde o arquivo em lugar seguro.', true);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
async function salvarConfig() {
  try {
    await api('/api/configuracoes', { method: 'PUT', body: JSON.stringify({
      nomeBar: document.getElementById('cfg-nome').value,
      taxaServicoPadraoPercentual: Number(document.getElementById('cfg-taxa').value),
      comissaoPadraoPercentual: Number(document.getElementById('cfg-comissao').value),
      textoRecibo: document.getElementById('cfg-texto').value,
      imprimirAutomaticoAoFechar: document.getElementById('cfg-imprimir').value === '1',
    }) });
    showMsg('Configurações salvas!', true);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// FASE 3: gerar novo código de recuperação logado como admin
// (exige a senha atual no servidor; o código antigo morre na hora).
function gerarNovoCodigoForm() {
  abrirModal(`<h3>Gerar novo código de recuperação</h3>
    <p class="muted u-mb-10">Confirme com a sua senha atual. O código anterior deixa de funcionar imediatamente e o novo aparece uma única vez.</p>
    <label>Senha atual do admin</label><input id="md-novo-codigo-senha" type="password" autocomplete="current-password">
    <div class="row u-mt-12"><button class="sec" data-acao="fecharModal">Voltar</button>
    <button data-acao="comGuard" data-fn="confirmarNovoCodigo">Gerar novo código</button></div>`);
}
async function confirmarNovoCodigo() {
  const senhaAtual = document.getElementById('md-novo-codigo-senha')?.value || '';
  if (!senhaAtual) { showMsg('Digite a senha atual do admin.'); return; }
  try {
    const j = await api('/api/me/codigo-recuperacao', { method: 'POST', body: JSON.stringify({ senhaAtual }) });
    abrirModal(`<h3>Novo código de recuperação</h3>
      <p class="u-mb-10">Este é o seu <b>novo código de recuperação</b>. O anterior não funciona mais. Se esquecer a senha do admin ou bloquear a conta, é ele que destrava tudo.</p>
      <p class="codigo-recuperacao">${j.codigoRecuperacao}</p>
      <p class="u-aviso-amarelo">⚠ Anote e guarde em lugar seguro — ele não aparece de novo.</p>
      <button class="wide" data-acao="fecharModal">Anotei</button>`, { fechavel: false });
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// ================= AUDITORIA (ADMIN) =================
let auditoriaPagina = 1;
async function carregarAuditoria() {
  const el = document.getElementById('auditoria');
  if (!document.getElementById('aud-res')) {
    el.innerHTML = `<div class="card"><h2>Auditoria / histórico</h2>
      <div class="row"><div><label>De</label><input id="aud-de" type="date"></div>
      <div><label>Até</label><input id="aud-ate" type="date"></div></div>
      <label>Usuário (login no texto do evento)</label><input id="aud-usuario" placeholder="ex.: caixa">
      <label>Texto do evento contém</label><input id="aud-texto" placeholder="ex.: FECHADA, fiado, cancelado">
      <button class="wide" data-acao="auditoriaPrimeiraPagina">Filtrar</button>
      <div id="aud-res"></div></div>`;
  }
  buscarAuditoria();
}
async function buscarAuditoria() {
  try {
    const q = new URLSearchParams({
      de: document.getElementById('aud-de')?.value || '', ate: document.getElementById('aud-ate')?.value || '',
      usuario: document.getElementById('aud-usuario')?.value || '', texto: document.getElementById('aud-texto')?.value || '',
      pagina: auditoriaPagina, porPagina: 30,
    });
    const a = await api('/api/auditoria?' + q);
    document.getElementById('aud-res').innerHTML = `
      <p class="muted u-mt-10">${a.total} evento(s) • página ${a.pagina} de ${a.totalPaginas}</p>
      ${a.itens.map(e => `<div class="item"><span><small>${esc(e.data)}</small><br>${esc(e.texto)}</span></div>`).join('')
        || '<p class="muted">Nenhum evento com esses filtros.</p>'}
      <div class="row u-mt-10">
        <button class="sec" ${a.pagina <= 1 ? 'disabled' : ''} data-acao="auditoriaPaginaAnterior">← Anterior</button>
        <button class="sec" ${a.pagina >= a.totalPaginas ? 'disabled' : ''} data-acao="auditoriaProximaPagina">Próxima →</button>
      </div>`;
  } catch (e) { showMsg(erroAmigavel(e)); }
}
// ================= BANNER DE BACKUP (ADMIN) =================
async function checarBannerBackup() {
  try {
    const st = await api('/api/backup/status');
    const el = document.getElementById('banner-backup');
    if (!el) return;
    el.innerHTML = st.alerta
      ? `<div class="alerta">⚠ ${st.ultimo ? `Último backup há ${st.diasDesdeUltimo} dia(s).` : 'Nenhum backup gerado ainda.'}
         Baixe um backup na aba Relatórios para não perder os dados se o serviço reiniciar.</div>`
      : '';
  } catch { /* banner é só aviso; não trava o app */ }
}
// CSV com login: baixa via fetch autenticado e salva o arquivo.
async function baixarCsv(rota, nome) {
  try {
    const de = document.getElementById('rel-de')?.value || '';
    const ate = document.getElementById('rel-ate')?.value || '';
    const r = await fetch(`${rota}?de=${de}&ate=${ate}`, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.erro || 'Erro ' + r.status); }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = nome; a.click();
    URL.revokeObjectURL(url);
    showMsg('CSV baixado: ' + nome, true);
  } catch (e) { showMsg(erroAmigavel(e)); }
}
if ('serviceWorker' in navigator) { window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {})); }
associarRotulos(document);
let rotulosTimer = null;
new MutationObserver(() => {
  clearTimeout(rotulosTimer);
  rotulosTimer = setTimeout(() => associarRotulos(document), 300);
}).observe(document.querySelector('main'), { childList: true, subtree: true });

// ================= AÇÕES DA TELA (delegação, sem handler inline) =================
// CSP fechada (sem 'unsafe-inline') proíbe handlers inline no HTML.
// Em vez disso, cada elemento clicável declara o atributo data-acao com o
// nome da ação (clique) ou data-acao-<evento> (change, input, keydown,
// pointerdown...) e os argumentos em data-<parâmetro>="valor" — o nome do
// data-* é o nome do parâmetro da função (data-num, data-id, data-qtd-max).
// Um único listener por tipo de evento no document resolve a ação neste
// registro explícito (sem eval, sem procurar função pelo nome no window):
// elemento novo renderizado por template já nasce funcionando, sem precisar
// religar listener a cada render. Argumento ausente vira undefined e o
// valor padrão do parâmetro da função continua valendo, como antes.
function numeroDataset(el, nome) {
  const v = el.dataset[nome];
  return v === undefined ? undefined : Number(v);
}
function booleanoDataset(el, nome) {
  const v = el.dataset[nome];
  return v === undefined ? undefined : v === 'true';
}
const ACOES = {
  aba: (el) => aba(el.dataset.id),
  abrirComanda: () => abrirComanda(),
  abrirComandaBuscada: () => abrirComandaBuscada(),
  abrirComandaForm: () => abrirComandaForm(),
  addParcela: () => addParcela(),
  alternarFavorito: (el, evento) => alternarFavorito(numeroDataset(el, 'id'), evento),
  alternarTema: () => alternarTema(),
  apagarDemonstracaoForm: () => apagarDemonstracaoForm(),
  aplicarFonte: (el) => aplicarFonte(numeroDataset(el, 'escala')),
  atualizarSomaParcelas: () => atualizarSomaParcelas(),
  atualizarTotalFechar: () => atualizarTotalFechar(),
  atualizarTroco: () => atualizarTroco(),
  baixaForm: (el) => baixaForm(numeroDataset(el, 'id')),
  baixarBackup: () => baixarBackup(),
  baixarCsv: (el) => baixarCsv(el.dataset.rota, el.dataset.nome),
  baixarExportacao: () => baixarExportacao(),
  buscaPorVoz: (el) => buscaPorVoz(numeroDataset(el, 'num')),
  buscaComanda: (el) => buscaComandaInput(el.value),
  buscaComandaTecla: (el, evento) => buscaComandaTecla(evento),
  buscaProduto: (el) => buscaProduto(numeroDataset(el, 'num'), el.value),
  buscarMargem: () => buscarMargem(),
  buscarRelatorios: () => buscarRelatorios(),
  calcularDivisao: (el) => calcularDivisao(numeroDataset(el, 'num')),
  calcularSelecao: (el) => calcularSelecao(numeroDataset(el, 'num')),
  cancelarItem: (el) => cancelarItem(numeroDataset(el, 'id'), numeroDataset(el, 'num')),
  cancelarQrComanda: () => cancelarQrComanda(),
  carregar: () => carregar(),
  confirmarApagarDemonstracao: () => confirmarApagarDemonstracao(),
  confirmarBaixa: (el) => confirmarBaixa(numeroDataset(el, 'id')),
  confirmarCancelar: (el) => confirmarCancelar(numeroDataset(el, 'id'), numeroDataset(el, 'num')),
  confirmarDescartarFalha: (el) => confirmarDescartarFalha(el.dataset.chave),
  confirmarJuntar: (el) => confirmarJuntar(numeroDataset(el, 'num')),
  confirmarNovoCodigo: () => confirmarNovoCodigo(),
  confirmarPagarSelecao: (el) => confirmarPagarSelecao(numeroDataset(el, 'num'), numeroDataset(el, 'totalCentavos')),
  confirmarRecuperar: () => confirmarRecuperar(),
  confirmarRepetirRodada: (el) => confirmarRepetirRodada(numeroDataset(el, 'num')),
  confirmarRestaurar: () => confirmarRestaurar(),
  confirmarTransferir: (el) => confirmarTransferir(numeroDataset(el, 'id'), numeroDataset(el, 'qtdMax'), numeroDataset(el, 'num')),
  confirmarTrocaSenha: () => confirmarTrocaSenha(),
  copiarLinkCardapio: (el) => copiarLinkCardapio(el.dataset.link),
  criarCliente: () => criarCliente(),
  criarDemonstracao: () => criarDemonstracao(),
  criarUsuario: () => criarUsuario(),
  definirQtd: (el) => definirQtd(numeroDataset(el, 'qtd'), numeroDataset(el, 'num')),
  desbloquear: (el) => desbloquear(numeroDataset(el, 'id')),
  descartarFalhaForm: (el) => descartarFalhaForm(el.dataset.chave),
  editarClienteForm: (el) => editarClienteForm(numeroDataset(el, 'id')),
  editarProdutoForm: (el) => editarProdutoForm(numeroDataset(el, 'id')),
  encerrarTour: () => encerrarTour(),
  entradaEstoque: () => entradaEstoque(),
  entrarAba: (el) => entrarAba(el.dataset.categoria, numeroDataset(el, 'num')),
  entrarDemo: () => entrarDemo(),
  escanearQrComanda: () => escanearQrComanda(),
  escolherNumeroAbrir: (el) => escolherNumeroAbrir(numeroDataset(el, 'n')),
  escolherOpcao: (el) => escolherOpcao(el.dataset.opcao, numeroDataset(el, 'num')),
  escolherProduto: (el) => escolherProduto(numeroDataset(el, 'id'), numeroDataset(el, 'num'), el.dataset.opcaoAtalho, Number(el.dataset.qtdAtalho) || 1),
  escolherTipoAbrir: (el) => escolherTipoAbrir(el.dataset.tipo),
  extratoCliente: (el) => extratoCliente(numeroDataset(el, 'id')),
  fechar: (el) => fechar(numeroDataset(el, 'num')),
  fotoQrComanda: (el) => fotoQrComanda(el),
  fecharDetalhe: () => fecharDetalhe(),
  fecharForm: (el) => fecharForm(numeroDataset(el, 'num')),
  filtrarTrocaRapida: (el) => filtrarTrocaRapida(numeroDataset(el, 'num'), el.value),
  fimToqueLongo: () => fimToqueLongo(),
  gerarNovoCodigoForm: () => gerarNovoCodigoForm(),
  imprimirQrCardapio: () => imprimirQrCardapio(),
  imprimirRecibo: (el) => imprimirRecibo(numeroDataset(el, 'num')),
  imprimirTicket: (el) => imprimirTicket(numeroDataset(el, 'num')),
  iniciarTour: (el) => iniciarTour(booleanoDataset(el, 'forcar')),
  inicioToqueLongo: (el, evento) => inicioToqueLongo(evento, numeroDataset(el, 'id'), numeroDataset(el, 'num')),
  instalarApp: () => instalarApp(),
  juntarForm: (el) => juntarForm(numeroDataset(el, 'num')),
  lancarSelecionado: (el) => lancarSelecionado(numeroDataset(el, 'num')),
  limparSelecao: (el) => limparSelecao(numeroDataset(el, 'num')),
  login: () => login(),
  mdQtd: (el) => mdQtd(numeroDataset(el, 'd'), numeroDataset(el, 'max')),
  modoPagamento: () => modoPagamento(),
  mudarQtd: (el) => mudarQtd(numeroDataset(el, 'd'), numeroDataset(el, 'num')),
  pagarSelecaoForm: (el) => pagarSelecaoForm(numeroDataset(el, 'num')),
  proximoPassoTour: () => proximoPassoTour(),
  recebidoRapido: (el) => recebidoRapido(numeroDataset(el, 'centavos')),
  repetirRodadaForm: (el) => repetirRodadaForm(numeroDataset(el, 'num')),
  restaurarBackup: () => restaurarBackup(),
  retentarFalha: (el) => retentarFalha(el.dataset.chave),
  sairDemo: () => sairDemo(),
  salvarCliente: (el) => salvarCliente(numeroDataset(el, 'id')),
  salvarConfig: () => salvarConfig(),
  salvarInventario: () => salvarInventario(),
  salvarNfce: () => salvarNfce(),
  salvarProduto: (el) => salvarProduto(numeroDataset(el, 'id')),
  setup: () => setup(),
  sincronizarFila: (el) => sincronizarFila(el.dataset.motivo),
  tentarNfce: (el) => tentarNfce(numeroDataset(el, 'num')),
  transferirItem: (el) => transferirItem(numeroDataset(el, 'id'), numeroDataset(el, 'qtdMax'), numeroDataset(el, 'num')),
  trocarPerfilDemo: (el) => trocarPerfilDemo(el.dataset.perfil),
  trocarSenhaForm: (el) => trocarSenhaForm(booleanoDataset(el, 'obrigatoria')),
  verComanda: (el) => verComanda(numeroDataset(el, 'num'), booleanoDataset(el, 'rolar')),
  voltarAbas: (el) => voltarAbas(numeroDataset(el, 'num')),
  // Ações compostas (antes: expressões inline com mais de uma instrução).
  comGuard: (el) => {
    // data-fn nomeia a ação protegida contra duplo-toque; a função nomeada
    // preserva a chave de deduplicação do comGuard (fn.name), como no inline.
    const nome = el.dataset.fn;
    const executar = { [nome]: () => ACOES[nome](el) }[nome];
    return comGuard(el, executar);
  },
  recuperarFormLink: (_el, evento) => { evento.preventDefault(); recuperarForm(); },
  fecharModalSeForFundo: (el, evento) => { if (evento.target === el && modalFechavel) fecharModal(); },
  fecharModal: () => fecharModal(),
  fecharEImprimirRecibo: (el) => { fecharModal(); imprimirRecibo(numeroDataset(el, 'num')); },
  recarregarPagina: () => location.reload(),
  preencherMotivo: (el) => { document.getElementById('md-motivo').value = el.dataset.motivo; },
  auditoriaPrimeiraPagina: () => { auditoriaPagina = 1; buscarAuditoria(); },
  auditoriaPaginaAnterior: () => { auditoriaPagina--; buscarAuditoria(); },
  auditoriaProximaPagina: () => { auditoriaPagina++; buscarAuditoria(); },
  alternarCamposSetup: (el) => {
    document.getElementById(el.dataset.alvo).classList.toggle('hidden', !el.checked);
  },
  alternarClienteFiadoParcial: (el) => {
    document.getElementById('md-parcial-cliente-wrap').classList.toggle('hidden', el.value !== 'FIADO');
  },
  ordenarProdutosAdmin: (el) => { produtosOrdem = el.value; renderListaProdutosAdmin(); },
  ordenarUsuariosAdmin: (el) => { usuariosOrdem = el.value; renderListaUsuarios(); },
  ordenarClientesAdmin: (el) => { clientesOrdem = el.value; renderListaClientes(); },
  buscarProdutosAdmin: (el) => { produtosBusca = el.value; renderListaProdutosAdmin(); },
  buscarUsuariosAdmin: (el) => { usuariosBusca = el.value; renderListaUsuarios(); },
  buscarClientesAdmin: (el) => { clientesBusca = el.value; renderListaClientes(); },
  loginSeEnter: (_el, evento) => { if (evento.key === 'Enter') login(); },
  verComandaSeTecla: (el, evento) => {
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      verComanda(numeroDataset(el, 'num'));
    }
  },
  impedirMenuContexto: (_el, evento) => evento.preventDefault(),
};
for (const tipoEvento of ['click', 'change', 'input', 'keydown', 'pointerdown', 'pointerup', 'pointercancel', 'contextmenu']) {
  const atributo = tipoEvento === 'click' ? 'data-acao' : 'data-acao-' + tipoEvento;
  document.addEventListener(tipoEvento, (evento) => {
    const el = evento.target.closest ? evento.target.closest('[' + atributo + ']') : null;
    if (!el) return;
    const acao = ACOES[el.getAttribute(atributo)];
    if (acao) acao(el, evento);
  });
}
// pointerleave não borbulha: o equivalente por delegação é pointerout
// saindo do elemento (relatedTarget fora dele) — mesmo efeito do inline.
document.addEventListener('pointerout', (evento) => {
  const el = evento.target.closest ? evento.target.closest('[data-acao-pointerleave]') : null;
  if (el && !el.contains(evento.relatedTarget)) {
    const acao = ACOES[el.getAttribute('data-acao-pointerleave')];
    if (acao) acao(el, evento);
  }
});
boot();
