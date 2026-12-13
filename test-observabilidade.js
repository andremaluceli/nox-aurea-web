// NOX AUREA — observabilidade: request-id, logs JSON sem segredos,
// health liveness/readiness, erros consistentes e shutdown gracioso.
// Sobe servidor temporário (banco próprio) capturando stdout/stderr.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
function check(nome, cond, extra = '') {
  if (cond) { pass++; console.log('PASS ', nome, extra); }
  else { fail++; console.log('FAIL ', nome, extra); }
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
function portaLivre() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-obs-'));
  const porta = await portaLivre();
  const base = `http://127.0.0.1:${porta}`;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(porta), DB_PATH: path.join(dir, 'obs.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  const linhasJson = () => log.split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch { /* subindo */ }
    await dormir(200);
  }

  // request-id gerado quando ausente
  let r = await fetch(base + '/api/health');
  const idGerado = r.headers.get('x-request-id');
  check('x-request-id gerado e devolvido no header', !!idGerado && idGerado.length >= 8, idGerado);
  const health = await r.json();
  check('health liveness mantém contrato ok/versao/banco',
    health.ok === true && typeof health.versao === 'string' && health.banco === 'ok');

  // request-id propagado quando válido; regenerado quando inválido
  r = await fetch(base + '/api/health', { headers: { 'x-request-id': 'teste-123_abc' } });
  check('x-request-id válido é propagado', r.headers.get('x-request-id') === 'teste-123_abc');
  r = await fetch(base + '/api/health', { headers: { 'x-request-id': 'invalido com espacos!' } });
  check('x-request-id inválido é regenerado (anti log-injection)',
    r.headers.get('x-request-id') !== 'invalido com espacos!' && !!r.headers.get('x-request-id'));

  // readiness separado
  r = await fetch(base + '/api/health/ready');
  const ready = await r.json();
  check('health/ready 200 com schema migrado',
    r.status === 200 && ready.ok === true && ready.banco === 'ok' && ready.schemaVersao >= 1,
    JSON.stringify(ready));

  // setup + login com senha: segredo NÃO pode aparecer no log
  const SENHA = 'SenhaSecretaObs123';
  r = await fetch(base + '/api/setup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nomeBar: 'Bar Obs', nome: 'Dono', login: 'admin', senha: SENHA, aceiteTermos: true }),
  });
  check('setup 201', r.status === 201, 'status=' + r.status);
  r = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': 'login-req-1' },
    body: JSON.stringify({ login: 'admin', senha: SENHA }),
  });
  const login = await r.json();
  check('login 200 com token', r.status === 200 && !!login.token);
  r = await fetch(base + '/api/me', { headers: { Authorization: 'Bearer ' + login.token } });
  check('/api/me autenticado 200', r.status === 200);
  await dormir(300); // log de acesso é no finish da resposta

  check('senha NÃO aparece no log capturado', !log.includes(SENHA));
  check('token de sessão NÃO aparece no log capturado', !log.includes(login.token));
  const httpLogs = linhasJson().filter(l => l.mensagem === 'http');
  check('log de acesso é JSON estruturado (ts/nivel/requestId/metodo/rota/status/duracaoMs)',
    httpLogs.length > 0 && httpLogs.every(l => l.ts && l.nivel && l.requestId && l.metodo
      && l.rota && Number.isInteger(l.status) && typeof l.duracaoMs === 'number'));
  const loginLog = httpLogs.find(l => l.requestId === 'login-req-1');
  check('log do login tem rota/status e usuário/estabelecimento quando autenticado',
    !!loginLog && loginLog.rota === '/api/login' && loginLog.status === 200
    && httpLogs.some(l => l.rota === '/api/me' && l.usuario === 'admin' && l.estabelecimentoId === 1),
    JSON.stringify(loginLog));

  // 404 de API consistente, com requestId e sem HTML
  r = await fetch(base + '/api/nao-existe', { headers: { 'x-request-id': 'req-404' } });
  const corpo404 = await r.json();
  check('404 de API em JSON {erro, requestId}',
    r.status === 404 && corpo404.erro === 'Rota não encontrada.' && corpo404.requestId === 'req-404');

  // JSON malformado: 400 amigável, sem stack no corpo
  r = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{quebrado',
  });
  const corpo400 = await r.json();
  check('JSON malformado -> 400 {erro} sem stack',
    r.status === 400 && corpo400.erro === 'Dados inválidos enviados ao servidor.'
    && !JSON.stringify(corpo400).includes('SyntaxError'));

  // shutdown gracioso: SIGTERM encerra limpo (exit 0) e loga
  const saida = new Promise(resolve => proc.on('exit', (codigo, sinal) => resolve({ codigo, sinal })));
  proc.kill('SIGTERM');
  let timer;
  const { codigo } = await Promise.race([saida,
    new Promise(r => { timer = setTimeout(() => r({ codigo: 'timeout' }), 8000); })]);
  clearTimeout(timer);
  check('SIGTERM encerra o processo limpo (exit 0)', codigo === 0, 'codigo=' + codigo);
  check('shutdown registrado no log estruturado',
    linhasJson().some(l => l.mensagem === 'encerrado limpo' && l.sinal === 'SIGTERM'));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\nObservabilidade: ${pass}/${pass + fail} checks verdes.`);
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
