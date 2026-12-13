// Teste da v3.1.1 — refinamento "noite dourada" + caça a bugs
// (12/12/2026 de manhã). Trava as correções da auditoria frontend:
// parseReais brasileiro, busca sem acento, fila (408/425/429 =
// transitório), guards anti duplo-toque/comanda-errada, modal
// não-fechável, toast acima do modal e sem apagar o Desfazer,
// estado offline chaveado por login, identidade visual e PWA.
// Auditoria estática + lógica pura + servidor temporário (DB_PATH em
// /tmp; banco real nunca é tocado) p/ as correções do backend.
// Uso: node test-refino.js
const fs = require('fs');
const path = require('path');
const FilaOffline = require('./public/fila-offline.js');

let falhas = 0;
let total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}

const casca = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
const html = casca + '\n' + appJs; // frontend = casca + JS externo (sem inline)
const css = fs.readFileSync(path.join(__dirname, 'public', 'app.css'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, 'public', 'sw.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'manifest.json'), 'utf8'));

// ---- parseReais extraído do frontend (mesma função da tela) ----
const fonteParse = (html.match(/function parseReais\(txt\) \{[\s\S]*?\n\}/) || [])[0];
const parseReais = eval('(' + fonteParse.replace('function parseReais', 'function') + ')');
check('parseReais "2.000" = R$ 2.000,00 (milhar, não R$ 2,00)', parseReais('2.000') === 200000);
check('parseReais "1.234" = 123400 centavos', parseReais('1.234') === 123400);
check('parseReais "1.234,56" = 123456', parseReais('1.234,56') === 123456);
check('parseReais "23,50" e "23.50" = 2350', parseReais('23,50') === 2350 && parseReais('23.50') === 2350);
check('parseReais "R$ 100,00" = 10000', parseReais('R$ 100,00') === 10000);
check('parseReais negativo é inválido (desconto não aumenta total)', Number.isNaN(parseReais('-50,00')));
check('parseReais "1e3" é inválido', Number.isNaN(parseReais('1e3')));
check('parseReais vazio = 0, lixo = NaN', parseReais('') === 0 && Number.isNaN(parseReais('abc')));

// ---- busca sem acento ----
const fonteSemAcento = (html.match(/const semAcento = .*;/) || [])[0];
const semAcento = eval('(' + fonteSemAcento.replace('const semAcento = ', '').replace(/;$/, '') + ')');
check('busca sem acento: "energetico" acha "Energético"',
  semAcento('Energético melancia').includes(semAcento('energetico')));
check('busca sem acento: "acai" acha "Açaí"', semAcento('Açaí').includes('acai'));
check('lançador usa semAcento na busca', html.includes('semAcento(p.nome).includes(busca)'));

// ---- fila: transitório não vira falha permanente ----
check('fila: 429/408/425 são transitórios (SERVIDOR), não negócio',
  [408, 425, 429].every(st => FilaOffline.classificarErroEnvio({ status: st }) === 'SERVIDOR'));
check('fila: 400/403/404/409 continuam negócio',
  [400, 403, 404, 409].every(st => FilaOffline.classificarErroEnvio({ status: st }) === 'NEGOCIO'));

// ---- guards de corrida/estado ----
check('verComanda tem token de sequência (resposta velha descartada)',
  html.includes('verComandaSeq') && html.includes('if (seq !== verComandaSeq) return;'));
check('busca com debounce confere a comanda atual',
  html.includes('if (lancComandaNumero === num) renderCorpo(num)'));
check('estado offline chaveado por login (donoLogin)',
  html.includes('donoLogin') && html.includes('mesmoDono'));
check('logout limpa comandas/produtos do cache offline',
  (html.match(/est\.comandas = \[\]; est\.produtos = \[\]/g) || []).length === 2);
check('guard anti duplo-toque nas ações que criam/fecham (delegação data-acao)',
  html.includes('async function comGuard')
  && html.includes('data-acao="comGuard" data-fn="abrirComanda"')
  && html.includes('data-acao="comGuard" data-fn="fechar"')
  && html.includes('data-acao="comGuard" data-fn="login"'));
check('sync da fila: flag síncrona antes do await + retry com backoff',
  html.includes('sincronizandoFila = true; // SINCRONO') && html.includes('agendarRetryFila'));
check('fila persiste com merge entre abas (filaRemovidas)',
  html.includes('filaRemovidas') && html.includes('deOutraAba'));
check('boot não apaga demo em erro de rede (só 404)',
  html.includes("if (e.status === 404) { try { localStorage.removeItem(DEMO_LS)"));
check('fecharDetalhe limpa a seleção', /function fecharDetalhe\(\) \{\n  lancSel = null/.test(html));
check('troca de perfil/sessão reseta detalhe (resetarDetalhe)',
  html.includes('function resetarDetalhe()') && html.includes('resetarDetalhe(); fecharModal(true);'));
check('favorito offline vira pendente reenviável',
  html.includes('favoritosPendentes') && html.includes('nox-fav-pend-'));
check('quantidade não passa do estoque (tetoQtd)', html.includes('function tetoQtd()'));
check('toque longo suprime o próximo clique sem janela de tempo',
  html.includes('toqueLongoSuprimirClique') && !html.includes('toqueLongoDisparouEm'));
check('mistura sem interpolar em handler inline (XSS): data-opcao + delegação',
  html.includes('data-acao="escolherOpcao"') && html.includes('el.dataset.opcao')
  && html.includes('data-opcao-atalho') && !/on(click|change|input)=/.test(html)
  && !html.includes("replace(/'/g"));
check('caixa valida recebido/parcelas/inventário vazio',
  html.includes('Valor recebido menor que o total') && html.includes('somaParcelas !== totalFechar')
  && html.includes('campo vazio não vira zero'));

// ---- modal/toast ----
check('toast acima do modal (z-index 90 > 70)',
  /#msg\{[^}]*z-index:90/.test(css) && /#modal-wrap\{[^}]*z-index:70/.test(css));
check('modal não-fechável (senha obrigatória/código) + Escape + foco volta',
  html.includes('modalFechavel') && html.includes('{ fechavel: !obrigatoria }')
  && html.includes('{ fechavel: false }') && html.includes("e.key === 'Escape'"));
check('Desfazer não é apagado por outro toast (fila de avisos)',
  html.includes('msgFila') && html.includes('msgComAcaoAte'));

// ---- identidade noite dourada + layout ----
check('identidade: tokens noite dourada (tinta + dourado + serif)',
  css.includes('--bg:#070812') && css.includes('--gold-grad') && css.includes('--serif:Georgia'));
check('identidade: logo serif com gradiente dourado e assinatura',
  css.includes('.auth-logo{font-family:var(--serif)') && html.includes('noite dourada'));
check('tema claro quente coerente (marfim + dourado)',
  css.includes('--bg:#f6efdd') && css.includes('html[data-theme="light"] body'));
check('Confirmar fixo dentro da barra (sticky, nunca abaixo da dobra)',
  /\.btn-lancar\{position:sticky;bottom:0/.test(css));
check('preço/total grandes com clamp e nowrap (não estouram nem quebram)',
  css.includes('.prod .preco,.atalho .preco{font-size:clamp(')
  && /\.kpi b\{white-space:nowrap/.test(css) && /\.big\{white-space:nowrap/.test(css));
check('trust proxy só com env explícita ou plataforma Render',
  fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8')
    .includes("process.env.NOX_TRUST_PROXY === '1' || process.env.RENDER === 'true'"));
check('versão 3.3.0 no frontend', html.includes('NOX AUREA v3.3.0') && !html.includes('NOX AUREA v3.0.1'));
check('rótulos associados aos campos (acessibilidade)', html.includes('function associarRotulos'));

// ---- PWA ----
check('service worker cache v13 com timeout e whitelist da casca (app.js/app.css/tema.js)',
  sw.includes("const CACHE = 'nox-aurea-v13'") && sw.includes("'/app.js'") && sw.includes("'/app.css'") && sw.includes("'/tema.js'") && sw.includes('AbortController')
  && sw.includes('ehCasca') && sw.includes('e.waitUntil'));
check('manifest noite dourada com ícones PNG (iOS) + maskable',
  manifest.theme_color === '#0b0c1d' && manifest.background_color === '#070812'
  && manifest.icons.some(i => i.src === '/icon-192.png')
  && manifest.icons.some(i => i.purpose === 'maskable' && i.type === 'image/png'));
check('apple-touch-icon em PNG', html.includes('apple-touch-icon" href="/icon-192.png"'));
for (const arq of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
  const p = path.join(__dirname, 'public', arq);
  check(`ícone ${arq} existe e é PNG`, fs.existsSync(p)
    && fs.readFileSync(p).subarray(1, 4).toString() === 'PNG');
}


// ---- backend: servidor temporário ----
const { spawn } = require('child_process');
const http = require('http');
const os = require('os');
function portaLivre() {
  return new Promise((resolve) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => { const pt = srv.address().port; srv.close(() => resolve(pt)); });
  });
}
async function subir(envExtra = {}) {
  const porta = await portaLivre();
  const dbPath = path.join(os.tmpdir(), `nox-refino-${porta}.db`);
  const env = { ...process.env, PORT: String(porta), DB_PATH: dbPath, ...envExtra };
  if (!('SUPER_ADMIN_TOKEN' in envExtra)) delete env.SUPER_ADMIN_TOKEN;
  delete env.NOX_TRUST_PROXY; delete env.NOX_NFCE_URL_LOCAL;
  Object.assign(env, envExtra);
  const proc = spawn(process.execPath, ['server.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch { /* subindo */ }
    await new Promise(r => setTimeout(r, 200));
  }
  const req = async (metodo, rota, { token, corpo, headers } = {}) => {
    const r = await fetch(base + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(headers || {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const texto = await r.text();
    let j = null; try { j = JSON.parse(texto); } catch { /* csv/html */ }
    return { status: r.status, j, texto };
  };
  return { base, req, parar: () => { proc.kill(); try { fs.unlinkSync(dbPath); } catch {} }, log: () => log };
}
const hojeLocal = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const ontemLocal = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
  .format(new Date(Date.now() - 86400000));

(async () => {
  const srv = await subir();
  try {
    const health = await srv.req('GET', '/api/health');
    check('health v3.3.0', health.j.versao === '3.3.0', JSON.stringify(health.j));
    const setup = await srv.req('POST', '/api/setup', { corpo: {
      nomeBar: 'Bar Refino', nome: 'Dono', login: 'admin', senha: 'admin12345', aceiteTermos: true,
      usuariosPadrao: [
        { nome: 'Portaria', login: 'portaria', senha: 'port1234', perfil: 'PORTARIA' },
        { nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' },
      ] } });
    check('setup 201', setup.status === 201, setup.texto.slice(0, 120));
    const login = async (l, s2) => (await srv.req('POST', '/api/login', { corpo: { login: l, senha: s2 } })).j.token;
    const adm = await login('admin', 'admin12345');
    const caixa = await login('caixa', 'caixa123');
    const portaria = await login('portaria', 'port1234');
    // garçons p/ colisão nome x login
    await srv.req('POST', '/api/usuarios', { token: adm, corpo: { nome: 'Joao Real', login: 'joao', senha: 'joao1234', perfil: 'GARCOM' } });
    await srv.req('POST', '/api/usuarios', { token: adm, corpo: { nome: 'joao', login: 'joao2', senha: 'joao1234', perfil: 'GARCOM' } });
    const joao = await login('joao', 'joao1234');
    const joao2 = await login('joao2', 'joao1234');
    const prod = (await srv.req('POST', '/api/produtos', { token: adm,
      corpo: { nome: 'Teste Refino', categoria: 'DOSE', precoCentavos: 1000, estoque: 20 } })).j;
    const abrir = async () => (await srv.req('POST', '/api/comandas',
      { token: portaria, corpo: { tipo: 'MESA', cliente: 'Mesa refino' } })).j.numero;
    const c1 = await abrir();
    const lanc = await srv.req('POST', `/api/comandas/${c1}/itens`,
      { token: joao, corpo: { produtoId: prod.id, qtd: 3 } });
    check('lançamento base ok', lanc.status === 201, lanc.texto.slice(0, 100));
    const itemId = lanc.j.itemId;
    const fechar = await srv.req('POST', `/api/comandas/${c1}/fechar`,
      { token: caixa, corpo: { parcelas: [{ forma: 'PIX', valorCentavos: 3300 }] } });
    check('fechamento base ok', fechar.status === 200, fechar.texto.slice(0, 100));
    // A1: cancelar item de comanda fechada
    const canc = await srv.req('POST', `/api/itens/${itemId}/cancelar`,
      { token: caixa, corpo: { motivo: 'tarde demais' } });
    const prodDepois = (await srv.req('GET', '/api/produtos', { token: adm })).j.find(x => x.id === prod.id);
    check('A1 cancelar item de comanda FECHADA = 409 e estoque intacto',
      canc.status === 409 && prodDepois.estoque === 17, `${canc.status} estoque=${prodDepois.estoque}`);
    // M3: comissão só do autor
    const mvJoao = await srv.req('GET', '/api/minhas-vendas', { token: joao });
    const mvJoao2 = await srv.req('GET', '/api/minhas-vendas', { token: joao2 });
    check('M3 nome igual ao login de outro NÃO credita comissão',
      mvJoao.j.totalVendidoCentavos === 3000 && mvJoao2.j.totalVendidoCentavos === 0,
      `joao=${mvJoao.j.totalVendidoCentavos} joao2=${mvJoao2.j.totalVendidoCentavos}`);
    // M1: portaria sem valores de fechadas
    const pLista = await srv.req('GET', '/api/comandas?status=FECHADA', { token: portaria });
    const pGet = await srv.req('GET', `/api/comandas/${c1}`, { token: portaria });
    const pRecibo = await srv.req('GET', `/api/comandas/${c1}/recibo`, { token: portaria });
    check('M1 portaria não lista/consulta/recibo de fechada (403)',
      pLista.status === 403 && pGet.status === 403 && pRecibo.status === 403,
      `${pLista.status}/${pGet.status}/${pRecibo.status}`);
    // M2: quantidade
    const c2 = await abrir();
    const qFrac = await srv.req('POST', `/api/comandas/${c2}/itens`,
      { token: joao, corpo: { produtoId: prod.id, qtd: 1.5 } });
    const quarto = (await srv.req('GET', '/api/produtos', { token: adm })).j.find(x => x.categoria === 'QUARTO');
    const qHuge = await srv.req('POST', `/api/comandas/${c2}/itens`,
      { token: joao, corpo: { produtoId: quarto.id, qtd: 100000 } });
    check('M2 qtd fracionada e qtd gigante = 400', qFrac.status === 400 && qHuge.status === 400);
    // B1: tipos errados = 400 (não 500)
    const t1 = await srv.req('POST', '/api/produtos', { token: adm,
      corpo: { nome: 'X', categoria: 123, precoCentavos: 100, estoque: 1 } });
    const t2 = await srv.req('POST', '/api/comandas', { token: portaria, corpo: { tipo: 123, cliente: 'M' } });
    const t3 = await srv.req('POST', `/api/comandas/${c2}/itens`,
      { token: joao, corpo: { produtoId: prod.id, qtd: 1, opcao: 123 } });
    const t4 = await srv.req('POST', '/api/login', { corpo: { login: 'joao', senha: 123 } });
    check('B1 tipos errados viram 400/401, nunca 500',
      t1.status === 400 && t2.status === 400 && t3.status === 400 && t4.status === 401,
      `${t1.status}/${t2.status}/${t3.status}/${t4.status}`);
    // B5: login não enumera
    const lInex = await srv.req('POST', '/api/login', { corpo: { login: 'ninguem', senha: 'x12345' } });
    const lErr = await srv.req('POST', '/api/login', { corpo: { login: 'joao2', senha: 'errada1' } });
    check('B5 login inexistente e senha errada: mesma mensagem',
      lInex.j.erro === lErr.j.erro && lInex.status === 401 && lErr.status === 401);
    // M4: taxaComissao
    const u0 = await srv.req('POST', '/api/usuarios', { token: adm,
      corpo: { nome: 'Zero', login: 'zero', senha: 'zero1234', perfil: 'GARCOM', taxaComissao: 0 } });
    const uNeg = await srv.req('POST', '/api/usuarios', { token: adm,
      corpo: { nome: 'Neg', login: 'neg', senha: 'neg1234', perfil: 'GARCOM', taxaComissao: -50 } });
    const uTxt = await srv.req('POST', '/api/usuarios', { token: adm,
      corpo: { nome: 'Txt', login: 'txt', senha: 'txt1234', perfil: 'GARCOM', taxaComissao: 'abc' } });
    check('M4 taxaComissao 0 vale; negativa/texto = 400',
      u0.status === 201 && u0.j.taxaComissao === 0 && uNeg.status === 400 && uTxt.status === 400,
      `${u0.status}/${u0.j && u0.j.taxaComissao}/${uNeg.status}/${uTxt.status}`);
    // M6: juntar preserva opção e repetir rodada funciona
    const gin = (await srv.req('GET', '/api/produtos', { token: adm })).j.find(x => x.nome === 'Gin');
    const cA = await abrir(); const cB = await abrir();
    await srv.req('POST', `/api/comandas/${cA}/itens`,
      { token: joao, corpo: { produtoId: gin.id, qtd: 1, opcao: 'Tônica' } });
    await srv.req('POST', `/api/comandas/${cA}/juntar`, { token: caixa, corpo: { destinoNumero: cB } });
    const rodada = await srv.req('GET', `/api/comandas/${cB}/ultima-rodada`, { token: joao });
    const repetir = await srv.req('POST', `/api/comandas/${cB}/repetir-rodada`,
      { token: joao, corpo: { chaveIdempotencia: 'refino-rodada-1' } });
    check('M6 opção limpa após juntar e repetir rodada = 201',
      rodada.j.itens[0].opcao === 'Tônica' && repetir.status === 201,
      `${JSON.stringify(rodada.j.itens)} repetir=${repetir.status}`);
    // M7: troca de categoria não cria estoque
    const pq = (await srv.req('POST', '/api/produtos', { token: adm,
      corpo: { nome: 'Quarto Teste', categoria: 'QUARTO', precoCentavos: 5000, estoque: 5 } })).j;
    const cQ = await abrir();
    const lq = await srv.req('POST', `/api/comandas/${cQ}/itens`,
      { token: joao, corpo: { produtoId: pq.id, qtd: 3 } });
    await srv.req('PUT', `/api/produtos/${pq.id}`, { token: adm, corpo: { categoria: 'CERVEJA' } });
    await srv.req('POST', `/api/itens/${lq.j.itemId}/cancelar`, { token: caixa, corpo: { motivo: 'teste' } });
    const pqDepois = (await srv.req('GET', '/api/produtos', { token: adm })).j.find(x => x.id === pq.id);
    check('M7 cancelar após troca de categoria não cria estoque fantasma',
      pqDepois.estoque === 5, `estoque=${pqDepois.estoque}`);
    // B7: PUT opcoes
    const putOp = await srv.req('PUT', `/api/produtos/${prod.id}`, { token: adm,
      corpo: { opcoes: ['Com gelo', 'Sem gelo'] } });
    check('B7 PUT produto aceita e grava opcoes',
      putOp.status === 200 && String(putOp.j.opcoes).includes('Com gelo'), putOp.texto.slice(0, 100));
    await srv.req('PUT', `/api/produtos/${prod.id}`, { token: adm, corpo: { opcoes: null } });
    // M12: idempotência confere comanda/produto e item desfeito
    const cI = await abrir(); const cJ = await abrir();
    const li = await srv.req('POST', `/api/comandas/${cI}/itens`, { token: joao,
      corpo: { produtoId: prod.id, qtd: 1, chaveIdempotencia: 'refino-chave-1' } });
    const reuso = await srv.req('POST', `/api/comandas/${cJ}/itens`, { token: joao,
      corpo: { produtoId: prod.id, qtd: 1, chaveIdempotencia: 'refino-chave-1' } });
    await srv.req('POST', `/api/itens/${li.j.itemId}/desfazer`, { token: joao, corpo: {} });
    const reenvio = await srv.req('POST', `/api/comandas/${cI}/itens`, { token: joao,
      corpo: { produtoId: prod.id, qtd: 1, chaveIdempotencia: 'refino-chave-1' } });
    check('M12 reuso de chave em outra comanda e reenvio pós-desfazer = 409',
      reuso.status === 409 && reenvio.status === 409, `${reuso.status}/${reenvio.status}`);
    // B2: fechar vazia
    const cV = await abrir();
    const fV = await srv.req('POST', `/api/comandas/${cV}/fechar`, { token: caixa, corpo: {} });
    check('B2 comanda vazia fecha SEM_PAGAMENTO total 0',
      fV.status === 200 && fV.j.forma === 'SEM_PAGAMENTO' && fV.j.totalGeralCentavos === 0,
      fV.texto.slice(0, 120));
    // B6/B4/B8: parcelas demais, cliente de parcela inexistente, taxa fixa absurda
    const cP = await abrir();
    await srv.req('POST', `/api/comandas/${cP}/itens`, { token: joao, corpo: { produtoId: prod.id, qtd: 1 } });
    const muitas = await srv.req('POST', `/api/comandas/${cP}/fechar`, { token: caixa,
      corpo: { parcelas: Array.from({ length: 21 }, () => ({ forma: 'PIX', valorCentavos: 52 })) } });
    const cliFake = await srv.req('POST', `/api/comandas/${cP}/fechar`, { token: caixa,
      corpo: { parcelas: [{ forma: 'PIX', valorCentavos: 1100, clienteId: 999999 }] } });
    const taxaAbsurda = await srv.req('POST', `/api/comandas/${cP}/fechar`, { token: caixa,
      corpo: { taxaServicoCentavos: 500000, parcelas: [{ forma: 'PIX', valorCentavos: 501000 }] } });
    check('B6/B4/B8 21 parcelas, cliente inexistente e taxa fixa > subtotal = 400',
      muitas.status === 400 && cliFake.status === 400 && taxaAbsurda.status === 400,
      `${muitas.status}/${cliFake.status}/${taxaAbsurda.status}`);
    // M8: CSV sem fórmula
    const cli = (await srv.req('POST', '/api/clientes', { token: caixa,
      corpo: { nome: '=2+5+cmd', limiteFiadoCentavos: 100000 } })).j;
    const cF = await abrir();
    await srv.req('POST', `/api/comandas/${cF}/itens`, { token: joao, corpo: { produtoId: prod.id, qtd: 1 } });
    await srv.req('POST', `/api/comandas/${cF}/fechar`, { token: caixa,
      corpo: { parcelas: [{ forma: 'FIADO', valorCentavos: 1100, clienteId: cli.id }] } });
    const csv = await srv.req('GET', '/api/export/fiado.csv', { token: caixa });
    check('M8 CSV neutraliza fórmula (prefixo \')',
      csv.texto.includes("'=2+5+cmd") && !/(^|;)=2\+5/m.test(csv.texto), csv.texto.slice(0, 120));
    // M9: redefinir senha expulsa sessão
    const joaoToken2 = await login('joao', 'joao1234');
    const usuarios = (await srv.req('GET', '/api/usuarios', { token: adm })).j;
    const joaoId = usuarios.find(u => u.login === 'joao').id;
    await srv.req('POST', `/api/usuarios/${joaoId}/redefinir-senha`,
      { token: adm, corpo: { novaSenha: 'nova12345' } });
    const meDepois = await srv.req('GET', '/api/me', { token: joaoToken2 });
    check('M9 sessão antiga morre ao redefinir a senha', meDepois.status === 401);
    // M11/B8: relatório por período local + data impossível
    const relOntem = await srv.req('GET', `/api/relatorios?de=${ontemLocal}&ate=${ontemLocal}`, { token: caixa });
    const relHoje = await srv.req('GET', `/api/relatorios?de=${hojeLocal}&ate=${hojeLocal}`, { token: caixa });
    const relRuim = await srv.req('GET', '/api/relatorios?de=2026-02-30&ate=2026-02-30', { token: caixa });
    check('M11 fechadas/cancelados de hoje não aparecem no relatório de ontem',
      relOntem.j.fechadas.qtd === 0 && relOntem.j.cancelados.qtd === 0 && relHoje.j.fechadas.qtd >= 1,
      `ontem=${JSON.stringify(relOntem.j.fechadas)}/${relOntem.j.cancelados.qtd} hoje=${relHoje.j.fechadas.qtd}`);
    check('B8 validarPeriodo rejeita 2026-02-30', relRuim.status === 400);
    // M10: NFC-e URL
    const nfceHttp = await srv.req('PUT', '/api/configuracoes/nfce', { token: adm,
      corpo: { ativo: true, urlBase: 'http://127.0.0.1:9999', token: 'tok123456' } });
    const nfcePriv = await srv.req('PUT', '/api/configuracoes/nfce', { token: adm,
      corpo: { ativo: true, urlBase: 'https://10.0.0.5', token: 'tok123456' } });
    const nfceOk = await srv.req('PUT', '/api/configuracoes/nfce', { token: adm,
      corpo: { ativo: false, urlBase: 'https://provedor.exemplo.com.br', token: 'tok123456' } });
    check('M10 NFC-e só https público (http/loopback/privado = 400)',
      nfceHttp.status === 400 && nfcePriv.status === 400 && nfceOk.status === 200,
      `${nfceHttp.status}/${nfcePriv.status}/${nfceOk.status}`);
    // B8: restore malformado = 400
    const r1 = await srv.req('POST', '/api/restore', { token: adm,
      corpo: { app: 'NOX AUREA', produtos: [], comandas: [], itens: [], usuarios: [], clientes: {} } });
    const r2 = await srv.req('POST', '/api/restore', { token: adm,
      corpo: { app: 'NOX AUREA', produtos: [], comandas: [], itens: [], usuarios: [],
        config: [{ chave: 'a', valor: '1' }, { chave: 'a', valor: '2' }] } });
    check('B8 restore malformado = 400 (não 500)', r1.status === 400 && r2.status === 400);
    // A3/M10: demo não cria usuário nem configura NFC-e
    const demo = await srv.req('POST', '/api/demo', { corpo: {} });
    const demoAdm = await srv.req('POST', '/api/demo/entrar',
      { corpo: { slug: demo.j.demo.slug, perfil: 'ADMINISTRADOR' } });
    const demoCria = await srv.req('POST', '/api/usuarios', { token: demoAdm.j.token,
      corpo: { nome: 'X', login: 'admin2', senha: 'admin12345', perfil: 'GARCOM' } });
    const demoNfce = await srv.req('PUT', '/api/configuracoes/nfce', { token: demoAdm.j.token,
      corpo: { ativo: true, urlBase: 'https://provedor.exemplo.com.br', token: 'tok123456' } });
    check('A3/M10 admin da demo não cria usuário nem configura NFC-e (403)',
      demoCria.status === 403 && demoNfce.status === 403, `${demoCria.status}/${demoNfce.status}`);
  } finally { srv.parar(); }

  // A2+A3: servidor novo, sem trust proxy: XFF não fura limite da demo
  // e a demo não trava o setup do dono.
  const srv2 = await subir({ NOX_DEMO_MAX_POR_IP: '2' });
  try {
    const d1 = await srv2.req('POST', '/api/demo', { corpo: {}, headers: { 'X-Forwarded-For': '203.0.113.1' } });
    const d2 = await srv2.req('POST', '/api/demo', { corpo: {}, headers: { 'X-Forwarded-For': '203.0.113.2' } });
    const d3 = await srv2.req('POST', '/api/demo', { corpo: {}, headers: { 'X-Forwarded-For': '203.0.113.3' } });
    check('A2 sem NOX_TRUST_PROXY, X-Forwarded-For rotativo não fura o limite da demo',
      d1.status === 201 && d2.status === 201 && d3.status === 429,
      `${d1.status}/${d2.status}/${d3.status}`);
    const setup2 = await srv2.req('POST', '/api/setup', { corpo: {
      nomeBar: 'Bar Novo', nome: 'Dono', login: 'admin', senha: 'admin12345', aceiteTermos: true } });
    check('A3 setup do dono funciona mesmo com demos ativas', setup2.status === 201,
      setup2.texto.slice(0, 120));
  } finally { srv2.parar(); }

  // A4+B8: NFC-e dupla emissão concorrente + throttle super-admin
  let hits = 0;
  const fake = http.createServer((rq, rs) => {
    hits++;
    setTimeout(() => { rs.setHeader('Content-Type', 'application/json');
      rs.end(JSON.stringify({ chave: 'CHAVE' + hits, protocolo: 'P' + hits })); }, 500);
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const srv3 = await subir({ NOX_NFCE_URL_LOCAL: '1', SUPER_ADMIN_TOKEN: 'token-super-teste-123456' });
  try {
    await srv3.req('POST', '/api/setup', { corpo: {
      nomeBar: 'Bar Nfce', nome: 'Dono', login: 'admin', senha: 'admin12345', aceiteTermos: true,
      usuariosPadrao: [{ nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' }] } });
    const adm3 = (await srv3.req('POST', '/api/login', { corpo: { login: 'admin', senha: 'admin12345' } })).j.token;
    const caixa3 = (await srv3.req('POST', '/api/login', { corpo: { login: 'caixa', senha: 'caixa123' } })).j.token;
    await srv3.req('PUT', '/api/configuracoes/nfce', { token: adm3, corpo: {
      ativo: true, provedor: 'outro', urlBase: `http://127.0.0.1:${fake.address().port}`,
      token: 'token-nfce-teste', emitirAutomaticoAoFechar: false } });
    const prod3 = (await srv3.req('GET', '/api/produtos', { token: adm3 })).j[0];
    const c3 = (await srv3.req('POST', '/api/comandas', { token: caixa3, corpo: { tipo: 'MESA', cliente: 'M' } })).j.numero;
    await srv3.req('POST', `/api/comandas/${c3}/itens`, { token: adm3, corpo: { produtoId: prod3.id, qtd: 1 } });
    const total3 = Math.round(prod3.precoCentavos * 1.1);
    await srv3.req('POST', `/api/comandas/${c3}/fechar`,
      { token: caixa3, corpo: { parcelas: [{ forma: 'PIX', valorCentavos: total3 }] } });
    const [e1, e2] = await Promise.all([
      srv3.req('POST', `/api/comandas/${c3}/nfce/emitir`, { token: caixa3, corpo: {} }),
      srv3.req('POST', `/api/comandas/${c3}/nfce/emitir`, { token: caixa3, corpo: {} }),
    ]);
    check('A4 NFC-e concorrente emite UMA vez só',
      hits === 1 && (e1.j.nfce.status === 'emitida' || e2.j.nfce.status === 'emitida'),
      `hits=${hits} ${e1.j.nfce.status}/${e2.j.nfce.status}`);
    let ultimoSuper = null;
    for (let i = 0; i < 21; i++)
      ultimoSuper = await srv3.req('GET', '/api/super/estabelecimentos',
        { headers: { 'X-Super-Admin-Token': 'errado-' + i } });
    check('B8 super-admin tem throttle (429 após 20 falhas)', ultimoSuper.status === 429,
      String(ultimoSuper.status));
  } finally { srv3.parar(); fake.close(); }

  console.log(`\n${total - falhas}/${total} checks verdes`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error('ERRO no teste:', e); process.exit(1); });

