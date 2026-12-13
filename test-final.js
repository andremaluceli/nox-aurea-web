// Teste da v3.0.0 FINAL (mercado): atalhos do garçom (favoritos/
// recentes/última mistura), rodada + repetir rodada idempotente,
// desfazer em 30s, demonstração um-clique isolada com expiração,
// /conheca, /ajuda + /api/ajuda, dashboard 7 dias, backup com
// preferências (e restore de backup antigo sem o campo), health 3.0.0.
// Servidores próprios com bancos TEMPORÁRIOS; banco real intocado.
// Uso: node test-final.js   (não precisa de servidor ligado)
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

let falhas = 0;
let total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
const SUPER = 'token-super-admin-de-teste-123456';

async function portaLivre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}
async function subirServidor(dbPath, envExtra = {}) {
  const porta = await portaLivre();
  const base = `http://127.0.0.1:${porta}`;
  const env = { ...process.env, PORT: String(porta), DB_PATH: dbPath, ...envExtra };
  if (!('SUPER_ADMIN_TOKEN' in envExtra)) delete env.SUPER_ADMIN_TOKEN;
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
function reqDe(base) {
  return async (p, token, body, method = 'POST', headers = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const texto = await r.text();
    let j = {};
    try { j = JSON.parse(texto); } catch { /* página HTML */ }
    return { status: r.status, j, texto };
  };
}
const login = (req, l, s) => req('/api/login', null, { login: l, senha: s });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-final-'));
  const servidores = [];
  try {
    // ================= servidor principal =================
    const dbPath = path.join(tmp, 'principal.db');
    const srv = await subirServidor(dbPath, { SUPER_ADMIN_TOKEN: SUPER });
    servidores.push(srv);
    const req = reqDe(srv.base);
    const sql = (fn) => {
      const db = new Database(dbPath);
      db.pragma('busy_timeout = 5000');
      try { return fn(db); } finally { db.close(); }
    };

    const health = await req('/api/health', null, null, 'GET');
    check('health v3.3.1', health.status === 200 && health.j.versao === '3.3.1', JSON.stringify(health.j));

    // ---- /conheca e /ajuda públicas ----
    const conheca = await req('/conheca', null, null, 'GET');
    const conhecaJs = await req('/conheca.js', null, null, 'GET');
    check('/conheca 200 com preço piloto, CTA demo e mockup (JS externo /conheca.js)',
      conheca.status === 200 && conheca.texto.includes('R$ 79,90–99,90/mês')
      && conheca.texto.includes('Testar demonstração') && conheca.texto.includes('/conheca.js')
      && conhecaJs.status === 200 && conhecaJs.texto.includes('/api/demo')
      && conhecaJs.texto.includes('nox-token') && conhecaJs.texto.includes('nox-demo')
      && conheca.texto.includes('Coquetel Tropical') && conheca.texto.includes('Confirmar lançamento')
      && conheca.texto.includes('Perguntas frequentes') && !conheca.texto.includes('http://') && !conheca.texto.includes('https://'));
    const ajudaPag = await req('/ajuda', null, null, 'GET');
    check('/ajuda 200 com os 4 perfis',
      ajudaPag.status === 200 && ajudaPag.texto.includes('Garçom') && ajudaPag.texto.includes('Caixa')
      && ajudaPag.texto.includes('Portaria') && ajudaPag.texto.includes('Administrador'));

    // ---- bar real A + equipe ----
    const setup = await req('/api/setup', null, {
      nomeBar: 'Bar A', nome: 'Admin A', login: 'admin', senha: 'admin123', aceiteTermos: true,
    });
    check('setup bar A', setup.status === 201, JSON.stringify(setup.j).slice(0, 200));
    const admin = (await login(req, 'admin', 'admin123')).j.token;
    for (const [nome, l, perfil] of [
      ['Garcom Um', 'garcom', 'GARCOM'], ['Garcom Dois', 'garcom2', 'GARCOM'],
      ['Caixa Um', 'caixa', 'CAIXA'], ['Portaria Um', 'portaria', 'PORTARIA'],
    ]) await req('/api/usuarios', admin, { nome, login: l, senha: l + '1234', perfil });
    const garcom = (await login(req, 'garcom', 'garcom1234')).j.token;
    const garcom2 = (await login(req, 'garcom2', 'garcom21234')).j.token;
    const caixa = (await login(req, 'caixa', 'caixa1234')).j.token;
    const portaria = (await login(req, 'portaria', 'portaria1234')).j.token;
    check('logins da equipe A', !!(admin && garcom && garcom2 && caixa && portaria));

    for (const [token, perfil] of [[garcom, 'GARCOM'], [caixa, 'CAIXA'], [portaria, 'PORTARIA'], [admin, 'ADMINISTRADOR']]) {
      const a = await req('/api/ajuda', token, null, 'GET');
      check(`/api/ajuda ${perfil}`, a.status === 200 && a.j.perfil === perfil
        && Array.isArray(a.j.passos) && a.j.passos.length >= 3 && Array.isArray(a.j.atalhos));
    }
    check('/api/ajuda sem login -> 401', (await req('/api/ajuda', null, null, 'GET')).status === 401);

    // ---- bar B (outro tenant) via super-admin ----
    const provB = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar B', adminLogin: 'adminb', adminSenha: 'adminb123', aceiteTermos: true,
    }, 'POST', { 'x-super-admin-token': SUPER });
    check('super-admin provisiona bar B', provB.status === 201, JSON.stringify(provB.j).slice(0, 200));
    const adminB = (await login(req, 'adminb', 'adminb123')).j.token;
    await req('/api/usuarios', adminB, { nome: 'Garcom B', login: 'garcomb', senha: 'garcomb123', perfil: 'GARCOM' });
    await req('/api/usuarios', adminB, { nome: 'Portaria B', login: 'portariab', senha: 'portariab123', perfil: 'PORTARIA' });
    const garcomB = (await login(req, 'garcomb', 'garcomb123')).j.token;
    const portariaB = (await login(req, 'portariab', 'portariab123')).j.token;
    const produtosB = (await req('/api/produtos', adminB, null, 'GET')).j;
    const heinikenB = produtosB.find(p => p.nome === 'Heiniken' && p.categoria === 'CERVEJA');
    const comandaB = (await req('/api/comandas', portariaB, { tipo: 'MESA', cliente: 'Cliente B' })).j;
    const itemB = await req(`/api/comandas/${comandaB.numero}/itens`, garcomB, { produtoId: heinikenB.id, qtd: 1 });
    check('bar B com comanda e item próprios', itemB.status === 201);

    const produtos = (await req('/api/produtos', admin, null, 'GET')).j;
    const porNome = (nome, cat) => produtos.find(p => p.nome === nome && (!cat || p.categoria === cat));
    const gin = porNome('Gin', 'COQUETEL TROPICAL');
    const heiniken = porNome('Heiniken', 'CERVEJA');
    const stella = porNome('Stella', 'CERVEJA');
    const corona = porNome('Corona', 'CERVEJA');
    const bud = porNome('Budweiser', 'CERVEJA');
    const caipira = porNome('Caipira', 'COQUETEL TROPICAL');
    const estoqueDe = async (id) => (await req('/api/produtos', admin, null, 'GET')).j.find(p => p.id === id).estoque;

    // ---- atalhos vazios -> lançamento com rodada grava mistura/recentes ----
    const atalhos0 = await req('/api/garcom/atalhos', garcom, null, 'GET');
    check('atalhos começam vazios', atalhos0.status === 200
      && atalhos0.j.favoritos.length === 0 && atalhos0.j.recentes.length === 0
      && Object.keys(atalhos0.j.ultimasMisturas).length === 0, JSON.stringify(atalhos0.j));
    check('atalhos p/ caixa -> 403', (await req('/api/garcom/atalhos', caixa, null, 'GET')).status === 403);

    const comanda1 = (await req('/api/comandas', portaria, { tipo: 'MESA', cliente: 'Mesa 1' })).j;
    const rodadaInvalida = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, rodadaId: 'x' });
    check('rodadaId inválido -> 400', rodadaInvalida.status === 400);
    const lancaGin = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: gin.id, qtd: 2, opcao: 'Tônica', rodadaId: 'rodada-0001', chaveIdempotencia: 'chave-gin-0001' });
    const lancaHeiniken = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, rodadaId: 'rodada-0001', chaveIdempotencia: 'chave-hei-0001' });
    check('lançamentos com rodadaId', lancaGin.status === 201 && lancaHeiniken.status === 201
      && lancaGin.j.rodadaId === 'rodada-0001');

    const atalhos1 = await req('/api/garcom/atalhos', garcom, null, 'GET');
    const recenteGin = atalhos1.j.recentes.find(r => r.produtoId === gin.id);
    check('recentes reais agrupados + última mistura gravada',
      atalhos1.j.recentes[0].produtoId === heiniken.id
      && recenteGin && recenteGin.opcao === 'Tônica' && recenteGin.qtd === 2 && !!recenteGin.ultimaEm
      && atalhos1.j.ultimasMisturas[gin.id] === 'Tônica', JSON.stringify(atalhos1.j));
    const atalhosGarcom2 = await req('/api/garcom/atalhos', garcom2, null, 'GET');
    check('isolamento de atalhos entre usuários',
      atalhosGarcom2.j.recentes.length === 0 && Object.keys(atalhosGarcom2.j.ultimasMisturas).length === 0);

    // ---- favoritos ----
    const favGin = await req(`/api/garcom/favoritos/${gin.id}`, garcom, { favorito: true });
    const favToggle = await req(`/api/garcom/favoritos/${heiniken.id}`, garcom, {});
    check('favoritar explícito e toggle', favGin.j.favorito === true && favToggle.j.favorito === true);
    const favInvalido = await req(`/api/garcom/favoritos/${gin.id}`, garcom, { favorito: 'sim' });
    check('favorito não-booleano -> 400', favInvalido.status === 400);
    const favOutroBar = await req(`/api/garcom/favoritos/${heinikenB.id}`, garcom, { favorito: true });
    check('favoritar produto de outro bar -> 404', favOutroBar.status === 404);
    check('favoritos p/ caixa -> 403',
      (await req(`/api/garcom/favoritos/${gin.id}`, caixa, { favorito: true })).status === 403);
    const atalhos2 = await req('/api/garcom/atalhos', garcom, null, 'GET');
    check('favoritos listados com última mistura preservada',
      atalhos2.j.favoritos.length === 2
      && atalhos2.j.favoritos.some(f => f.produtoId === gin.id && f.opcao === 'Tônica')
      && atalhos2.j.ultimasMisturas[gin.id] === 'Tônica', JSON.stringify(atalhos2.j.favoritos));
    const desfav = await req(`/api/garcom/favoritos/${heiniken.id}`, garcom, {});
    check('toggle desfavorita', desfav.j.favorito === false);

    // ---- última rodada / repetir ----
    const ultima = await req(`/api/comandas/${comanda1.numero}/ultima-rodada`, garcom, null, 'GET');
    check('última rodada agregada c/ total atual',
      ultima.status === 200 && ultima.j.rodadaId === 'rodada-0001' && ultima.j.itens.length === 2
      && ultima.j.totalCentavos === 2 * 8000 + 2350, JSON.stringify(ultima.j));
    check('última rodada de outro garçom -> 404',
      (await req(`/api/comandas/${comanda1.numero}/ultima-rodada`, garcom2, null, 'GET')).status === 404);
    check('última rodada comanda inexistente -> 404',
      (await req('/api/comandas/999999/ultima-rodada', garcom, null, 'GET')).status === 404);
    check('repetir sem chave -> 400',
      (await req(`/api/comandas/${comanda1.numero}/repetir-rodada`, garcom, {})).status === 400);

    await req(`/api/produtos/${gin.id}`, admin, { precoCentavos: 9000 }, 'PUT');
    const ultimaPrecoNovo = await req(`/api/comandas/${comanda1.numero}/ultima-rodada`, garcom, null, 'GET');
    check('última rodada usa preço ATUAL do catálogo', ultimaPrecoNovo.j.totalCentavos === 2 * 9000 + 2350);
    const estoqueGinAntes = await estoqueDe(gin.id);
    const estoqueHeiAntes = await estoqueDe(heiniken.id);
    const repetir = await req(`/api/comandas/${comanda1.numero}/repetir-rodada`, garcom,
      { chaveIdempotencia: 'repetir-0001' });
    check('repetir rodada relança tudo c/ preço atual e novo rodadaId',
      repetir.status === 201 && repetir.j.duplicado === false && repetir.j.itens.length === 2
      && repetir.j.totalCentavos === 20350 && repetir.j.rodadaId && repetir.j.rodadaId !== 'rodada-0001'
      && repetir.j.comanda.itens.filter(i => i.status === 'ATIVO').length === 4,
      JSON.stringify(repetir.j).slice(0, 300));
    check('repetir baixou estoque', (await estoqueDe(gin.id)) === estoqueGinAntes - 2
      && (await estoqueDe(heiniken.id)) === estoqueHeiAntes - 1);
    const repetirDeNovo = await req(`/api/comandas/${comanda1.numero}/repetir-rodada`, garcom,
      { chaveIdempotencia: 'repetir-0001' });
    check('repetir idempotente: duplicado sem relançar nem baixar estoque',
      repetirDeNovo.status === 200 && repetirDeNovo.j.duplicado === true
      && repetirDeNovo.j.itens.map(i => i.itemId).join() === repetir.j.itens.map(i => i.itemId).join()
      && (await estoqueDe(gin.id)) === estoqueGinAntes - 2);

    // estoque insuficiente: tudo ou nada
    await req(`/api/produtos/${gin.id}`, admin, { estoque: 1 }, 'PUT');
    const itensAntes = (await req(`/api/comandas/${comanda1.numero}`, garcom, null, 'GET')).j.itens.length;
    const repetirSemEstoque = await req(`/api/comandas/${comanda1.numero}/repetir-rodada`, garcom,
      { chaveIdempotencia: 'repetir-0002' });
    const itensDepois = (await req(`/api/comandas/${comanda1.numero}`, garcom, null, 'GET')).j.itens.length;
    check('repetir sem estoque -> erro e nada lançado (tudo ou nada)',
      repetirSemEstoque.status === 400 && itensDepois === itensAntes && (await estoqueDe(gin.id)) === 1);
    await req(`/api/produtos/${gin.id}`, admin, { estoque: 50, precoCentavos: 8000 }, 'PUT');

    // rodada legada (sem rodada_id): agrupa pela mesma hora
    const comandaLegado = (await req('/api/comandas', portaria, { tipo: 'MESA', cliente: 'Legado' })).j;
    const leg1 = await req(`/api/comandas/${comandaLegado.numero}/itens`, garcom,
      { produtoId: caipira.id, qtd: 1, opcao: 'Morango' });
    const leg2 = await req(`/api/comandas/${comandaLegado.numero}/itens`, garcom,
      { produtoId: stella.id, qtd: 2 });
    sql(db => db.prepare("UPDATE itens SET hora='2026-12-11 20:00:00' WHERE id IN (?,?)")
      .run(leg1.j.itemId, leg2.j.itemId));
    const ultimaLegado = await req(`/api/comandas/${comandaLegado.numero}/ultima-rodada`, garcom, null, 'GET');
    check('rodada legada agrupa por hora+lancadoPor',
      ultimaLegado.status === 200 && ultimaLegado.j.rodadaId === null && ultimaLegado.j.itens.length === 2
      && ultimaLegado.j.totalCentavos === 6000 + 2 * 2300, JSON.stringify(ultimaLegado.j));

    // ---- desfazer ----
    const estoqueStellaAntes = await estoqueDe(stella.id);
    const lancaStella = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: stella.id, qtd: 3 });
    check('lançamento p/ desfazer baixou estoque', (await estoqueDe(stella.id)) === estoqueStellaAntes - 3);
    check('desfazer de outro autor -> 403',
      (await req(`/api/itens/${lancaStella.j.itemId}/desfazer`, garcom2, {})).status === 403);
    check('desfazer p/ caixa -> 403',
      (await req(`/api/itens/${lancaStella.j.itemId}/desfazer`, caixa, {})).status === 403);
    const desfazer = await req(`/api/itens/${lancaStella.j.itemId}/desfazer`, garcom, {});
    const itemDesfeito = desfazer.j.comanda?.itens.find(i => i.id === lancaStella.j.itemId);
    check('desfazer sucesso: estoque devolvido, CANCELADO, obs registra',
      desfazer.status === 200 && desfazer.j.ok === true
      && (await estoqueDe(stella.id)) === estoqueStellaAntes
      && itemDesfeito.status === 'CANCELADO' && itemDesfeito.obs.includes('desfeito'));
    check('desfazer item já cancelado -> 409',
      (await req(`/api/itens/${lancaStella.j.itemId}/desfazer`, garcom, {})).status === 409);
    const auditoria = await req('/api/auditoria?texto=DESFEITO', admin, null, 'GET');
    check('desfazer gera auditoria', auditoria.j.total >= 1
      && auditoria.j.itens[0].texto.includes('DESFEITO'));

    // fora da janela (hora manipulada no SQLite temporário)
    const lancaCorona = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: corona.id, qtd: 1 });
    sql(db => db.prepare("UPDATE itens SET hora=datetime('now','-60 seconds') WHERE id=?")
      .run(lancaCorona.j.itemId));
    check('desfazer fora da janela de 30s -> 409',
      (await req(`/api/itens/${lancaCorona.j.itemId}/desfazer`, garcom, {})).status === 409);

    // item pago em parcial
    const lancaBud = await req(`/api/comandas/${comanda1.numero}/itens`, garcom,
      { produtoId: bud.id, qtd: 1 });
    const parcial = await req(`/api/comandas/${comanda1.numero}/pagamento-parcial`, caixa,
      { itemIds: [lancaBud.j.itemId], formaPagamento: 'PIX' });
    check('pagamento parcial p/ fixture do desfazer', parcial.status === 201, JSON.stringify(parcial.j).slice(0, 200));
    check('desfazer item pago -> 409',
      (await req(`/api/itens/${lancaBud.j.itemId}/desfazer`, garcom, {})).status === 409);

    // comanda fechada
    const comanda2 = (await req('/api/comandas', portaria, { tipo: 'MESA', cliente: 'Fecha' })).j;
    const lancaFecha = await req(`/api/comandas/${comanda2.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1 });
    await req(`/api/comandas/${comanda2.numero}/fechar`, caixa, { formaPagamento: 'PIX' });
    check('desfazer em comanda fechada -> 409',
      (await req(`/api/itens/${lancaFecha.j.itemId}/desfazer`, garcom, {})).status === 409);
    check('desfazer item de outro bar -> 404',
      (await req(`/api/itens/${itemB.j.itemId}/desfazer`, garcom, {})).status === 404);

    // ---- dashboard 7 dias ----
    const dash = await req('/api/dashboard', admin, null, 'GET');
    const hojeUtc = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()); // servidor usa fuso America/Sao_Paulo
    check('dashboard vendasUltimos7Dias (7 dias, hoje por último, com venda)',
      dash.status === 200 && dash.j.vendasUltimos7Dias.length === 7
      && dash.j.vendasUltimos7Dias[6].dia === hojeUtc
      && dash.j.vendasUltimos7Dias[6].totalCentavos >= 2350
      && dash.j.vendasUltimos7Dias.every(d => Number.isInteger(d.totalCentavos)),
      JSON.stringify(dash.j.vendasUltimos7Dias));

    // ---- backup com preferências + restore antigo sem o campo ----
    const backup = await req('/api/backup', admin, null, 'GET');
    check('backup inclui preferenciasGarcom',
      backup.status === 200 && Array.isArray(backup.j.preferenciasGarcom)
      && backup.j.preferenciasGarcom.some(p => p.usuario_login === 'garcom' && p.produto_id === gin.id
        && p.favorito === 1 && p.ultima_opcao === 'Tônica'),
      JSON.stringify(backup.j.preferenciasGarcom));
    const backupAntigo = JSON.parse(JSON.stringify(backup.j));
    delete backupAntigo.preferenciasGarcom;
    delete backupAntigo.backupRegistro;
    const restoreAntigo = await req('/api/restore', admin, backupAntigo);
    check('restore de backup antigo sem preferenciasGarcom funciona', restoreAntigo.status === 200);
    const garcomPosRestore = (await login(req, 'garcom', 'garcom1234')).j.token;
    const atalhosPosAntigo = await req('/api/garcom/atalhos', garcomPosRestore, null, 'GET');
    check('restore antigo zera preferências (sem quebrar)',
      atalhosPosAntigo.j.favoritos.length === 0);
    const backupNovo = JSON.parse(JSON.stringify(backup.j));
    delete backupNovo.backupRegistro;
    const restoreNovo = await req('/api/restore', admin, backupNovo);
    check('restore com preferências funciona', restoreNovo.status === 200);
    const garcomRestaurado = (await login(req, 'garcom', 'garcom1234')).j.token;
    const atalhosRestaurados = await req('/api/garcom/atalhos', garcomRestaurado, null, 'GET');
    check('preferências restauradas remapeadas (favorito + mistura)',
      atalhosRestaurados.j.favoritos.some(f => f.produtoNome === 'Gin')
      && Object.values(atalhosRestaurados.j.ultimasMisturas).includes('Tônica'),
      JSON.stringify(atalhosRestaurados.j));

    // ---- demonstração um-clique ----
    const demo = await req('/api/demo', null, {});
    check('POST /api/demo cria demo e loga como GARCOM',
      demo.status === 201 && demo.j.ok === true && demo.j.usuario.perfil === 'GARCOM'
      && demo.j.demo.slug.startsWith('demo-') && !!demo.j.token
      && demo.j.estabelecimento.demo === true && demo.j.estabelecimento.demoExpiraEm === demo.j.demo.expiraEm
      && Math.abs(new Date(demo.j.demo.expiraEm).getTime() - (Date.now() + 2 * 3600000)) < 120000,
      JSON.stringify(demo.j).slice(0, 300));
    check('demo não expõe senhas', !('senha' in demo.j) && !JSON.stringify(demo.j).includes('senhaHash') && !JSON.stringify(demo.j).includes('"salt"'));
    const demoToken = demo.j.token;
    const produtosDemo = (await req('/api/produtos', demoToken, null, 'GET')).j;
    check('demo tem catálogo padrão de 52', produtosDemo.length === 52);
    const comandasDemo = (await req('/api/comandas?status=ABERTA', demoToken, null, 'GET')).j;
    check('demo tem dados de exemplo marcados',
      comandasDemo.length >= 1 && comandasDemo.every(c => c.demonstracao === 1));
    const atalhosDemo = await req('/api/garcom/atalhos', demoToken, null, 'GET');
    check('demo garçom já tem recentes dos dados de exemplo', atalhosDemo.j.recentes.length >= 1);
    // isolamento demo <-> real nos dois sentidos
    check('demo não vê comanda do bar real -> 404',
      (await req(`/api/comandas/${comanda1.numero}`, demoToken, null, 'GET')).status === 404);
    check('bar real não vê comanda da demo -> 404',
      (await req(`/api/comandas/${comandasDemo[0].numero}`, garcomRestaurado, null, 'GET')).status === 404);
    check('demo favoritar produto do bar real -> 404',
      (await req(`/api/garcom/favoritos/${gin.id}`, demoToken, { favorito: true })).status === 404);
    check('cardápio público da demo -> 404',
      (await req(`/api/cardapio/${demo.j.demo.slug}`, null, null, 'GET')).status === 404);

    const demoCaixa = await req('/api/demo/entrar', null, { slug: demo.j.demo.slug, perfil: 'CAIXA' });
    check('demo/entrar troca p/ CAIXA', demoCaixa.status === 200
      && demoCaixa.j.usuario.perfil === 'CAIXA' && demoCaixa.j.demo.slug === demo.j.demo.slug);
    const demoAdmin = await req('/api/demo/entrar', null, { slug: demo.j.demo.slug, perfil: 'ADMINISTRADOR' });
    check('demo/entrar ADMINISTRADOR', demoAdmin.status === 200 && demoAdmin.j.usuario.perfil === 'ADMINISTRADOR');
    check('demo admin não gera código de recuperação -> 403',
      (await req('/api/me/codigo-recuperacao', demoAdmin.j.token, { senhaAtual: 'qualquer' })).status === 403);
    check('recuperar-admin com login demo -> 400',
      (await req('/api/recuperar-admin', null,
        { login: demoAdmin.j.usuario.login, codigo: 'AAAA-BBBB-CCCC', novaSenha: 'novaSenha123' })).status === 400);
    check('demo/entrar perfil inválido -> 400',
      (await req('/api/demo/entrar', null, { slug: demo.j.demo.slug, perfil: 'DONO' })).status === 400);
    check('demo/entrar slug inexistente -> 404',
      (await req('/api/demo/entrar', null, { slug: 'demo-inexistente', perfil: 'GARCOM' })).status === 404);
    check('demo não é caminho p/ super-admin sem token -> 401',
      (await req('/api/super/estabelecimentos', demoAdmin.j.token, null, 'GET')).status === 401);

    // expiração: manipula demo_expira_em -> entrar 410 e tenant apagado
    sql(db => db.prepare("UPDATE estabelecimentos SET demo_expira_em=? WHERE slug=?")
      .run(new Date(Date.now() - 60000).toISOString(), demo.j.demo.slug));
    const entrarExpirada = await req('/api/demo/entrar', null, { slug: demo.j.demo.slug, perfil: 'GARCOM' });
    check('demo expirada: entrar -> 410', entrarExpirada.status === 410);
    check('demo expirada: tenant apagado (entrar de novo -> 404)',
      (await req('/api/demo/entrar', null, { slug: demo.j.demo.slug, perfil: 'GARCOM' })).status === 404);
    check('demo expirada: sessão antiga não autentica',
      (await req('/api/me', demoToken, null, 'GET')).status === 401);
    const listaSuper = await req('/api/super/estabelecimentos', null, null, 'GET',
      { 'x-super-admin-token': SUPER });
    check('demo expirada some da lista do super-admin',
      !listaSuper.j.some(e => e.slug === demo.j.demo.slug));

    // login de usuário demo expirado: 410 e tenant apagado
    const demo2 = await req('/api/demo', null, {});
    const loginDemo2 = demo2.j.usuario.login;
    sql(db => db.prepare("UPDATE estabelecimentos SET demo_expira_em=? WHERE slug=?")
      .run(new Date(Date.now() - 60000).toISOString(), demo2.j.demo.slug));
    const loginExpirado = await login(req, loginDemo2, 'qualquer-senha');
    check('login de demo expirada -> 410', loginExpirado.status === 410);
    check('login de demo expirada apaga o tenant',
      (await req('/api/demo/entrar', null, { slug: demo2.j.demo.slug, perfil: 'GARCOM' })).status === 404);

    // auth com sessão de demo expirada: 401 e tenant apagado
    const demo3 = await req('/api/demo', null, {});
    sql(db => db.prepare("UPDATE estabelecimentos SET demo_expira_em=? WHERE slug=?")
      .run(new Date(Date.now() - 60000).toISOString(), demo3.j.demo.slug));
    const meExpirado = await req('/api/me', demo3.j.token, null, 'GET');
    check('auth de demo expirada -> 401 DEMO_EXPIRADA e apaga tenant',
      meExpirado.status === 401 && meExpirado.j.codigo === 'DEMO_EXPIRADA'
      && (await req('/api/demo/entrar', null, { slug: demo3.j.demo.slug, perfil: 'GARCOM' })).status === 404);

    // ================= servidor: demo antes do setup + rate limit IP =================
    const srvIp = await subirServidor(path.join(tmp, 'ip.db'), { NOX_DEMO_MAX_POR_IP: '1' });
    servidores.push(srvIp);
    const reqIp = reqDe(srvIp.base);
    const demoIp = await reqIp('/api/demo', null, {});
    check('demo em servidor novo cria e loga', demoIp.status === 201);
    const setupNeeded = await reqIp('/api/setup-needed', null, null, 'GET');
    check('demo não bloqueia a primeira abertura (setup-needed continua true)',
      setupNeeded.j.setupNeeded === true);
    const setupIp = await reqIp('/api/setup', null, {
      nomeBar: 'Bar Real', login: 'dono', senha: 'dono12345', aceiteTermos: true,
    });
    check('setup do dono funciona mesmo com demo existente', setupIp.status === 201);
    const demoIp2 = await reqIp('/api/demo', null, {});
    check('rate limit de demo por IP -> 429', demoIp2.status === 429, JSON.stringify(demoIp2.j));

    // ================= servidor: teto de demos ativas =================
    const srvTeto = await subirServidor(path.join(tmp, 'teto.db'),
      { NOX_DEMO_MAX_ATIVAS: '1', NOX_DEMO_MAX_POR_IP: '10' });
    servidores.push(srvTeto);
    const reqTeto = reqDe(srvTeto.base);
    check('primeira demo dentro do teto', (await reqTeto('/api/demo', null, {})).status === 201);
    const demoTeto2 = await reqTeto('/api/demo', null, {});
    check('teto de demos ativas -> 429', demoTeto2.status === 429, JSON.stringify(demoTeto2.j));
  } finally {
    for (const s of servidores) { try { s.proc.kill('SIGTERM'); } catch { /* já morreu */ } }
    await dormir(300);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${total - falhas}/${total} checks passaram${falhas ? ` — ${falhas} FALHA(S)` : ''}`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error('ERRO FATAL no test-final:', e); process.exit(1); });
