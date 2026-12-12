// Teste da FASE 1 (fundação profissional) do NOX AUREA standalone.
// Sobe o servidor com banco TEMPORÁRIO próprio, testa via HTTP e usa
// o arquivo SQLite temporário para simular a passagem do tempo
// (bloqueio de 15 min, sessão de 12h, bloqueio da recuperação de 1h).
// Uso: node test-profissional.js   (não precisa de servidor ligado)
// NUNCA usa o banco real (data/nox-aurea.db).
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

async function portaLivre() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}

(async () => {
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-prof-'));
  const dbTmp = path.join(dirTmp, 'teste.db');
  const porta = await portaLivre();
  const BASE = `http://127.0.0.1:${porta}`;
  const servidor = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(porta), DB_PATH: dbTmp },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logServidor = '';
  servidor.stdout.on('data', d => { logServidor += d; });
  servidor.stderr.on('data', d => { logServidor += d; });

  async function req(p, token, body, method = 'POST') {
    const r = await fetch(BASE + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, j, headers: r.headers };
  }
  const login = (l, s) => req('/api/login', null, { login: l, senha: s });

  try {
    // Espera o servidor subir (health público).
    let subiu = false;
    for (let i = 0; i < 75 && !subiu; i++) {
      try { const r = await fetch(BASE + '/api/health'); subiu = r.ok; } catch { await dormir(200); }
    }
    if (!subiu) throw new Error('Servidor de teste não subiu.\n' + logServidor);

    // ---- /api/health + headers de segurança ----
    const health = await req('/api/health', null, null, 'GET');
    check('health público: ok, versao, uptime, banco ok',
      health.status === 200 && health.j.ok === true && typeof health.j.versao === 'string' &&
      typeof health.j.uptimeSegundos === 'number' && health.j.banco === 'ok', JSON.stringify(health.j));
    check('headers de segurança na API (nosniff/DENY/no-referrer)',
      health.headers.get('x-content-type-options') === 'nosniff' &&
      health.headers.get('x-frame-options') === 'DENY' &&
      health.headers.get('referrer-policy') === 'no-referrer');
    const home = await fetch(BASE + '/');
    check('headers de segurança na página inicial',
      home.headers.get('x-content-type-options') === 'nosniff' &&
      home.headers.get('x-frame-options') === 'DENY' &&
      home.headers.get('referrer-policy') === 'no-referrer');

    // ---- Setup: senha do admin mín. 8, login normalizado, código de recuperação ----
    const setupCurto = await req('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'curta12', aceiteTermos: true }); // 7 caracteres
    check('setup com senha de admin de 7 caracteres -> 400', setupCurto.status === 400, `status=${setupCurto.status}`);
    const setup = await req('/api/setup', null, { nome: 'Administrador', login: 'Admin', senha: 'admin123', aceiteTermos: true });
    check('setup com login "Admin" cria admin normalizado "admin"',
      setup.status === 201 && setup.j.usuario.login === 'admin', JSON.stringify(setup.j.usuario));
    const codigo1 = setup.j.codigoRecuperacao || '';
    check('setup devolve código de recuperação XXXX-XXXX-XXXX sem caracteres ambíguos',
      /^[A-HJ-KM-NP-Z2-9]{4}-[A-HJ-KM-NP-Z2-9]{4}-[A-HJ-KM-NP-Z2-9]{4}$/.test(codigo1), codigo1);
    const setup2 = await req('/api/setup', null, { nome: 'Outro', login: 'outro', senha: 'outro123', aceiteTermos: true });
    check('segundo setup -> 409', setup2.status === 409);

    // ---- Login normalizado: caixa e espaços não importam ----
    const lMaiusc = await login('ADMIN', 'admin123');
    check('login "ADMIN" (maiúsculas) entra', lMaiusc.status === 200 && !!lMaiusc.j.token);
    const lEspaco = await login('  admin  ', 'admin123');
    check('login " admin " (com espaços) entra', lEspaco.status === 200 && !!lEspaco.j.token);
    const admin = lEspaco.j.token;

    // ---- Criação de usuários: normalização, validação e política de senha ----
    const g = await req('/api/usuarios', admin, { nome: 'Garcom Teste', login: 'Garcom1', senha: '12345678', perfil: 'GARCOM' });
    check('criar garçom "Garcom1" com senha de 8 -> 201 e login "garcom1"',
      g.status === 201 && g.j.login === 'garcom1', JSON.stringify(g.j));
    const admCurto = await req('/api/usuarios', admin, { nome: 'Admin2', login: 'admin2', senha: '1234', perfil: 'ADMINISTRADOR' });
    check('criar ADMINISTRADOR com senha de 4 -> 400 (mín. 8)', admCurto.status === 400);
    const garcomCurto = await req('/api/usuarios', admin, { nome: 'G2', login: 'garcom2', senha: '1234567', perfil: 'GARCOM' });
    check('criar GARCOM com senha de 7 -> 400 (v3.1.1: mín. 8 p/ todos)', garcomCurto.status === 400);
    const loginRuim = await req('/api/usuarios', admin, { nome: 'X', login: 'garçom!', senha: '12345678', perfil: 'GARCOM' });
    check('login com caracteres inválidos -> 400', loginRuim.status === 400);
    const dup = await req('/api/usuarios', admin, { nome: 'Dup', login: 'GARCOM1', senha: '12345678', perfil: 'GARCOM' });
    check('login duplicado em outra caixa ("GARCOM1") -> 409', dup.status === 409);
    const adm2 = await req('/api/usuarios', admin, { nome: 'Admin2', login: 'admin2', senha: 'admin2123', perfil: 'ADMINISTRADOR' });
    const redefCurta = await req(`/api/usuarios/${adm2.j.id}/redefinir-senha`, admin, { novaSenha: '1234' });
    check('redefinir senha de admin para 4 caracteres -> 400', adm2.status === 201 && redefCurta.status === 400);
    const trocaCurta = await req('/api/me/senha', admin, { senhaAtual: 'admin123', novaSenha: 'curta12' });
    check('admin trocar a própria senha para 7 caracteres -> 400', trocaCurta.status === 400);

    // ---- Bloqueio com prazo (15 min) + desbloqueio automático ----
    await login('garcom1', 'errada');
    const t2 = await login('garcom1', 'errada');
    check('2ª senha errada -> 401 genérico (não enumera login/tentativas)', t2.status === 401 && t2.j.erro === 'Login ou senha inválidos.', t2.j.erro);
    const t3 = await login('garcom1', 'errada');
    check('3ª senha errada -> 403 informando 15 minutos', t3.status === 403 && t3.j.erro.includes('15 minutos'), t3.j.erro);
    const certaBloqueado = await login('garcom1', '12345678');
    check('senha certa com conta bloqueada -> 403 com minutos restantes',
      certaBloqueado.status === 403 && /em \d+ minuto/.test(certaBloqueado.j.erro), certaBloqueado.j.erro);
    // Simula a passagem do tempo: bloqueado_ate vai pro passado.
    const db = new Database(dbTmp);
    db.pragma('busy_timeout = 5000');
    const cols = db.prepare('PRAGMA table_info(usuarios)').all().map(c => c.name);
    check('coluna bloqueado_ate existe em usuarios', cols.includes('bloqueado_ate'));
    db.prepare("UPDATE usuarios SET bloqueado_ate=? WHERE login='garcom1'")
      .run(new Date(Date.now() - 60000).toISOString());
    const aposPrazo = await login('garcom1', '12345678');
    check('após o prazo, login volta sozinho (desbloqueio automático)', aposPrazo.status === 200 && !!aposPrazo.j.token);
    const erradaDepois = await login('garcom1', 'errada');
    check('tentativas resetadas após desbloqueio automático (401 genérico, sem bloquear)',
      erradaDepois.status === 401 && erradaDepois.j.erro === 'Login ou senha inválidos.', erradaDepois.j.erro);
    await login('garcom1', '12345678'); // limpa a tentativa

    // ---- Recuperação do admin: desbloqueia, redefine e rotaciona ----
    await login('admin', 'errada');
    await login('admin', 'errada');
    const admBloq = await login('admin', 'errada');
    check('admin bloqueado após 3 erros (o cenário do Render)', admBloq.status === 403);
    const recErrado1 = await req('/api/recuperar-admin', null, { codigo: 'AAAA-AAAA-AAAA', novaSenha: 'novaSenha123' });
    check('código de recuperação errado -> 401 contando tentativa',
      recErrado1.status === 401 && recErrado1.j.erro.includes('Tentativa 1 de 3'), recErrado1.j.erro);
    const recErrado2 = await req('/api/recuperar-admin', null, { codigo: 'BBBB-BBBB-BBBB', novaSenha: 'novaSenha123' });
    check('2º código errado -> 401 "Tentativa 2 de 3"', recErrado2.status === 401 && recErrado2.j.erro.includes('Tentativa 2 de 3'));
    const recSenhaCurta = await req('/api/recuperar-admin', null, { codigo: codigo1, novaSenha: 'curta12' });
    check('código certo com nova senha curta -> 400 (sem gastar o código)', recSenhaCurta.status === 400);
    // Código digitado em minúsculas e sem hífens também funciona.
    const recOk = await req('/api/recuperar-admin', null, { codigo: codigo1.toLowerCase().replace(/-/g, ''), novaSenha: 'novaSenha123' });
    const codigo2 = recOk.j.novoCodigoRecuperacao || '';
    check('código certo (minúsculas, sem hífens) recupera e rotaciona',
      recOk.status === 200 && codigo2 !== codigo1 && /^[A-HJ-KM-NP-Z2-9]{4}-/.test(codigo2), `novo=${codigo2}`);
    const lNova = await login('admin', 'novaSenha123');
    check('admin desbloqueado entra com a nova senha', lNova.status === 200 && !!lNova.j.token);
    const lVelha = await login('admin', 'admin123');
    check('senha antiga do admin não entra mais', lVelha.status === 401);
    const recAntigo = await req('/api/recuperar-admin', null, { codigo: codigo1, novaSenha: 'outraSenha123' });
    check('código antigo (rotacionado) não funciona mais -> 401', recAntigo.status === 401);

    // ---- Limite rígido da recuperação: 3 erros bloqueiam por 1h ----
    await req('/api/recuperar-admin', null, { codigo: 'CCCC-CCCC-CCCC', novaSenha: 'outraSenha123' });
    const recBloq = await req('/api/recuperar-admin', null, { codigo: 'DDDD-DDDD-DDDD', novaSenha: 'outraSenha123' });
    check('3º código errado bloqueia a recuperação -> 429', recBloq.status === 429 && recBloq.j.erro.includes('1 hora'), recBloq.j.erro);
    const recCertoBloqueado = await req('/api/recuperar-admin', null, { codigo: codigo2, novaSenha: 'outraSenha123' });
    check('código certo durante o bloqueio da recuperação -> 429', recCertoBloqueado.status === 429);
    db.prepare("UPDATE config SET valor=? WHERE chave='recuperacaoBloqueadaAte'")
      .run(new Date(Date.now() - 60000).toISOString());
    const recOk2 = await req('/api/recuperar-admin', null, { codigo: codigo2, novaSenha: 'senhaFinal123' });
    const codigo3 = recOk2.j.novoCodigoRecuperacao || '';
    check('após 1h (simulado), recuperação volta e rotaciona de novo',
      recOk2.status === 200 && codigo3 !== codigo2 && codigo3 !== codigo1);
    const lFinal = await login('admin', 'senhaFinal123');
    check('admin entra com a senha da 2ª recuperação', lFinal.status === 200);

    // ---- Só hash do código no banco, nunca o texto puro ----
    const cfg = db.prepare('SELECT chave, valor FROM config').all();
    const temHash = cfg.some(c => c.chave === 'recuperacaoHash' && c.valor && c.valor.length > 20);
    const vazouTexto = cfg.some(c => String(c.valor).includes(codigo3) || String(c.valor).includes(codigo3.replace(/-/g, '')));
    check('config guarda só o hash do código (texto puro não está no banco)', temHash && !vazouTexto);

    // ---- Sessão expira em 12h ----
    const lg = await login('garcom1', '12345678');
    const tokenGarcom = lg.j.token;
    const meOk = await req('/api/me', tokenGarcom, null, 'GET');
    check('sessão nova funciona em /api/me', meOk.status === 200);
    const trezeHorasAtras = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    db.prepare('UPDATE sessoes SET criado_em=? WHERE token=?').run(trezeHorasAtras, tokenGarcom);
    const meVelho = await req('/api/me', tokenGarcom, null, 'GET');
    check('sessão com 13h é rejeitada -> 401', meVelho.status === 401 && /expirada/i.test(meVelho.j.erro), meVelho.j.erro);
    const linhaApagada = db.prepare('SELECT count(*) c FROM sessoes WHERE token=?').get(tokenGarcom).c === 0;
    check('sessão expirada é apagada do banco', linhaApagada);
    db.close();

    // ---- Erros sempre JSON {erro}, sem stack trace ----
    const malformado = await fetch(BASE + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{quebrado',
    });
    const malJ = await malformado.json().catch(() => ({}));
    check('JSON malformado -> 400 JSON {erro}', malformado.status === 400 && typeof malJ.erro === 'string', JSON.stringify(malJ));
    const rota404 = await req('/api/rota-que-nao-existe', null, null, 'GET');
    check('rota de API inexistente -> 404 JSON {erro}', rota404.status === 404 && typeof rota404.j.erro === 'string');

    // ---- Throttle de login por IP (por último: bloqueia o IP do teste) ----
    let statusThrottle = 0;
    let msgThrottle = '';
    for (let i = 0; i < 40 && statusThrottle !== 429; i++) {
      const r = await login('fantasma', 'errada');
      statusThrottle = r.status;
      msgThrottle = r.j.erro || '';
    }
    check('throttle: falhas seguidas do mesmo IP viram 429 em pt-BR',
      statusThrottle === 429 && msgThrottle.includes('Muitas tentativas'), `status=${statusThrottle} msg=${msgThrottle}`);
  } catch (e) {
    console.error('ERRO NO TESTE:', e.message);
    falhas++;
  } finally {
    servidor.kill('SIGTERM');
    await dormir(300);
    try { servidor.kill('SIGKILL'); } catch { /* já morreu */ }
    fs.rmSync(dirTmp, { recursive: true, force: true });
    if (falhas > 0) console.log('\n--- log do servidor de teste ---\n' + logServidor);
  }

  console.log(falhas === 0 ? `\nTODOS OS ${total} TESTES PASSARAM` : `\n${falhas} DE ${total} TESTE(S) FALHARAM`);
  process.exit(falhas === 0 ? 0 : 1);
})();
