// Teste da FASE 3 (v1.3.0 — resiliência/offline) do NOX AUREA standalone.
// Cobre, com servidores próprios e bancos TEMPORÁRIOS (o banco real é
// só lido p/ hash/contagens e copiado, nunca aberto pelo servidor):
//  1) lógica pura da fila (public/fila-offline.js em Node): ordem,
//     dedupe local, falha visível, próximo a enviar por login e
//     classificação de erro (rede x sessão x servidor x negócio);
//  2) cópia do banco real sobe na v1.3.0 com 52 produtos;
//  3) idempotência no servidor: mesma chave não duplica item nem
//     estoque (nem depois de fechar, nem após backup/restauração),
//     chaves diferentes lançam normal, erro de negócio não grava a
//     chave (tentar de novo reavalia), permissão vem antes do dedupe;
//  4) novo código de recuperação pelo admin logado (senha atual
//     exigida, antigo morre, garçom/caixa 403) e admin pré-Fase 1
//     (sem código no banco) conseguindo gerar o primeiro;
//  5) peças do offline servidas via HTTP (banner, fila, SW v5).
// Limite honesto: IndexedDB/service worker de verdade só rodam no
// navegador do celular; aqui a lógica da fila é testada como módulo
// puro e o contrato do servidor é testado de ponta a ponta.
// Uso: node test-fase3.js   (não precisa de servidor ligado)
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const Fila = require('./public/fila-offline.js');

let falhas = 0;
let total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
const sha256 = (arquivo) => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex');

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
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(porta), DB_PATH: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) return { base, proc, log: () => log }; }
    catch { await dormir(200); }
  }
  proc.kill('SIGKILL');
  throw new Error('Servidor de teste não subiu.\n' + log);
}
async function pararServidor(srv) {
  srv.proc.kill('SIGTERM');
  await dormir(300);
  try { srv.proc.kill('SIGKILL'); } catch { /* já morreu */ }
}
function clienteHttp(base) {
  async function req(p, token, body, method = 'POST') {
    const r = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const texto = await r.text();
    let j = {};
    try { j = JSON.parse(texto); } catch { /* HTML/JS */ }
    return { status: r.status, j, texto, headers: r.headers };
  }
  req.login = async (login, senha) => (await req('/api/login', null, { login, senha })).j.token;
  return req;
}

(async () => {
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-fase3-'));
  const servidores = [];
  const bancoReal = path.join(__dirname, 'data', 'nox-aurea.db');
  const hashRealAntes = fs.existsSync(bancoReal) ? sha256(bancoReal) : null;
  try {
    // ============ 1) Lógica pura da fila (módulo em Node) ============
    const chaveA = Fila.gerarChaveIdempotencia();
    const chaveB = Fila.gerarChaveIdempotencia();
    check('fila: chave de idempotência é UUID e não repete',
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(chaveA) && chaveA !== chaveB, chaveA);
    const mk = (chave, login, comandaNumero) => Fila.criarLancamentoPendente({
      chave, login, comandaNumero, produtoId: 10, produtoNome: 'Heiniken', qtd: 2,
      opcao: '', obs: 'gelada', agoraIso: '2026-12-11T23:00:00.000Z',
    });
    let fila = [];
    fila = Fila.enfileirar(fila, mk('chave-1', 'garcom', 5)).fila;
    fila = Fila.enfileirar(fila, mk('chave-2', 'garcom', 5)).fila;
    fila = Fila.enfileirar(fila, mk('chave-3', 'outro', 7)).fila;
    check('fila: entra em ordem, com login/comanda/produto/qtd/obs guardados',
      fila.map(l => l.chave).join(',') === 'chave-1,chave-2,chave-3'
      && fila[0].login === 'garcom' && fila[0].comandaNumero === 5 && fila[0].qtd === 2
      && fila[0].obs === 'gelada' && fila[0].status === 'AGUARDANDO');
    const dupLocal = Fila.enfileirar(fila, mk('chave-1', 'garcom', 5));
    check('fila: mesma chave não entra duas vezes (dedupe local)',
      dupLocal.adicionado === false && dupLocal.fila.length === 3);
    check('fila: próximo a enviar é o mais antigo do login logado',
      Fila.proximoParaEnviar(fila, 'garcom').chave === 'chave-1'
      && Fila.proximoParaEnviar(fila, 'outro').chave === 'chave-3'
      && Fila.proximoParaEnviar(fila, 'ninguem') === null);
    fila = Fila.marcarFalha(fila, 'chave-1', 'Comanda #5 não está aberta (status FECHADA).');
    check('fila: falha de negócio fica visível com motivo e não bloqueia o próximo',
      fila.find(l => l.chave === 'chave-1').status === 'FALHA'
      && /FECHADA/.test(fila.find(l => l.chave === 'chave-1').erro)
      && Fila.proximoParaEnviar(fila, 'garcom').chave === 'chave-2');
    fila = Fila.marcarAguardando(fila, 'chave-1');
    check('fila: "tentar de novo" volta a aguardando e retoma a ordem',
      Fila.proximoParaEnviar(fila, 'garcom').chave === 'chave-1'
      && fila.find(l => l.chave === 'chave-1').erro === null);
    fila = Fila.registrarTentativaSemRede(fila, 'chave-1');
    check('fila: sem rede continua aguardando (só conta a tentativa)',
      fila.find(l => l.chave === 'chave-1').status === 'AGUARDANDO'
      && fila.find(l => l.chave === 'chave-1').tentativas === 1);
    fila = Fila.removerDaFila(fila, 'chave-1');
    check('fila: confirmado/descartado sai; lançamento de outro login fica',
      fila.map(l => l.chave).join(',') === 'chave-2,chave-3'
      && Fila.doUsuario(fila, 'garcom').length === 1 && Fila.deOutros(fila, 'garcom').length === 1);
    check('fila: classificação de erro (rede/sessão/servidor/negócio)',
      Fila.classificarErroEnvio({ rede: true }) === 'REDE'
      && Fila.classificarErroEnvio(new Error('x')) === 'REDE'
      && Fila.classificarErroEnvio({ status: 401 }) === 'SESSAO'
      && Fila.classificarErroEnvio({ status: 500 }) === 'SERVIDOR'
      && Fila.classificarErroEnvio({ status: 409 }) === 'NEGOCIO'
      && Fila.classificarErroEnvio({ status: 403 }) === 'NEGOCIO'
      && Fila.classificarErroEnvio({ status: 404 }) === 'NEGOCIO'
      && Fila.classificarErroEnvio({ status: 400 }) === 'NEGOCIO');

    // ============ 2) Cópia do banco real sobe na v1.3.0 ============
    if (fs.existsSync(bancoReal)) {
      const copia = path.join(dirTmp, 'copia-real.db');
      fs.copyFileSync(bancoReal, copia);
      const srvCopia = await subirServidor(copia); servidores.push(srvCopia);
      const reqC = clienteHttp(srvCopia.base);
      const health = await reqC('/api/health', null, null, 'GET');
      check('cópia do banco real: servidor sobe na v3.2.0', health.j.versao === '3.2.0', JSON.stringify(health.j));
      await reqC('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
      const adminC = await reqC.login('admin', 'admin123');
      const prodC = await reqC('/api/produtos', adminC, null, 'GET');
      check('cópia do banco real: catálogo continua com 52 produtos', prodC.j.length === 52, `qtd=${prodC.j.length}`);
      await pararServidor(srvCopia);
    } else {
      console.log('SKIP  cópia do banco real (data/nox-aurea.db não existe neste ambiente)');
    }

    // ============ 3) Idempotência + recuperação (banco novo) ============
    const srv = await subirServidor(path.join(dirTmp, 'principal.db')); servidores.push(srv);
    const req = clienteHttp(srv.base);
    const setup = await req('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
    const codigo1 = setup.j.codigoRecuperacao;
    const admin = await req.login('admin', 'admin123');
    await req('/api/usuarios', admin, { nome: 'Garcom', login: 'garcom', senha: 'garcom123', perfil: 'GARCOM' });
    await req('/api/usuarios', admin, { nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' });
    await req('/api/usuarios', admin, { nome: 'Portaria', login: 'portaria', senha: 'portaria123', perfil: 'PORTARIA' });
    const garcom = await req.login('garcom', 'garcom123');
    const caixa = await req.login('caixa', 'caixa123');
    const portaria = await req.login('portaria', 'portaria123');
    const produtos = (await req('/api/produtos', admin, null, 'GET')).j;
    const porNome = (n) => produtos.find(p => p.nome === n);
    const heiniken = porNome('Heiniken');
    const gin = porNome('Gin');
    const estoqueDe = async (id) => (await req('/api/produtos', admin, null, 'GET')).j.find(p => p.id === id).estoque;
    const itensDe = async (num) => (await req(`/api/comandas/${num}`, admin, null, 'GET')).j.itens;

    const cmd1 = (await req('/api/comandas', caixa, { tipo: 'MESA', cliente: 'Mesa 1' })).j;
    const est0 = await estoqueDe(heiniken.id);
    const K1 = Fila.gerarChaveIdempotencia();
    const l1 = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 2, chaveIdempotencia: K1 });
    check('idempotência: lançamento com chave entra (201) e baixa estoque',
      l1.status === 201 && l1.j.itemId > 0 && l1.j.duplicado === false
      && (await estoqueDe(heiniken.id)) === est0 - 2);
    const l1re = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 2, chaveIdempotencia: K1 });
    check('idempotência: reenvio da mesma chave NÃO duplica item nem estoque',
      l1re.status === 200 && l1re.j.duplicado === true && l1re.j.itemId === l1.j.itemId
      && (await itensDe(cmd1.numero)).length === 1
      && (await estoqueDe(heiniken.id)) === est0 - 2);
    const l1dif = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 5, chaveIdempotencia: K1 });
    check('idempotência: mesma chave com qtd diferente devolve o original, sem efeito',
      l1dif.status === 200 && l1dif.j.duplicado === true && l1dif.j.itemId === l1.j.itemId
      && (await itensDe(cmd1.numero)).length === 1
      && (await estoqueDe(heiniken.id)) === est0 - 2);
    const K2 = Fila.gerarChaveIdempotencia();
    const l2 = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: K2 });
    check('idempotência: chave diferente lança normalmente',
      l2.status === 201 && l2.j.itemId !== l1.j.itemId
      && (await itensDe(cmd1.numero)).length === 2
      && (await estoqueDe(heiniken.id)) === est0 - 3);
    const lSemChave = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1 });
    check('idempotência: sem chave continua lançando (cliente antigo)',
      lSemChave.status === 201 && (await itensDe(cmd1.numero)).length === 3);
    const lChaveRuim = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: 'x!' });
    check('idempotência: chave inválida é recusada sem efeito',
      lChaveRuim.status === 400 && (await itensDe(cmd1.numero)).length === 3
      && (await estoqueDe(heiniken.id)) === est0 - 4);
    const lCaixa = await req(`/api/comandas/${cmd1.numero}/itens`, caixa,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: K1 });
    const lPortaria = await req(`/api/comandas/${cmd1.numero}/itens`, portaria,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: Fila.gerarChaveIdempotencia() });
    check('idempotência: permissão vem antes do dedupe (caixa/portaria 403)',
      lCaixa.status === 403 && lPortaria.status === 403
      && (await itensDe(cmd1.numero)).length === 3);
    const lAdminMesmaChave = await req(`/api/comandas/${cmd1.numero}/itens`, admin,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: K1 });
    check('idempotência: chave é por usuário (admin com a mesma chave lança o dele)',
      lAdminMesmaChave.status === 201 && lAdminMesmaChave.j.itemId !== l1.j.itemId
      && (await itensDe(cmd1.numero)).length === 4);

    // Fecha a comanda: reenvio antigo confirma; lançamento novo falha claro.
    const fecha = await req(`/api/comandas/${cmd1.numero}/fechar`, caixa, { formaPagamento: 'PIX' });
    check('preparação: comanda fecha no PIX', fecha.status === 200, JSON.stringify(fecha.j).slice(0, 120));
    const estFechada = await estoqueDe(heiniken.id);
    const l1posFecho = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 2, chaveIdempotencia: K1 });
    check('idempotência: reenvio após fechar confirma o original (já tinha entrado)',
      l1posFecho.status === 200 && l1posFecho.j.duplicado === true
      && (await itensDe(cmd1.numero)).length === 4
      && (await estoqueDe(heiniken.id)) === estFechada);
    const K3 = Fila.gerarChaveIdempotencia();
    const lFechada = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: K3 });
    const lFechadaRe = await req(`/api/comandas/${cmd1.numero}/itens`, garcom,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: K3 });
    check('fila: lançamento p/ comanda fechada = erro de negócio claro, reenvio idem, sem efeito',
      lFechada.status === 409 && /não está aberta \(status FECHADA\)/.test(lFechada.j.erro || '')
      && lFechadaRe.status === 409
      && (await itensDe(cmd1.numero)).length === 4
      && (await estoqueDe(heiniken.id)) === estFechada,
      lFechada.j.erro || '');
    const lInexistente = await req('/api/comandas/9999/itens', garcom,
      { produtoId: heiniken.id, qtd: 1, chaveIdempotencia: Fila.gerarChaveIdempotencia() });
    check('fila: comanda inexistente = 404 claro', lInexistente.status === 404 && /não encontrada/.test(lInexistente.j.erro || ''));

    // Erro de negócio NÃO grava a chave: corrigida a causa, reenvio entra.
    const cmd2 = (await req('/api/comandas', caixa, { tipo: 'MESA', cliente: 'Mesa 2' })).j;
    const corona = porNome('Corona');
    await req(`/api/produtos/${corona.id}`, admin, { ativo: false }, 'PUT');
    const K4 = Fila.gerarChaveIdempotencia();
    const lInativo = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: corona.id, qtd: 1, chaveIdempotencia: K4 });
    await req(`/api/produtos/${corona.id}`, admin, { ativo: true }, 'PUT');
    const lInativoRe = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: corona.id, qtd: 1, chaveIdempotencia: K4 });
    check('fila: produto inativo recusa; reativado, a MESMA chave entra (falha não gravou)',
      lInativo.status === 404 && /inativo/.test(lInativo.j.erro || '')
      && lInativoRe.status === 201);
    const bud = porNome('Budweiser');
    await req(`/api/produtos/${bud.id}`, admin, { estoque: 0 }, 'PUT');
    const K5 = Fila.gerarChaveIdempotencia();
    const lSemEstoque = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: bud.id, qtd: 1, chaveIdempotencia: K5 });
    await req(`/api/produtos/${bud.id}/entrada`, admin, { qtd: 10 });
    const lSemEstoqueRe = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: bud.id, qtd: 1, chaveIdempotencia: K5 });
    check('fila: sem estoque recusa; reposto, a MESMA chave entra uma vez só',
      lSemEstoque.status === 400 && /Estoque insuficiente/.test(lSemEstoque.j.erro || '')
      && lSemEstoqueRe.status === 201 && (await estoqueDe(bud.id)) === 9);
    const K6 = Fila.gerarChaveIdempotencia();
    const lSemOpcao = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: gin.id, qtd: 1, chaveIdempotencia: K6 });
    const lComOpcao = await req(`/api/comandas/${cmd2.numero}/itens`, garcom,
      { produtoId: gin.id, qtd: 1, opcao: 'Tônica', chaveIdempotencia: K6 });
    check('fila: mistura obrigatória continua valendo; com mistura a mesma chave entra',
      lSemOpcao.status === 400 && lComOpcao.status === 201
      && /Opção: Tônica/.test((await itensDe(cmd2.numero)).find(i => i.id === lComOpcao.j.itemId).obs || ''));

    // Backup/restauração carregam as chaves (dedupe sobrevive).
    const backup = await req('/api/backup', admin, null, 'GET');
    check('backup: inclui as chaves de idempotência processadas',
      Array.isArray(backup.j.lancamentosIdempotentes)
      && backup.j.lancamentosIdempotentes.some(l => l.chave === K1 && l.usuario_login === 'garcom'));
    const restore = await req('/api/restore', admin, backup.j);
    const garcom2 = await req.login('garcom', 'garcom123');
    // v3.1.1: reenvio é p/ a MESMA comanda/produto do lançamento
    // original (reuso em outra comanda virou 409 — ver test-refino).
    const l1posRestore = await req(`/api/comandas/${cmd1.numero}/itens`, garcom2,
      { produtoId: heiniken.id, qtd: 2, chaveIdempotencia: K1 });
    check('backup: após restaurar, reenvio continua deduplicado (não duplica)',
      restore.status === 200 && l1posRestore.status === 200 && l1posRestore.j.duplicado === true
      && l1posRestore.j.itemId === l1.j.itemId);
    const backupAntigo = JSON.parse(JSON.stringify(backup.j));
    delete backupAntigo.lancamentosIdempotentes;
    const restoreAntigo = await req('/api/restore', admin, backupAntigo);
    const garcom3 = await req.login('garcom', 'garcom123');
    const l1backupAntigo = await req(`/api/comandas/${cmd1.numero}/itens`, garcom3,
      { produtoId: heiniken.id, qtd: 2, chaveIdempotencia: K1 });
    check('backup: backup antigo sem chaves restaura limpando a tabela (sem chave órfã)',
      restoreAntigo.status === 200 && l1backupAntigo.status === 409);

    // ============ 4) Novo código de recuperação (admin logado) ============
    const admin2 = await req.login('admin', 'admin123');
    const garcom4 = await req.login('garcom', 'garcom123');
    const caixa2 = await req.login('caixa', 'caixa123');
    const recGarcom = await req('/api/me/codigo-recuperacao', garcom4, { senhaAtual: 'garcom123' });
    const recCaixa = await req('/api/me/codigo-recuperacao', caixa2, { senhaAtual: 'caixa123' });
    check('recuperação: garçom e caixa não geram código (403)',
      recGarcom.status === 403 && recCaixa.status === 403);
    const recSenhaErrada = await req('/api/me/codigo-recuperacao', admin2, { senhaAtual: 'errada123' });
    check('recuperação: senha atual errada é recusada (401), código não muda',
      recSenhaErrada.status === 401 && /Senha atual incorreta/.test(recSenhaErrada.j.erro || ''));
    const recNovo = await req('/api/me/codigo-recuperacao', admin2, { senhaAtual: 'admin123' });
    const codigo2 = recNovo.j.codigoRecuperacao || '';
    check('recuperação: admin logado gera código novo (formato XXXX-XXXX-XXXX)',
      recNovo.status === 200 && /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(codigo2) && codigo2 !== codigo1, codigo2);
    const recAntigo = await req('/api/recuperar-admin', null, { codigo: codigo1, novaSenha: 'senhaNova123' });
    check('recuperação: código anterior morreu na hora', recAntigo.status === 401);
    const recComNovo = await req('/api/recuperar-admin', null, { codigo: codigo2, novaSenha: 'senhaNova123' });
    check('recuperação: código novo funciona em /api/recuperar-admin e rotaciona',
      recComNovo.status === 200 && !!recComNovo.j.novoCodigoRecuperacao
      && recComNovo.j.novoCodigoRecuperacao !== codigo2);
    const admin3 = await req.login('admin', 'senhaNova123');
    check('recuperação: admin entra com a senha redefinida pelo código novo', !!admin3);

    // ============ 5) Peças do offline via HTTP ============
    const home = await req('/', null, null, 'GET');
    const appJsSrv = await req('/app.js', null, null, 'GET');
    const frontend = home.texto + appJsSrv.texto; // casca + JS externo (sem inline)
    check('offline: tela traz banner, fila, contador e botão de novo código',
      home.status === 200 && appJsSrv.status === 200
      && home.texto.includes('id="banner-offline"')
      && home.texto.includes('id="fila-offline"')
      && frontend.includes('Sem conexão — lançamentos serão enviados ao reconectar')
      && frontend.includes('Lançamentos pendentes neste aparelho')
      && frontend.includes('Tentar enviar agora')
      && frontend.includes('chaveIdempotencia')
      && home.texto.includes('/fila-offline.js') && home.texto.includes('/app.js')
      && frontend.includes('Gerar novo código de recuperação')
      && home.texto.includes('NOX AUREA v3.2.0'));
    const sw = await req('/sw.js', null, null, 'GET');
    check('offline: service worker v11, rede primeiro, API fora do cache, casca com fila+app.js+app.css',
      sw.status === 200 && sw.texto.includes("nox-aurea-v12")
      && sw.texto.includes('/fila-offline.js') && sw.texto.includes('/app.js') && sw.texto.includes('/app.css')
      && (sw.texto.includes("includes('/api/')") || sw.texto.includes("startsWith('/api/')"))
      && /REDE PRIMEIRO|rede primeiro/i.test(sw.texto));
    const filaJs = await req('/fila-offline.js', null, null, 'GET');
    check('offline: módulo da fila é servido como arquivo estático',
      filaJs.status === 200 && filaJs.texto.includes('FilaOffline')
      && filaJs.texto.includes('proximoParaEnviar'));
    await pararServidor(srv);

    // Admin pré-Fase 1 (sem código no banco) gera o primeiro código.
    const dbPre = path.join(dirTmp, 'pre-fase1.db');
    let srvPre = await subirServidor(dbPre); servidores.push(srvPre);
    let reqPre = clienteHttp(srvPre.base);
    await reqPre('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
    await pararServidor(srvPre);
    const db = new Database(dbPre);
    db.prepare("DELETE FROM config WHERE chave IN ('recuperacaoHash','recuperacaoSalt','recuperacaoTentativas','recuperacaoBloqueadaAte')").run();
    db.close();
    srvPre = await subirServidor(dbPre); servidores.push(srvPre);
    reqPre = clienteHttp(srvPre.base);
    const semCodigo = await reqPre('/api/recuperar-admin', null, { codigo: 'AAAA-AAAA-AAAA', novaSenha: 'senhaNova123' });
    const adminPre = await reqPre.login('admin', 'admin123');
    const geradoPre = await reqPre('/api/me/codigo-recuperacao', adminPre, { senhaAtual: 'admin123' });
    const recPre = await reqPre('/api/recuperar-admin', null,
      { codigo: geradoPre.j.codigoRecuperacao, novaSenha: 'senhaNova123' });
    check('recuperação: admin pré-Fase 1 (sem código) gera o primeiro e ele funciona',
      semCodigo.status === 400 && geradoPre.status === 200 && recPre.status === 200);
    await pararServidor(srvPre);

    // Banco real intocado.
    if (hashRealAntes) {
      const dbReal = new Database(bancoReal, { readonly: true });
      const contagens = ['produtos', 'comandas', 'usuarios']
        .map(t => dbReal.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c).join('/');
      dbReal.close();
      check('banco real intocado (hash e contagens 52/0/0)',
        sha256(bancoReal) === hashRealAntes && contagens === '52/0/0',
        `sha256=${sha256(bancoReal)} contagens=${contagens}`);
    } else {
      console.log('SKIP  banco real intocado (data/nox-aurea.db não existe neste ambiente)');
    }
  } finally {
    for (const s of servidores) { try { s.proc.kill('SIGKILL'); } catch { /* já morreu */ } }
    fs.rmSync(dirTmp, { recursive: true, force: true });
  }
  console.log(`\n${total - falhas}/${total} checks passaram${falhas ? ` — ${falhas} FALHA(S)` : ''}`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
