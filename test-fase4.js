// Teste da FASE 4 (v2.0.0 — vendável/multi-estabelecimento).
// Servidores próprios com bancos TEMPORÁRIOS; o banco real é só lido
// (hash/contagens) e copiado, nunca aberto pelo servidor.
// Cobre: super-admin (sem token 404, errado 401, certo provisiona),
// onboarding completo, ISOLAMENTO TOTAL entre bares A/B (listas,
// leitura/alteração por ID = 404, config, dashboard, CSV, auditoria,
// backup, cardápio, recuperação, fila offline), trial vencido e
// desativação bloqueando e reativando, backup v3/v2 restaurando só no
// próprio bar, LGPD (termos/privacidade/exportação/exclusão),
// demonstração marcada/apagável, NFC-e com provedor FAKE local
// (sucesso e erro, sem rede externa) e migração de banco pré-multi
// (sintético com dados + cópia do banco real).
// Uso: node test-fase4.js   (não precisa de servidor ligado)
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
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
const sha256 = (arquivo) => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex');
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
  const env = { ...process.env, PORT: String(porta), DB_PATH: dbPath, NOX_NFCE_URL_LOCAL: '1', ...envExtra };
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
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers,
      },
      body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
    });
    const texto = await r.text();
    let j = {}; try { j = JSON.parse(texto); } catch { /* html/csv */ }
    return { status: r.status, j, texto };
  };
}
const login = async (req, loginU, senha) => {
  const r = await req('/api/login', null, { login: loginU, senha });
  return r;
};
// Abre comanda, lança 1 item e fecha no PIX sem taxa (total = preço).
async function comandaFechada(req, token, produto, clienteNome) {
  const c = await req('/api/comandas', token, { tipo: 'MESA', cliente: clienteNome });
  await req(`/api/comandas/${c.j.numero}/itens`, token, { produtoId: produto.id, qtd: 1 });
  const f = await req(`/api/comandas/${c.j.numero}/fechar`, token, {
    taxaServicoPercentual: 0,
    parcelas: [{ forma: 'PIX', valorCentavos: produto.precoCentavos }],
  });
  return { numero: c.j.numero, fechamento: f };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-fase4-'));
  const servidores = [];
  let fake = null;
  try {
    // ===== 1) Super-admin sem token no ambiente: rotas não existem =====
    const semSuper = await subirServidor(path.join(tmp, 'sem-super.db'));
    servidores.push(semSuper);
    const reqSem = reqDe(semSuper.base);
    const listaSem = await reqSem('/api/super/estabelecimentos', null, null, 'GET',
      { 'x-super-admin-token': SUPER });
    const provSem = await reqSem('/api/super/estabelecimentos', null,
      { nome: 'X', adminLogin: 'xadmin', adminSenha: 'xadmin123', aceiteTermos: true });
    check('super-admin sem SUPER_ADMIN_TOKEN: listar e provisionar = 404',
      listaSem.status === 404 && provSem.status === 404, `${listaSem.status}/${provSem.status}`);
    semSuper.proc.kill();

    // ===== 2) Servidor principal com super-admin =====
    const srv = await subirServidor(path.join(tmp, 'principal.db'), { SUPER_ADMIN_TOKEN: SUPER });
    servidores.push(srv);
    const req = reqDe(srv.base);
    const superH = { 'x-super-admin-token': SUPER };

    const health = await req('/api/health', null, null, 'GET');
    check('health v3.4.0', health.j.versao === '3.4.0', JSON.stringify(health.j));

    // Onboarding: sem aceite não cria; com tudo, cria bar+admin+equipe+demo.
    const semAceite = await req('/api/setup', null,
      { nomeBar: 'Bar A', nome: 'Admin A', login: 'admina', senha: 'admina123' });
    check('setup sem aceite dos termos -> 400', semAceite.status === 400, semAceite.j.erro);
    const setupA = await req('/api/setup', null, {
      nomeBar: 'Bar A', nome: 'Admin A', login: 'admina', senha: 'admina123',
      usuariosPadrao: [
        { perfil: 'PORTARIA', nome: 'Portaria A', login: 'portariaa', senha: 'portaria123' },
        { perfil: 'CAIXA', nome: 'Caixa A', login: 'caixaa', senha: 'caixa123' },
        { perfil: 'GARCOM', nome: 'Garçom A', login: 'garcoma', senha: 'garcom123' },
      ],
      cardapioInicial: 'padrao', dadosDemonstracao: true, aceiteTermos: true,
    });
    check('onboarding cria estabelecimento + admin + equipe + código de recuperação',
      setupA.status === 201 && setupA.j.estabelecimento.slug === 'bar-a'
      && setupA.j.usuariosCriados.length === 3 && !!setupA.j.codigoRecuperacao
      && setupA.j.estabelecimento.termosVersao === '1.0' && !!setupA.j.estabelecimento.termosAceitoEm,
      JSON.stringify(setupA.j.estabelecimento));
    const codigoA = setupA.j.codigoRecuperacao;
    const loginA = await login(req, 'admina', 'admina123');
    const adminA = loginA.j.token;
    check('login admin A resolve o estabelecimento A (sem trial)',
      loginA.status === 200 && loginA.j.estabelecimento.slug === 'bar-a'
      && loginA.j.estabelecimento.trialAte === null);
    const loginGarcomA = await login(req, 'garcoma', 'garcom123');
    const garcomA = loginGarcomA.j.token;
    check('usuário padrão troca a senha no 1º acesso', loginGarcomA.j.trocarSenha === true);
    const produtosA0 = await req('/api/produtos', adminA, null, 'GET');
    check('cardápio padrão do onboarding: 52 produtos', produtosA0.j.length === 52);
    const comandasA0 = await req('/api/comandas?status=ABERTA', adminA, null, 'GET');
    check('demonstração marcada [DEMONSTRAÇÃO] na comanda aberta',
      comandasA0.j.some(c => c.demonstracao === 1 && String(c.cliente).includes('[DEMONSTRAÇÃO]')));

    // Super-admin: token errado, provisionar B, login repetido, sem aceite.
    const tokenErrado = await req('/api/super/estabelecimentos', null, null, 'GET',
      { 'x-super-admin-token': 'errado-errado-errado' });
    check('super-admin com token errado -> 401', tokenErrado.status === 401);
    const provB = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar B', adminNome: 'Admin B', adminLogin: 'adminb', adminSenha: 'adminb123',
      trialDias: 14, aceiteTermos: true,
    }, 'POST', superH);
    check('super-admin provisiona Bar B com trial e código de recuperação',
      provB.status === 201 && provB.j.estabelecimento.slug === 'bar-b'
      && !!provB.j.estabelecimento.trialAte && !!provB.j.codigoRecuperacao,
      JSON.stringify(provB.j.estabelecimento));
    const codigoB = provB.j.codigoRecuperacao;
    const idB = provB.j.estabelecimento.id;
    const provRepetido = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar Clone', adminLogin: 'admina', adminSenha: 'clone12345', aceiteTermos: true,
    }, 'POST', superH);
    check('provisionar com login já existente (global) -> 409', provRepetido.status === 409);
    const provSemAceite = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar Sem Aceite', adminLogin: 'adminsa', adminSenha: 'adminsa123',
    }, 'POST', superH);
    check('provisionar sem aceite -> 400', provSemAceite.status === 400);
    const loginB = await login(req, 'adminb', 'adminb123');
    const adminB = loginB.j.token;
    check('login admin B resolve o estabelecimento B',
      loginB.status === 200 && loginB.j.estabelecimento.slug === 'bar-b');

    // Dados exclusivos e reconhecíveis em cada bar.
    const prodA = (await req('/api/produtos', adminA,
      { nome: 'EXCLUSIVO-A', categoria: 'DOSE', precoCentavos: 1111, estoque: 10, estoqueMinimo: 1 })).j;
    const prodB = (await req('/api/produtos', adminB,
      { nome: 'EXCLUSIVO-B', categoria: 'DOSE', precoCentavos: 2222, estoque: 10, estoqueMinimo: 1 })).j;
    const _clienteA = (await req('/api/clientes', adminA,
      { nome: 'Cliente EXCLUSIVO-A', limiteFiadoCentavos: 50000 })).j;
    const clienteB = (await req('/api/clientes', adminB,
      { nome: 'Cliente EXCLUSIVO-B', limiteFiadoCentavos: 50000 })).j;
    const comandaA = (await req('/api/comandas', adminA, { tipo: 'MESA', cliente: 'Mesa A' })).j;
    const itemA = await req(`/api/comandas/${comandaA.numero}/itens`, garcomA,
      { produtoId: prodA.id, qtd: 1, chaveIdempotencia: 'chave-fase4-a-0001' });
    const comandaB = (await req('/api/comandas', adminB, { tipo: 'MESA', cliente: 'Mesa B' })).j;
    const itemB = await req(`/api/comandas/${comandaB.numero}/itens`, adminB,
      { produtoId: prodB.id, qtd: 1 });
    const fechadaA = await comandaFechada(req, adminA, prodA, 'Fechada A');
    const fechadaB = await comandaFechada(req, adminB, prodB, 'Fechada B');
    check('dados criados nos dois bares (comandas/itens/fechamentos)',
      itemA.status === 201 && itemB.status === 201
      && fechadaA.fechamento.status === 200 && fechadaB.fechamento.status === 200);
    const usuariosB = await req('/api/usuarios', adminB, null, 'GET');
    const idAdminB = usuariosB.j.find(u => u.login === 'adminb').id;
    const itemBId = itemB.j.comanda.itens[0].id;

    // ===== 3) ISOLAMENTO: A tentando ler/alterar tudo de B =====
    const tentativas404 = [];
    const tenta = async (nome, promessa) => {
      const r = await promessa;
      tentativas404.push([nome, r.status]);
      return r;
    };
    await tenta('PUT produto B', req(`/api/produtos/${prodB.id}`, adminA,
      { nome: 'HACKEADO', precoCentavos: 1 }, 'PUT'));
    await tenta('entrada estoque B', req(`/api/produtos/${prodB.id}/entrada`, adminA, { qtd: 99 }));
    await tenta('contagem B', req(`/api/produtos/${prodB.id}/contagem`, adminA, { quantidade: 0 }));
    await tenta('inventário B', req('/api/produtos/inventario', adminA,
      { contagens: [{ produtoId: prodB.id, quantidade: 0 }] }));
    await tenta('GET comanda B', req(`/api/comandas/${comandaB.numero}`, adminA, null, 'GET'));
    await tenta('lançar na comanda B', req(`/api/comandas/${comandaB.numero}/itens`, garcomA,
      { produtoId: prodA.id, qtd: 1 }));
    await tenta('lançar produto B na comanda A', req(`/api/comandas/${comandaA.numero}/itens`, garcomA,
      { produtoId: prodB.id, qtd: 1 }));
    await tenta('cancelar item B', req(`/api/itens/${itemBId}/cancelar`, adminA, { motivo: 'x' }));
    await tenta('transferir da comanda B', req(`/api/comandas/${comandaB.numero}/transferir`, adminA,
      { destinoNumero: comandaA.numero, itemId: itemBId, qtd: 1 }));
    await tenta('transferir p/ comanda B', req(`/api/comandas/${comandaA.numero}/transferir`, adminA,
      { destinoNumero: comandaB.numero, itemId: itemA.j.itemId, qtd: 1 }));
    await tenta('juntar com B', req(`/api/comandas/${comandaA.numero}/juntar`, adminA,
      { destinoNumero: comandaB.numero }));
    await tenta('divisão B', req(`/api/comandas/${comandaB.numero}/divisao`, adminA, { pessoas: 2 }));
    await tenta('fechar B', req(`/api/comandas/${comandaB.numero}/fechar`, adminA,
      { taxaServicoPercentual: 0, parcelas: [{ forma: 'PIX', valorCentavos: 2222 }] }));
    await tenta('recibo B', req(`/api/comandas/${comandaB.numero}/recibo`, adminA, null, 'GET'));
    await tenta('ticket B', req(`/api/comandas/${comandaB.numero}/ticket-pedido`, adminA, null, 'GET'));
    await tenta('nfce B', req(`/api/comandas/${fechadaB.numero}/nfce/emitir`, adminA, {}));
    await tenta('PUT cliente B', req(`/api/clientes/${clienteB.id}`, adminA, { nome: 'HACKEADO' }, 'PUT'));
    await tenta('extrato cliente B', req(`/api/clientes/${clienteB.id}/extrato`, adminA, null, 'GET'));
    await tenta('baixa cliente B', req(`/api/clientes/${clienteB.id}/baixas`, adminA,
      { forma: 'PIX', valorCentavos: 100 }));
    await tenta('abrir comanda com cliente B', req('/api/comandas', adminA,
      { tipo: 'MESA', cliente: 'X', clienteId: clienteB.id }));
    await tenta('ativar usuário B', req(`/api/usuarios/${idAdminB}/ativo`, adminA, { ativo: false }, 'PUT'));
    await tenta('desbloquear usuário B', req(`/api/usuarios/${idAdminB}/desbloquear`, adminA, {}));
    await tenta('redefinir senha B', req(`/api/usuarios/${idAdminB}/redefinir-senha`, adminA,
      { novaSenha: 'hackeado123' }));
    const nao404 = tentativas404.filter(([, st]) => st !== 404 && st !== 400);
    check(`isolamento: ${tentativas404.length} tentativas de A em IDs de B = 404/400 (sem vazar)`,
      nao404.length === 0, JSON.stringify(tentativas404));
    // Nada mudou em B.
    const prodBDepois = (await req('/api/produtos', adminB, null, 'GET')).j.find(p => p.id === prodB.id);
    const comandaBDepois = await req(`/api/comandas/${comandaB.numero}`, adminB, null, 'GET');
    check('isolamento: nada mudou em B (produto/estoque/comanda intactos)',
      prodBDepois.nome === 'EXCLUSIVO-B' && prodBDepois.estoque === 8
      && comandaBDepois.j.status === 'ABERTA' && comandaBDepois.j.itens.length === 1,
      `estoque=${prodBDepois.estoque}`);
    // Listas/relatórios de A não contêm nada de B (e vice-versa).
    const rotasA = [
      '/api/produtos', '/api/comandas?status=ABERTA', '/api/comandas?status=FECHADA',
      '/api/clientes', '/api/usuarios', '/api/configuracoes', '/api/dashboard',
      '/api/relatorios', '/api/historico', '/api/auditoria', '/api/fiado',
      '/api/relatorios/margem', '/api/export/comandas.csv', '/api/export/funcionarios.csv',
      '/api/export/produtos.csv', '/api/export/fiado.csv', '/api/backup', '/api/estabelecimento/exportacao',
    ];
    let vazouA = [];
    for (const rota of rotasA) {
      const r = await req(rota, adminA, null, 'GET');
      if (r.texto.includes('EXCLUSIVO-B') || r.texto.includes('adminb') || r.texto.includes('Bar B'))
        vazouA.push(rota);
    }
    check('isolamento: nenhuma lista/relatório/CSV/backup de A contém dados de B',
      vazouA.length === 0, vazouA.join(','));
    const dashboardB = await req('/api/dashboard', adminB, null, 'GET');
    check('isolamento: dashboard de B não contém dados de A',
      !dashboardB.texto.includes('EXCLUSIVO-A') && !dashboardB.texto.includes('admina'));
    // Config de A não altera B.
    await req('/api/configuracoes', adminA, { nomeBar: 'Bar A Renomeado' }, 'PUT');
    const configB = await req('/api/configuracoes', adminB, null, 'GET');
    check('isolamento: config de A não altera a de B',
      configB.j.nomeBar === 'Bar B' && configB.j.estabelecimento.slug === 'bar-b');
    await req('/api/configuracoes', adminA, { nomeBar: 'Bar A' }, 'PUT');

    // Cardápio público por slug + rota antiga.
    const cardA = await req('/api/cardapio/bar-a', null, null, 'GET');
    const cardB = await req('/cardapio/bar-b', null, null, 'GET');
    const cardAntigo = await req('/api/cardapio', null, null, 'GET');
    const cardInexistente = await req('/cardapio/nao-existe', null, null, 'GET');
    check('cardápio por slug mostra só o próprio bar; rota antiga = estabelecimento 1',
      cardA.j.nomeBar === 'Bar A' && cardA.texto.includes('EXCLUSIVO-A') && !cardA.texto.includes('EXCLUSIVO-B')
      && cardB.texto.includes('EXCLUSIVO-B') && !cardB.texto.includes('EXCLUSIVO-A')
      && cardAntigo.j.slug === 'bar-a' && cardInexistente.status === 404);
    const qr = await req('/api/estabelecimento/cardapio-qr', adminA, null, 'GET');
    check('QR do cardápio gerado no servidor com o link do bar',
      qr.j.url.endsWith('/cardapio/bar-a') && String(qr.j.qrSvg).includes('<svg'));

    // Fila offline/idempotência cruzada (v3.1.1): reenvio da chave de
    // A mirando B é 409 claro (não "sucesso" sem lançar) e não toca em B.
    const reenvioCruzado = await req(`/api/comandas/${comandaB.numero}/itens`, garcomA,
      { produtoId: prodB.id, qtd: 1, chaveIdempotencia: 'chave-fase4-a-0001' });
    const comandaBAposReenvio = await req(`/api/comandas/${comandaB.numero}`, adminB, null, 'GET');
    check('offline: chave de A reenviada p/ comanda de B = 409, B intacta',
      reenvioCruzado.status === 409
      && comandaBAposReenvio.j.itens.length === 1);

    // Recuperação: código de B não redefine A; sem login com vários bares pede login.
    const recSemLogin = await req('/api/recuperar-admin', null,
      { codigo: codigoA, novaSenha: 'novaSenhaA123' });
    check('recuperação sem login com vários bares -> 400 pedindo o login',
      recSemLogin.status === 400 && /login/i.test(recSemLogin.j.erro));
    const recCodigoBEmA = await req('/api/recuperar-admin', null,
      { login: 'admina', codigo: codigoB, novaSenha: 'hackeado123' });
    const loginAApos = await login(req, 'admina', 'admina123');
    check('recuperação: código do bar B não redefine o admin do bar A',
      recCodigoBEmA.status === 401 && loginAApos.status === 200);
    const recA = await req('/api/recuperar-admin', null,
      { login: 'admina', codigo: codigoA, novaSenha: 'novaSenhaA123' });
    const loginANovo = await login(req, 'admina', 'novaSenhaA123');
    check('recuperação: código do próprio bar funciona e rotaciona',
      recA.status === 200 && !!recA.j.novoCodigoRecuperacao && loginANovo.status === 200);
    const adminA2 = loginANovo.j.token;

    // ===== 4) Backup/restore por estabelecimento =====
    const backupA = await req('/api/backup', adminA2, null, 'GET');
    check('backup v3 só do próprio bar',
      backupA.j.versao === 3 && backupA.j.estabelecimento.slug === 'bar-a'
      && backupA.j.produtos.every(p => p.estabelecimento_id === backupA.j.estabelecimento.id)
      && !backupA.texto.includes('EXCLUSIVO-B'));
    const provC = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar C', adminLogin: 'adminc', adminSenha: 'adminc123', trialDias: 0,
      cardapioInicial: 'vazio', aceiteTermos: true,
    }, 'POST', superH);
    const adminC = (await login(req, 'adminc', 'adminc123')).j.token;
    const produtosC0 = await req('/api/produtos', adminC, null, 'GET');
    check('onboarding/provisionamento com cardápio vazio: 0 produtos',
      provC.status === 201 && produtosC0.j.length === 0);
    const restoreC = await req('/api/restore', adminC, backupA.j);
    const produtosC1 = await req('/api/produtos', adminC, null, 'GET');
    const loginCPosRestore = await login(req, 'adminc', 'adminc123');
    const produtosAPosRestoreC = await req('/api/produtos', adminA2, null, 'GET');
    check('restore do backup de A dentro de C: copia p/ C, mantém admin de C, A intacto',
      restoreC.status === 200 && produtosC1.j.length === backupA.j.produtos.length
      && produtosC1.j.some(p => p.nome === 'EXCLUSIVO-A')
      && loginCPosRestore.status === 200
      && produtosAPosRestoreC.j.length === backupA.j.produtos.length
      && restoreC.j.usuariosIgnorados.includes('admina'),
      JSON.stringify(restoreC.j));
    const backupV2 = JSON.parse(JSON.stringify(backupA.j));
    backupV2.versao = 2; delete backupV2.estabelecimento;
    const restoreV2C = await req('/api/restore', adminC, backupV2);
    check('backup antigo v2 restaura dentro do estabelecimento atual',
      restoreV2C.status === 200);
    const comandasBPosRestore = await req('/api/comandas?status=ABERTA', adminB, null, 'GET');
    check('restore em C não apagou nada de B',
      comandasBPosRestore.j.some(c => c.numero === comandaB.numero));

    // ===== 5) Trial vencido / desativado / reativação =====
    const provD = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar D', adminLogin: 'admind', adminSenha: 'admind123', trialDias: 14, aceiteTermos: true,
    }, 'POST', superH);
    const idD = provD.j.estabelecimento.id;
    const adminD = (await login(req, 'admind', 'admind123')).j.token;
    await req('/api/produtos', adminD, { nome: 'Produto D', categoria: 'DOSE', precoCentavos: 1000, estoque: 5 });
    await req(`/api/super/estabelecimentos/${idD}/trial`, null,
      { trialAte: new Date(Date.now() - 86400000).toISOString() }, 'POST', superH);
    const loginDVencido = await login(req, 'admind', 'admind123');
    const sessaoDVencida = await req('/api/produtos', adminD, null, 'GET');
    const cardDVencido = await req('/cardapio/bar-d', null, null, 'GET');
    check('trial vencido: login e sessão bloqueados com mensagem clara, cardápio fora do ar',
      loginDVencido.status === 403 && /período de teste encerrado/i.test(loginDVencido.j.erro)
      && sessaoDVencida.status === 403 && cardDVencido.status === 404,
      loginDVencido.j.erro);
    await req(`/api/super/estabelecimentos/${idD}/trial`, null, { dias: 7 }, 'POST', superH);
    const loginDReativado = await login(req, 'admind', 'admind123');
    const produtosD = await req('/api/produtos', loginDReativado.j.token, null, 'GET');
    check('super-admin estende trial: login volta e os dados estão lá',
      loginDReativado.status === 200 && produtosD.j.some(p => p.nome === 'Produto D'));
    await req(`/api/super/estabelecimentos/${idB}/desativar`, null, {}, 'POST', superH);
    const loginBDesativado = await login(req, 'adminb', 'adminb123');
    await req(`/api/super/estabelecimentos/${idB}/ativar`, null, {}, 'POST', superH);
    const loginBReativado = await login(req, 'adminb', 'adminb123');
    check('desativar bloqueia o login; ativar restaura tudo',
      loginBDesativado.status === 403 && /desativado/i.test(loginBDesativado.j.erro)
      && loginBReativado.status === 200);
    const listaSuper = await req('/api/super/estabelecimentos', null, null, 'GET', superH);
    const itemListaA = listaSuper.j.find(e => e.slug === 'bar-a');
    check('super-admin lista estabelecimentos com estado e contagens',
      listaSuper.j.length >= 4 && itemListaA.estado === 'ativo' && itemListaA.contagens.produtos >= 53,
      JSON.stringify(itemListaA.contagens));

    // ===== 6) LGPD: páginas, exportação, exclusão =====
    const termos = await req('/termos', null, null, 'GET');
    const privacidade = await req('/privacidade', null, null, 'GET');
    check('páginas /termos e /privacidade com campos do operador a preencher',
      termos.status === 200 && privacidade.status === 200
      && termos.texto.includes('[PREENCHER') && privacidade.texto.includes('LGPD'));
    const exportacao = await req('/api/estabelecimento/exportacao', adminA2, null, 'GET');
    const exportacaoGarcom = await req('/api/estabelecimento/exportacao', garcomA, null, 'GET');
    check('exportação completa (LGPD) só admin e só do próprio bar',
      exportacao.status === 200 && exportacao.j.exportacao.estabelecimento.slug === 'bar-a'
      && !exportacao.texto.includes('EXCLUSIVO-B') && exportacaoGarcom.status === 403);
    const provE = await req('/api/super/estabelecimentos', null, {
      nome: 'Bar E', adminLogin: 'admine', adminSenha: 'admine123', aceiteTermos: true,
    }, 'POST', superH);
    const idE = provE.j.estabelecimento.id;
    const excluirSemConfirmar = await req(`/api/super/estabelecimentos/${idE}`, null, {}, 'DELETE', superH);
    const excluir = await req(`/api/super/estabelecimentos/${idE}`, null, { confirmar: true }, 'DELETE', superH);
    const loginEPosExclusao = await login(req, 'admine', 'admine123');
    const listaPosExclusao = await req('/api/super/estabelecimentos', null, null, 'GET', superH);
    const loginAPosExclusao = await login(req, 'admina', 'novaSenhaA123');
    check('exclusão do estabelecimento exige confirmação e apaga só ele',
      excluirSemConfirmar.status === 400 && excluir.status === 200
      && loginEPosExclusao.status === 401
      && !listaPosExclusao.j.some(e => e.id === idE) && loginAPosExclusao.status === 200);

    // Demonstração: criar/apagar devolve estoque e caixa (bar D).
    const adminD2 = loginDReativado.j.token;
    const caixaAntes = (await req('/api/caixa', adminD2, null, 'GET')).j.totalCaixaCentavos;
    const demoD = await req('/api/demonstracao', adminD2, {});
    const comandasDemo = await req('/api/comandas?status=ABERTA', adminD2, null, 'GET');
    const apagarDemo = await req('/api/demonstracao', adminD2, null, 'DELETE');
    const caixaDepois = (await req('/api/caixa', adminD2, null, 'GET')).j.totalCaixaCentavos;
    const comandasPosDemo = await req('/api/comandas?status=ABERTA', adminD2, null, 'GET');
    check('demonstração marcada, apagável, caixa volta ao valor anterior',
      demoD.status === 201 && comandasDemo.j.some(c => c.demonstracao === 1)
      && apagarDemo.j.apagados.comandas === 2 && caixaDepois === caixaAntes
      && !comandasPosDemo.j.some(c => c.demonstracao === 1));

    // ===== 7) NFC-e com provedor FAKE local =====
    let modoFake = 'erro';
    let ultimoPayload = null;
    let ultimoAuth = null;
    fake = http.createServer((rq, rs) => {
      let corpo = '';
      rq.on('data', d => { corpo += d; });
      rq.on('end', () => {
        ultimoAuth = rq.headers.authorization;
        try { ultimoPayload = JSON.parse(corpo); } catch { ultimoPayload = null; }
        rs.setHeader('Content-Type', 'application/json');
        if (modoFake === 'sucesso') {
          rs.end(JSON.stringify({
            chave: '35261212345678000195550010000001231000001234',
            protocolo: '135260000000001', url: 'https://exemplo.invalid/nfce/123',
          }));
        } else {
          rs.statusCode = 422;
          rs.end(JSON.stringify({ erro: 'Rejeição fake: CSC inválido.' }));
        }
      });
    });
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    const urlFake = `http://127.0.0.1:${fake.address().port}`;
    const nfceAntes = await req('/api/configuracoes/nfce', adminA2, null, 'GET');
    const nfceGarcom = await req('/api/configuracoes/nfce', garcomA, { ativo: true }, 'PUT');
    check('NFC-e nasce desativada/sem credenciais; garçom não configura (403)',
      nfceAntes.j.configurada === false && nfceAntes.j.tokenConfigurado === false
      && nfceGarcom.status === 403);
    const nfcePut = await req('/api/configuracoes/nfce', adminA2, {
      ativo: true, provedor: 'outro', urlBase: urlFake, token: 'token-nfce-secreto-9876',
      csc: 'csc-secreto-4321', idCsc: '000001', serie: 1, ambiente: 'homologacao',
      emitirAutomaticoAoFechar: true,
    }, 'PUT');
    check('NFC-e configurada: token/CSC mascarados na leitura, nunca inteiros',
      nfcePut.j.configurada === true && nfcePut.j.tokenMascarado === '••••9876'
      && !nfcePut.texto.includes('token-nfce-secreto') && !nfcePut.texto.includes('csc-secreto'));
    const nfceB = await req('/api/configuracoes/nfce', adminB, null, 'GET');
    check('isolamento: configuração NFC-e de A não vaza p/ B',
      nfceB.j.configurada === false && nfceB.j.tokenConfigurado === false);
    // Provedor em erro: fechamento acontece, nota fica em erro.
    const fechadaNfceErro = await comandaFechada(req, adminA2, prodA, 'NFC-e erro');
    check('NFC-e com provedor em erro: comanda fecha, nfce_status=erro com motivo',
      fechadaNfceErro.fechamento.status === 200
      && fechadaNfceErro.fechamento.j.nfce.status === 'erro'
      && /CSC inválido/.test(fechadaNfceErro.fechamento.j.nfce.erro)
      && fechadaNfceErro.fechamento.j.comanda.status === 'FECHADA');
    check('payload NFC-e: itens/valores em centavos e Bearer token do provedor',
      ultimoAuth === 'Bearer token-nfce-secreto-9876'
      && ultimoPayload.comanda.totalCentavos === prodA.precoCentavos
      && ultimoPayload.itens[0].nome === 'EXCLUSIVO-A'
      && ultimoPayload.ambiente === 'homologacao');
    // Retry com provedor ok: emite e grava chave/protocolo/URL.
    modoFake = 'sucesso';
    const retry = await req(`/api/comandas/${fechadaNfceErro.numero}/nfce/emitir`, adminA2, {});
    const reciboNfce = await req(`/api/comandas/${fechadaNfceErro.numero}/recibo`, adminA2, null, 'GET');
    check('retry NFC-e emite e grava chave/protocolo/URL (recibo mostra)',
      retry.j.ok === true && retry.j.nfce.status === 'emitida'
      && retry.j.comanda.nfce_chave.startsWith('3526')
      && reciboNfce.j.nfce.status === 'emitida' && !!reciboNfce.j.nfce.url);
    const retryDeNovo = await req(`/api/comandas/${fechadaNfceErro.numero}/nfce/emitir`, adminA2, {});
    check('NFC-e já emitida não emite de novo', retryDeNovo.j.nfce.status === 'emitida');
    // Desliga a emissão automática p/ não afetar checks seguintes.
    await req('/api/configuracoes/nfce', adminA2, { ativo: false, emitirAutomaticoAoFechar: false }, 'PUT');
    const nfceDesligada = await req(`/api/comandas/${fechadaA.numero}/nfce/emitir`, adminA2, {});
    check('NFC-e desativada: retry responde 400 claro', nfceDesligada.status === 400);

    // UI servida traz onboarding e configuração de NFC-e.
    const home = await req('/', null, null, 'GET');
    const appJsSrv = await req('/app.js', null, null, 'GET');
    check('UI: onboarding (nome do bar, aceite, demonstração) e NFC-e nas configurações',
      home.texto.includes('setup-bar') && home.texto.includes('setup-aceite')
      && home.texto.includes('dados de demonstração') && appJsSrv.texto.includes('nfce-ativo')
      && home.texto.includes('NOX AUREA v3.4.0'));
    srv.proc.kill();

    // ===== 8) Migração de banco pré-multi sintético com dados =====
    const dbLegado = path.join(tmp, 'legado.db');
    {
      const db = new Database(dbLegado);
      db.exec(`
        CREATE TABLE produtos (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, categoria TEXT,
          precoCentavos INTEGER NOT NULL DEFAULT 0, precoCustoCentavos INTEGER,
          estoque INTEGER, estoqueMinimo INTEGER, ativo INTEGER, opcoes TEXT);
        CREATE TABLE comandas (numero INTEGER PRIMARY KEY, tipo TEXT, cliente TEXT, responsavel TEXT,
          obs TEXT, abertura TEXT, fechamento TEXT, status TEXT, descontoCentavos INTEGER NOT NULL DEFAULT 0,
          formaPagamento TEXT, totalFinalCentavos INTEGER NOT NULL DEFAULT 0,
          taxaServicoCentavos INTEGER NOT NULL DEFAULT 0, taxaServicoPercentual REAL, clienteId INTEGER);
        CREATE TABLE itens (id INTEGER PRIMARY KEY, comanda_numero INTEGER, produto_id INTEGER,
          qtd INTEGER, precoUnitCentavos INTEGER NOT NULL DEFAULT 0, obs TEXT, status TEXT,
          lancadoPor TEXT, hora TEXT, pago INTEGER NOT NULL DEFAULT 0, pagamentoId INTEGER);
        CREATE TABLE historico (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, texto TEXT);
        CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT);
        CREATE TABLE usuarios (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT UNIQUE NOT NULL,
          senhaHash TEXT NOT NULL, salt TEXT NOT NULL, perfil TEXT NOT NULL, ativo INTEGER, taxaComissao REAL,
          tentativas INTEGER NOT NULL DEFAULT 0, bloqueado INTEGER NOT NULL DEFAULT 0,
          trocarSenha INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT);
        CREATE TABLE sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, criado_em TEXT NOT NULL);
        CREATE TABLE clientes (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT,
          limiteFiadoCentavos INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT);
        CREATE TABLE pagamentos (id INTEGER PRIMARY KEY AUTOINCREMENT, comanda_numero INTEGER, cliente_id INTEGER,
          forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL, recebidoCentavos INTEGER,
          trocoCentavos INTEGER NOT NULL DEFAULT 0, tipo TEXT NOT NULL DEFAULT 'FECHAMENTO',
          subtotalCentavos INTEGER, taxaServicoCentavos INTEGER, descontoCentavos INTEGER,
          registradoPor TEXT, data TEXT);
        CREATE TABLE fiado_baixas (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente_id INTEGER NOT NULL,
          comanda_numero INTEGER, forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL,
          registradoPor TEXT, data TEXT, obs TEXT);
        CREATE TABLE backups (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, quem TEXT,
          tamanhoBytes INTEGER, versao INTEGER);
        CREATE TABLE lancamentos_idempotentes (usuario_login TEXT NOT NULL, chave TEXT NOT NULL,
          item_id INTEGER, comanda_numero INTEGER, produto_id INTEGER, criado_em TEXT,
          PRIMARY KEY (usuario_login, chave));
      `);
      const salt = crypto.randomBytes(16).toString('base64');
      const hash = crypto.pbkdf2Sync('legado123', Buffer.from(salt, 'base64'), 120000, 32, 'sha256').toString('base64');
      db.prepare("INSERT INTO usuarios (nome, login, senhaHash, salt, perfil, ativo, taxaComissao) VALUES ('Admin Legado','legado',?,?,'ADMINISTRADOR',1,6)").run(hash, salt);
      db.prepare("INSERT INTO produtos (nome, categoria, precoCentavos, estoque, estoqueMinimo, ativo) VALUES ('Produto Legado','DOSE',3000,20,2,1)").run();
      db.prepare("INSERT INTO clientes (nome, limiteFiadoCentavos, ativo) VALUES ('Cliente Legado', 10000, 1)").run();
      db.prepare(`INSERT INTO comandas (numero, tipo, cliente, responsavel, abertura, fechamento, status,
        formaPagamento, totalFinalCentavos) VALUES (7,'MESA','Mesa Legado','legado','2026-12-01 20:00:00',
        '2026-12-01 22:00:00','FECHADA','PIX',3000)`).run();
      db.prepare("INSERT INTO itens (comanda_numero, produto_id, qtd, precoUnitCentavos, status, lancadoPor, hora) VALUES (7,1,1,3000,'ATIVO','legado','2026-12-01 20:30:00')").run();
      db.prepare("INSERT INTO config (chave, valor) VALUES ('nomeBar','Bar Legado'),('catalogoVersao','2'),('totalCaixaCentavos','3000')").run();
      db.close();
    }
    const srvLegado = await subirServidor(dbLegado, { SUPER_ADMIN_TOKEN: SUPER });
    servidores.push(srvLegado);
    const reqLegado = reqDe(srvLegado.base);
    const loginLegado = await login(reqLegado, 'legado', 'legado123');
    const produtosLegado = await reqLegado('/api/produtos', loginLegado.j.token, null, 'GET');
    const comandaLegado = await reqLegado('/api/comandas/7', loginLegado.j.token, null, 'GET');
    const clientesLegado = await reqLegado('/api/clientes', loginLegado.j.token, null, 'GET');
    const caixaLegado = await reqLegado('/api/caixa', loginLegado.j.token, null, 'GET');
    check('migração pré-multi: dados preservados no estabelecimento 1, sem trial',
      loginLegado.status === 200 && loginLegado.j.estabelecimento.slug === 'bar-legado'
      && loginLegado.j.estabelecimento.trialAte === null
      && produtosLegado.j.length === 1 && produtosLegado.j[0].nome === 'Produto Legado'
      && comandaLegado.j.totalFinalCentavos === 3000 && comandaLegado.j.itens.length === 1
      && clientesLegado.j.length === 1 && caixaLegado.j.totalCaixaCentavos === 3000,
      JSON.stringify(loginLegado.j.estabelecimento));
    srvLegado.proc.kill();

    // ===== 9) Cópia do banco real: migra, setup assume o legado =====
    // Só no ambiente do dono: o banco real (data/nox-aurea.db) não é
    // versionado e não existe no CI. Sem ele, pula com registro explícito.
    const dbReal = path.join(__dirname, 'data', 'nox-aurea.db');
    if (!fs.existsSync(dbReal)) {
      console.log('SKIP  cópia do banco real (data/nox-aurea.db não existe neste ambiente)');
    } else {
      const hashAntes = sha256(dbReal);
      const copia = path.join(tmp, 'copia-real.db');
      fs.copyFileSync(dbReal, copia);
      const srvReal = await subirServidor(copia, { SUPER_ADMIN_TOKEN: SUPER });
      servidores.push(srvReal);
      const reqReal = reqDe(srvReal.base);
      const setupReal = await reqReal('/api/setup', null, {
        nomeBar: 'NOX AUREA', nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true,
      });
      const loginReal = await login(reqReal, 'admin', 'admin123');
      const produtosReal = await reqReal('/api/produtos', loginReal.j.token, null, 'GET');
      check('cópia do banco real: estabelecimento 1 legado, 52 produtos, setup assume sem duplicar',
        setupReal.status === 201 && setupReal.j.estabelecimento.id === 1
        && produtosReal.j.length === 52 && loginReal.j.estabelecimento.trialAte === null);
      srvReal.proc.kill();
      const dbCheck = new Database(dbReal, { readonly: true });
      const contagens = {
        produtos: dbCheck.prepare('SELECT count(*) c FROM produtos').get().c,
        comandas: dbCheck.prepare('SELECT count(*) c FROM comandas').get().c,
        usuarios: dbCheck.prepare('SELECT count(*) c FROM usuarios').get().c,
      };
      dbCheck.close();
      check('banco real intocado (hash e contagens 52/0/0)',
        sha256(dbReal) === hashAntes && contagens.produtos === 52
        && contagens.comandas === 0 && contagens.usuarios === 0,
        `sha256=${hashAntes} contagens=${contagens.produtos}/${contagens.comandas}/${contagens.usuarios}`);
    }
  } finally {
    for (const s of servidores) { try { s.proc.kill(); } catch { /* já morreu */ } }
    if (fake) fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(falhas === 0 ? `\nTODOS OS ${total} TESTES PASSARAM` : `\n${falhas}/${total} TESTES FALHARAM`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch(e => { console.error('ERRO NO TESTE:', e); process.exit(1); });
