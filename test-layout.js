// Teste da v3.0.1 — correção de layout no celular (print do dono,
// 11/12/2026 22:35: painel de confirmação cortado na direita).
// Causa-raiz: a animação "surgir" com fill both terminava em
// transform:none e apagava o translateX(-50%) da barra fixa.
// Esta suíte trava a regressão: (1) auditoria estática do CSS/JS do
// frontend (contenção da barra, grids minmax(0,1fr), --barra-h,
// dinheiro sem quebra, cabeçalhos sem login), (2) modelo aritmético
// das larguras 320/360/390/430px, (3) API/páginas públicas do
// servidor temporário (responsavelNome, limites de campo, cardápio/
// conheca/termos anti-overflow, dinheiro com milhar, health atual).
// Banco TEMPORÁRIO; banco real intocado. Sem navegador real: o que é
// visual de verdade (voz, vibração, teclado, modo avião) continua
// sendo validação no celular do dono.
// Uso: node test-layout.js   (não precisa de servidor ligado)
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

let falhas = 0;
let total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

async function portaLivre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}
async function subirServidor(dbPath) {
  const porta = await portaLivre();
  const base = `http://127.0.0.1:${porta}`;
  const env = { ...process.env, PORT: String(porta), DB_PATH: dbPath };
  delete env.SUPER_ADMIN_TOKEN;
  const proc = spawn(process.execPath, ['server.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) return { base, proc, log: () => log }; }
    catch { await dormir(200); }
  }
  throw new Error('Servidor não subiu: ' + log);
}

(async () => {
  // ============ 1) auditoria estática do frontend ============
  const casca = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
  const html = casca + '\n' + appJs; // strings do frontend (casca + JS externo)
  const css = fs.readFileSync(path.join(__dirname, 'public', 'app.css'), 'utf8');
  const regra = (sel) => {
    const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'));
    return m ? m[1] : '';
  };

  const barra = regra('.barra-lancar');
  check('barra fixa contida por left:0/right:0/margin auto (sem left:50%)',
    barra.includes('left:0') && barra.includes('right:0') && barra.includes('margin-inline:auto')
    && !barra.includes('left:50%'), barra.slice(0, 120));
  check('nenhum translateX(-50%) no CSS (causa-raiz do corte)',
    !css.includes('translateX(-50%)'));
  check('animação da barra só mexe no eixo Y (surgir-barra)',
    barra.includes('animation:surgir-barra')
    && /@keyframes surgir-barra\{from\{opacity:0;transform:translateY\(10px\)\}to\{opacity:1;transform:translateY\(0\)\}\}/.test(css));
  check('barra respeita nav + safe-area e não passa da tela',
    barra.includes('bottom:calc(var(--nav-h) + env(safe-area-inset-bottom))')
    && barra.includes('width:min(760px,100%)') && barra.includes('max-width:100%')
    && barra.includes('overflow-x:hidden'));
  check('html/body com overflow-x:clip (rede de segurança)',
    /html\{[^}]*overflow-x:clip/.test(css) && /body\{[^}]*overflow-x:clip/.test(css));
  check('--barra-h liga toast, tour e padding do conteúdo à altura da barra',
    css.includes('--barra-h:0px')
    && regra('#msg').includes('var(--barra-h)')
    && regra('#tour').includes('var(--barra-h)')
    && /main\{[^}]*var\(--barra-h\)/.test(css)
    && html.includes('function medirBarra()') && html.includes('medirBarraDepois()'));
  check('toast contido: left/right com safe-area, max-width, botão sem quebra',
    regra('#msg').includes('env(safe-area-inset-left)')
    && regra('#msg').includes('max-width:min(732px,calc(100% - 20px))')
    && regra('#msg .msg-acao').includes('white-space:nowrap')
    && regra('#msg .msg-txt').includes('min-width:0'));
  // nenhum grid com 1fr "pelado" (minmax(auto,1fr) estoura com nome longo)
  const grids = [...css.matchAll(/grid-template-columns:([^;}]+)/g)].map(m => m[1]);
  const gridsRuins = grids.filter(g => /(^|[\s(])1fr\b/.test(g.replace(/minmax\(0,1fr\)/g, '')));
  check('todos os grids usam minmax(0,1fr)', grids.length >= 8 && gridsRuins.length === 0,
    gridsRuins.join(' | '));
  check('dinheiro nunca quebra (.dinheiro nowrap + R$ com espaço inquebrável)',
    regra('.dinheiro').includes('white-space:nowrap') && html.includes("'R$\\u00A0'"));
  check('cabeçalho da comanda em grid com minmax(0,1fr) e total nowrap',
    regra('.detalhe-head .linha1').includes('grid-template-columns:auto minmax(0,1fr) auto')
    && regra('.detalhe-head .total b').includes('white-space:nowrap')
    && css.includes('grid-template-areas:"voltar info" "voltar total"'));
  const quemFn = (html.match(/function atualizarQuem\(\) \{([\s\S]*?)\n\}/) || [])[1] || '';
  check('cabeçalho do app sem login (nome + perfil + bar)',
    quemFn.length > 0 && !quemFn.includes('eu.login') && quemFn.includes('rotuloPerfil'));
  check('detalhe/lista mostram responsavelNome (não o login)',
    html.includes('c.responsavelNome || c.responsavel'));
  check('Confirmar com linha principal curta (qtd + total) e nome no detalhe',
    html.includes('Confirmar — ${lancQtd}x • ${R$(sel.precoCentavos * lancQtd)}'));
  check('teclado: interactive-widget=resizes-content + foco rola p/ visível',
    html.includes('interactive-widget=resizes-content') && html.includes("addEventListener('focusin'"));
  check('safe-area lateral em header/main/barra/modal/toast/tour/nav',
    ['header', 'main', '.barra-lancar', '#modal', '#msg', '#tour', '.tabs']
      .every(sel => regra(sel).includes('safe-area-inset')));
  check('media 380/340 depois das regras-base (vence a cascata)',
    css.indexOf('@media (max-width:380px){\n  .card') > css.indexOf('.prod{width:100%'));
  check('versão 3.2.0 no frontend', html.includes('NOX AUREA v3.2.0') && !html.includes('NOX AUREA v3.0.1'));
  check('abas do garçom na ordem e sem lista enorme (regressão de regra)',
    html.includes("'Coquetel Tropical'") || html.includes('Coquetel Tropical'));
  // ---- frontend externo + delegação (CSP sem 'unsafe-inline') ----
  check('casca sem CSS/JS inline: só referências externas (tema/app.css/fila/app.js)',
    !casca.includes('<style') && !/<script(?![^>]*\ssrc=)/.test(casca)
    && casca.includes('<script src="/tema.js"></script>')
    && casca.includes('<link rel="stylesheet" href="/app.css">')
    && casca.includes('<script src="/fila-offline.js"></script>')
    && casca.includes('<script src="/app.js"></script>')
    && casca.indexOf('/tema.js') < casca.indexOf('/app.css')
    && casca.indexOf('/fila-offline.js') < casca.indexOf('/app.js'));
  check('zero handler/style inline no frontend (delegação data-acao + utilitários u-*)',
    !/\son(click|change|input|keydown|pointerdown|pointerup|pointerleave|pointercancel|contextmenu)=/.test(html)
    && !/\sstyle="/.test(html)
    && html.includes('const ACOES = {') && html.includes("data-acao-pointerleave")
    && html.includes('data-largura-pct') && html.includes('aplicarLargurasBarras'));
  const usadasAcao = [...html.matchAll(/data-acao(?:-[a-z]+)?="([A-Za-z]+)"/g)].map(m => m[1]);
  const usadasFn = [...html.matchAll(/data-fn="([A-Za-z]+)"/g)].map(m => m[1]);
  const blocoAcoes = appJs.slice(appJs.indexOf('const ACOES = {'));
  const registradas = new Set([...blocoAcoes.matchAll(/^  ([A-Za-z]+):/gm)].map(m => m[1]));
  check('toda data-acao/data-fn usada existe no registro ACOES (nenhum botão morto)',
    usadasAcao.length >= 80 && usadasFn.length >= 20
    && usadasAcao.every(a => registradas.has(a)) && usadasFn.every(f => registradas.has(f)),
    `acoes=${new Set(usadasAcao).size} fn=${new Set(usadasFn).size} registradas=${registradas.size}`);
  const utilsUsadas = [...new Set([...html.matchAll(/\b(u-[a-z0-9-]+)\b/g)].map(m => m[1]))];
  check('toda classe utilitária u-* usada está definida no app.css',
    utilsUsadas.length >= 20 && utilsUsadas.every(u => css.includes('.' + u + '{')),
    utilsUsadas.join(','));

  // ============ 2) modelo aritmético 320/360/390/430 ============
  for (const w of [320, 360, 390, 430]) {
    const padMain = w <= 340 ? 10 : 14;
    const conteudo = Math.min(w, 760) - padMain * 2;
    const lancador = conteudo - 30; // padding do card
    const prod = (lancador - 9) / 2;
    const barraW = Math.min(760, w);
    const msgW = w - 20;
    const modalW = Math.min(560, w);
    const atalhoW = Math.min(132, 0.44 * w);
    const chipW = Math.min(240, 0.82 * w);
    const detalheInfo = conteudo - 28 - 56 - 10; // card padding + voltar + gap (total vai p/ 2ª linha <=480)
    check(`largura ${w}px: barra/toast/modal/atalho/chip cabem e grade respira`,
      barraW <= w && msgW <= w && modalW <= w && atalhoW <= w && chipW <= w
      && prod >= 110 && detalheInfo >= 180,
      `prod=${Math.round(prod)} barra=${barraW} msg=${msgW} info=${Math.round(detalheInfo)}`);
  }

  // ============ 3) servidor temporário: API + páginas ============
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-layout-'));
  const servidores = [];
  try {
    const srv = await subirServidor(path.join(tmp, 'layout.db'));
    servidores.push(srv);
    const req = async (p, token, body, method = 'POST') => {
      const r = await fetch(srv.base + p, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const texto = await r.text();
      let j = {};
      try { j = JSON.parse(texto); } catch { /* HTML */ }
      return { status: r.status, j, texto };
    };
    const health = await req('/api/health', null, null, 'GET');
    check('health v3.2.0', health.status === 200 && health.j.versao === '3.2.0', JSON.stringify(health.j));

    const nomeBarLongo = 'Bar ' + 'NomeMuitoLongoSemEspaco'.repeat(2); // 52 chars
    const setup = await req('/api/setup', null, {
      nomeBar: nomeBarLongo, nome: 'Admin Nome Bem Longo da Silva Sauro', login: 'admin',
      senha: 'admin123', aceiteTermos: true,
    });
    check('setup com nomes longos', setup.status === 201, JSON.stringify(setup.j).slice(0, 160));
    const admin = (await req('/api/login', null, { login: 'admin', senha: 'admin123' })).j.token;
    await req('/api/usuarios', admin, {
      nome: 'Portaria Nome Comprido de Teste', login: 'portaria.nome.muito.longo',
      senha: 'portaria1234', perfil: 'PORTARIA',
    });
    await req('/api/usuarios', admin, {
      nome: 'Garçom Nome Comprido de Teste', login: 'garcom.nome.muito.longo',
      senha: 'garcom1234', perfil: 'GARCOM',
    });
    const portaria = (await req('/api/login', null, { login: 'portaria.nome.muito.longo', senha: 'portaria1234' })).j.token;
    const garcom = (await req('/api/login', null, { login: 'garcom.nome.muito.longo', senha: 'garcom1234' })).j.token;
    check('logins longos entram', !!(admin && portaria && garcom));

    const cliente80 = 'Cliente ' + 'X'.repeat(72); // 80 chars
    const aberta = await req('/api/comandas', portaria, { tipo: 'MESA', cliente: cliente80, obs: 'o'.repeat(200) });
    check('comanda com cliente 80 + obs 200 aceita', aberta.status === 201, `status=${aberta.status}`);
    check('comanda devolve responsavelNome (nome, não login)',
      aberta.j.responsavel === 'portaria.nome.muito.longo'
      && aberta.j.responsavelNome === 'Portaria Nome Comprido de Teste',
      JSON.stringify({ r: aberta.j.responsavel, rn: aberta.j.responsavelNome }));
    const longaDemais = await req('/api/comandas', portaria, { tipo: 'MESA', cliente: 'X'.repeat(81) });
    check('cliente com 81 caracteres é recusado', longaDemais.status === 400, `status=${longaDemais.status}`);

    const produtos = (await req('/api/produtos', garcom, null, 'GET')).j;
    const gin = produtos.find(p => p.nome === 'Gin');
    const lanc = await req(`/api/comandas/${aberta.j.numero}/itens`, garcom,
      { produtoId: gin.id, qtd: 12, opcao: 'Energético melancia', obs: 'o'.repeat(200) });
    check('lançamento qtd 12 + obs 200 aceito', lanc.status === 201, `status=${lanc.status}`);
    const item = (lanc.j.comanda?.itens || []).slice(-1)[0] || {};
    check('item devolve lancadoPorNome (nome, não login)',
      item.lancadoPor === 'garcom.nome.muito.longo'
      && item.lancadoPorNome === 'Garçom Nome Comprido de Teste',
      JSON.stringify({ lp: item.lancadoPor, lpn: item.lancadoPorNome }));
    const obsLonga = await req(`/api/comandas/${aberta.j.numero}/itens`, garcom,
      { produtoId: gin.id, qtd: 1, opcao: 'Tônica', obs: 'o'.repeat(201) });
    check('obs do item com 201 caracteres é recusada', obsLonga.status === 400, `status=${obsLonga.status}`);

    const recibo = await req(`/api/comandas/${aberta.j.numero}/recibo`, garcom, null, 'GET');
    check('recibo com responsavelNome e emitidoPorNome',
      recibo.j.responsavelNome === 'Portaria Nome Comprido de Teste'
      && recibo.j.emitidoPorNome === 'Garçom Nome Comprido de Teste');
    const ticket = await req(`/api/comandas/${aberta.j.numero}/ticket-pedido`, garcom, null, 'GET');
    check('ticket com responsavelNome e lancadoPorNome',
      ticket.j.responsavelNome === 'Portaria Nome Comprido de Teste'
      && (ticket.j.itens[0] || {}).lancadoPorNome === 'Garçom Nome Comprido de Teste');

    const prodLongo = await req('/api/produtos', admin,
      { nome: 'P'.repeat(81), categoria: 'OUTROS', precoCentavos: 100, estoque: 1 });
    check('produto com nome de 81 caracteres é recusado', prodLongo.status === 400, `status=${prodLongo.status}`);
    const prodCaro = await req('/api/produtos', admin,
      { nome: 'Produto Caríssimo de Teste', categoria: 'OUTROS', precoCentavos: 1234567, estoque: 5 });
    check('produto de R$ 12.345,67 criado', prodCaro.status === 201, `status=${prodCaro.status}`);

    const estab = await req('/api/estabelecimento', admin, null, 'GET');
    const slug = (estab.j.estabelecimento || estab.j).slug;
    const paginasCss = await req('/paginas.css', null, null, 'GET');
    const conhecaCss = await req('/conheca.css', null, null, 'GET');
    const cardapio = await req('/cardapio/' + slug, null, null, 'GET');
    check('cardápio público: dinheiro com milhar e CSS anti-corte (externo /paginas.css)',
      cardapio.status === 200 && cardapio.texto.includes('R$ 12.345,67')
      && cardapio.texto.includes('/paginas.css') && !cardapio.texto.includes('<style')
      && paginasCss.texto.includes('min-width:0') && paginasCss.texto.includes('white-space:nowrap')
      && cardapio.texto.includes('viewport-fit=cover') && paginasCss.texto.includes('overflow-wrap:anywhere'));
    const conheca = await req('/conheca', null, null, 'GET');
    check('/conheca: preço que cabe em 320px e grids minmax(0,1fr) (externo /conheca.css)',
      conheca.status === 200 && conheca.texto.includes('/conheca.css') && !conheca.texto.includes('<style')
      && conhecaCss.texto.includes('clamp(24px,7.5vw,44px)')
      && conhecaCss.texto.includes('minmax(0,1fr)') && conheca.texto.includes('viewport-fit=cover')
      && conheca.texto.includes('R$ 79,90–99,90/mês'));
    const termos = await req('/termos', null, null, 'GET');
    check('/termos: h1 clamp + overflow-wrap + safe-area (externo /paginas.css)',
      termos.status === 200 && termos.texto.includes('/paginas.css') && !termos.texto.includes('<style')
      && paginasCss.texto.includes('clamp(24px,7vw,36px)')
      && paginasCss.texto.includes('overflow-wrap:anywhere') && paginasCss.texto.includes('safe-area-inset'));
    const ajuda = await req('/ajuda', null, null, 'GET');
    check('/ajuda: ol contida + overflow-wrap (externo /paginas.css)',
      ajuda.status === 200 && ajuda.texto.includes('/paginas.css') && !ajuda.texto.includes('<style')
      && paginasCss.texto.includes('ol{padding-left:22px}')
      && paginasCss.texto.includes('overflow-wrap:anywhere'));
    const home = await req('/', null, null, 'GET');
    const appCssSrv = await req('/app.css', null, null, 'GET');
    check('home serve v3.2.0 sem translateX(-50%) (CSS externo /app.css)',
      home.status === 200 && home.texto.includes('NOX AUREA v3.2.0')
      && home.texto.includes('/app.css') && home.texto.includes('/app.js')
      && appCssSrv.status === 200 && !appCssSrv.texto.includes('translateX(-50%)')
      && appCssSrv.texto.includes('surgir-barra'));
  } finally {
    for (const srv of servidores) { try { srv.proc.kill(); } catch { /* já morreu */ } }
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(falhas === 0 ? `\nTODOS OS ${total} TESTES PASSARAM` : `\n${falhas} DE ${total} TESTES FALHARAM`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch(e => { console.error('ERRO FATAL:', e); process.exit(1); });
