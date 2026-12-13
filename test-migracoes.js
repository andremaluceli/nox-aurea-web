// NOX AUREA — migrações versionadas de schema (schema_migracoes).
// Simula um banco ANTIGO (pré-centavos, pré-multi-estabelecimento,
// config com chave simples, login com maiúsculas) com dados reais,
// sobe o servidor e prova: migração aplicada e registrada, dados
// preservados/convertidos, login antigo continua funcionando e a
// segunda subida é idempotente (não reaplica nem duplica nada).
// Também cobre banco novo. Só bancos temporários — nunca o real.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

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
    catch { /* subindo */ }
    await dormir(200);
  }
  proc.kill('SIGKILL');
  throw new Error('Servidor de teste não subiu.\n' + log);
}
async function pararServidor(srv) {
  srv.proc.kill('SIGTERM');
  await dormir(300);
  try { srv.proc.kill('SIGKILL'); } catch { /* já morreu */ }
}
function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = crypto.pbkdf2Sync(senha, Buffer.from(salt, 'base64'), 120000, 32, 'sha256').toString('base64');
  return { salt, hash };
}
function criarBancoAntigo(dbPath) {
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE produtos (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, categoria TEXT,
      preco REAL, estoque INTEGER, estoqueMinimo INTEGER, ativo INTEGER);
    CREATE TABLE comandas (numero INTEGER PRIMARY KEY, tipo TEXT, cliente TEXT,
      responsavel TEXT, obs TEXT, abertura TEXT, fechamento TEXT, status TEXT,
      desconto REAL, formaPagamento TEXT, totalFinal REAL);
    CREATE TABLE itens (id INTEGER PRIMARY KEY, comanda_numero INTEGER, produto_id INTEGER,
      qtd INTEGER, precoUnit REAL, obs TEXT, status TEXT, lancadoPor TEXT, hora TEXT);
    CREATE TABLE historico (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, texto TEXT);
    CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT);
    CREATE TABLE usuarios (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT UNIQUE NOT NULL,
      senhaHash TEXT NOT NULL, salt TEXT NOT NULL, perfil TEXT NOT NULL, ativo INTEGER, taxaComissao REAL);
    CREATE TABLE sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, criado_em TEXT NOT NULL);
    CREATE TABLE clientes (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT,
      limiteFiadoCentavos INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT);
    CREATE TABLE pagamentos (id INTEGER PRIMARY KEY AUTOINCREMENT, comanda_numero INTEGER,
      cliente_id INTEGER, forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL,
      recebidoCentavos INTEGER, trocoCentavos INTEGER NOT NULL DEFAULT 0,
      tipo TEXT NOT NULL DEFAULT 'FECHAMENTO', subtotalCentavos INTEGER,
      taxaServicoCentavos INTEGER, descontoCentavos INTEGER, registradoPor TEXT, data TEXT);
    CREATE TABLE fiado_baixas (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente_id INTEGER NOT NULL,
      comanda_numero INTEGER, forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL,
      registradoPor TEXT, data TEXT, obs TEXT);
    CREATE TABLE backups (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, quem TEXT,
      tamanhoBytes INTEGER, versao INTEGER);
    CREATE TABLE lancamentos_idempotentes (usuario_login TEXT NOT NULL, chave TEXT NOT NULL,
      item_id INTEGER, comanda_numero INTEGER, produto_id INTEGER, criado_em TEXT,
      PRIMARY KEY (usuario_login, chave));
  `);
  const { salt, hash } = hashSenha('admin12345');
  db.prepare('INSERT INTO usuarios (id,nome,login,senhaHash,salt,perfil,ativo,taxaComissao) VALUES (1,?,?,?,?,?,1,6)')
    .run('Dono Antigo', 'Admin', hash, salt, 'ADMINISTRADOR');
  db.prepare("INSERT INTO produtos (id,nome,categoria,preco,estoque,estoqueMinimo,ativo) VALUES (1,'Cerveja Antiga','CERVEJA',12.34,40,10,1)").run();
  db.prepare(`INSERT INTO comandas (numero,tipo,cliente,responsavel,abertura,fechamento,status,desconto,formaPagamento,totalFinal)
    VALUES (7,'MESA','Cliente Antigo','Admin','2026-01-01 20:00:00','2026-01-01 22:00:00','FECHADA',1.50,'PIX',25.85)`).run();
  db.prepare(`INSERT INTO itens (id,comanda_numero,produto_id,qtd,precoUnit,status,lancadoPor,hora)
    VALUES (1,7,1,2,12.34,'ATIVO','Admin','2026-01-01 20:05:00')`).run();
  db.prepare("INSERT INTO config (chave,valor) VALUES ('nomeBar','Bar Antigo'),('totalCaixa','100.00')").run();
  db.close();
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-migracoes-'));
  const dbAntigo = path.join(dir, 'antigo.db');
  criarBancoAntigo(dbAntigo);

  // ---- 1ª subida: migra o banco antigo ----
  let srv = await subirServidor(dbAntigo);
  const health = await (await fetch(srv.base + '/api/health')).json();
  check('banco antigo: servidor sobe e health ok', health.ok === true && health.banco === 'ok');
  const login = await fetch(srv.base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'admin', senha: 'admin12345' }),
  });
  check('banco antigo: login do dono antigo continua funcionando', login.status === 200, 'status=' + login.status);
  await pararServidor(srv);

  let db = new Database(dbAntigo, { readonly: true });
  const migs = db.prepare('SELECT versao, nome FROM schema_migracoes ORDER BY versao').all();
  check('migração baseline registrada (v1)', migs.length === 1 && migs[0].versao === 1, JSON.stringify(migs));
  const prod = db.prepare('SELECT * FROM produtos WHERE id=1').get();
  check('produto preservado e convertido p/ centavos (12.34 -> 1234)',
    prod && prod.nome === 'Cerveja Antiga' && prod.precoCentavos === 1234 && prod.estoque === 40);
  const com = db.prepare('SELECT * FROM comandas WHERE numero=7').get();
  check('comanda preservada (totalFinal 25.85 -> 2585, desconto 1.50 -> 150)',
    com && com.totalFinalCentavos === 2585 && com.descontoCentavos === 150 && com.status === 'FECHADA');
  const item = db.prepare('SELECT * FROM itens WHERE id=1').get();
  check('item preservado (precoUnit 12.34 -> 1234)', item && item.precoUnitCentavos === 1234);
  const estabs = db.prepare('SELECT * FROM estabelecimentos').all();
  check('estabelecimento criado a partir dos dados antigos, sem trial',
    estabs.length === 1 && estabs[0].nome === 'Bar Antigo' && estabs[0].trial_ate === null);
  check('dados atribuídos ao estabelecimento migrado',
    prod.estabelecimento_id === estabs[0].id && com.estabelecimento_id === estabs[0].id);
  const usuario = db.prepare('SELECT login FROM usuarios WHERE id=1').get();
  check('login normalizado (Admin -> admin)', usuario.login === 'admin');
  const cfg = db.prepare("SELECT valor FROM config WHERE estabelecimento_id=? AND chave='nomeBar'").get(estabs[0].id);
  check('config antiga migrada p/ chave composta', cfg && cfg.valor === 'Bar Antigo');
  db.close();

  // ---- 2ª subida: idempotente ----
  srv = await subirServidor(dbAntigo);
  check('2ª subida: log não reaplica migração', !srv.log().includes('Migração de schema aplicada'));
  await pararServidor(srv);
  db = new Database(dbAntigo, { readonly: true });
  check('2ª subida: schema_migracoes continua com 1 linha',
    db.prepare('SELECT count(*) c FROM schema_migracoes').get().c === 1);
  check('2ª subida: nenhum dado duplicado (1 produto, 1 comanda, 1 estabelecimento)',
    db.prepare('SELECT count(*) c FROM produtos WHERE id=1').get().c === 1
    && db.prepare('SELECT count(*) c FROM comandas').get().c === 1
    && db.prepare('SELECT count(*) c FROM estabelecimentos').get().c === 1);
  db.close();

  // ---- banco novo ----
  const dbNovo = path.join(dir, 'novo.db');
  srv = await subirServidor(dbNovo);
  await pararServidor(srv);
  db = new Database(dbNovo, { readonly: true });
  const migsNovo = db.prepare('SELECT versao FROM schema_migracoes').all();
  check('banco novo: baseline registrada na criação', migsNovo.length === 1 && migsNovo[0].versao === 1);
  db.close();

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\nMigrações: ${pass}/${pass + fail} checks verdes.`);
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
