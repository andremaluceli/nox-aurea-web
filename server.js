// ============================================================================
// NOX AUREA standalone — backend API REST + SQLite
// Primeiro passo fora do Muse. Mesmas regras do Java corrigido (Etapa 1):
// login GARCOM/CAIXA/ADMINISTRADOR/PORTARIA, senha PBKDF2 120k iterações + salt,
// permissão verificada NO SERVIDOR em cada endpoint, MINHAS VENDAS com
// comissão 6%, transferência preservando o preço original, transações
// nas operações críticas, relatórios abertos/fechados/cancelados.
// Regra de abertura (07/12/2026): PORTARIA e CAIXA abrem comandas
// (admin mantém em emergência; garçom não abre mais). A comissão do
// garçom é sobre os subtotais dos itens ATIVOS lançados por ele nas
// comandas fechadas (sem taxa e sem desconto, sem rateio do totalFinal)
// — ver /api/minhas-vendas.
// Catálogo v2 (07/12/2026): preços novos do dono — COQUETEL é o preço
// que o cliente paga para as garotas beberem; CERVEJA/DOSE/SEM ALCOOL
// são preços para os clientes. Produtos com opções (Gin, Whisky, Vodka,
// Caipira) exigem a escolha na hora de lançar; a opção fica no obs do
// item. PENDENTE (sem preço, não criado): Coquetel Crystal — champanhe
// e vinho periquita 375ml. Estoque inicial dos itens novos é ponto de
// partida (ver README) — o admin deve conferir pela contagem do bar.
// Rodar: npm install && npm start  (porta 3000, ou PORT=3000)
// Banco: data/nox-aurea.db (mesmo esquema do Java). Sem senha padrão:
// na primeira abertura, o dono cria a conta de admin (POST /api/setup).
// ============================================================================
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
let DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'nox-aurea.db');
const TAXA_SERVICO = 0.10; // 10% — igual ao Java
const ITERACOES = 120000; // PBKDF2 — igual ao Java (Seguranca.java)

// No plano gratuito do Render não há disco em /var/data: a pasta não
// existe e o processo não tem permissão para criá-la (EACCES). Nesse
// caso usa a pasta local data/ do app — os dados somem no restart,
// igual a qualquer caminho sem disco no plano gratuito. Com disco pago
// montado em /var/data, o DB_PATH original funciona normalmente.
try {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
} catch (e) {
  console.warn(`[NOX AUREA] Não foi possível criar ${path.dirname(DB_PATH)} (${e.code}); usando pasta local data/`);
  DB_PATH = path.join(__dirname, 'data', 'nox-aurea.db');
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}
const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');

// ---------------- Banco: mesmo esquema do Java ----------------
db.exec(`
CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, categoria TEXT,
  preco REAL, estoque INTEGER CHECK (estoque >= 0), estoqueMinimo INTEGER, ativo INTEGER);
CREATE TABLE IF NOT EXISTS comandas (
  numero INTEGER PRIMARY KEY, tipo TEXT, cliente TEXT, responsavel TEXT,
  obs TEXT, abertura TEXT, fechamento TEXT, status TEXT,
  desconto REAL, formaPagamento TEXT, totalFinal REAL);
CREATE TABLE IF NOT EXISTS itens (
  id INTEGER PRIMARY KEY, comanda_numero INTEGER, produto_id INTEGER,
  qtd INTEGER, precoUnit REAL, obs TEXT, status TEXT, lancadoPor TEXT, hora TEXT);
CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, texto TEXT);
CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT UNIQUE NOT NULL,
  senhaHash TEXT NOT NULL, salt TEXT NOT NULL, perfil TEXT NOT NULL,
  ativo INTEGER, taxaComissao REAL,
  tentativas INTEGER NOT NULL DEFAULT 0, bloqueado INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL,
  criado_em TEXT NOT NULL);
`);

// Migração leve: bancos antigos sem tentativas/bloqueado/trocarSenha ganham as colunas.
for (const col of ['tentativas INTEGER NOT NULL DEFAULT 0', 'bloqueado INTEGER NOT NULL DEFAULT 0', 'trocarSenha INTEGER NOT NULL DEFAULT 0']) {
  try { db.exec(`ALTER TABLE usuarios ADD COLUMN ${col}`); } catch { /* já existe */ }
}
// Catálogo v2: coluna de opções do produto (Gin/Whisky/Vodka/Caipira).
try { db.exec('ALTER TABLE produtos ADD COLUMN opcoes TEXT'); } catch { /* já existe */ }

const getConfig = (chave) => {
  const r = db.prepare('SELECT valor FROM config WHERE chave=?').get(chave);
  return r ? r.valor : null;
};
const setConfig = (chave, valor) => {
  db.prepare(`INSERT INTO config (chave, valor) VALUES (?, ?)
    ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor`).run(chave, valor);
};
if (getConfig('taxaComissao') === null) setConfig('taxaComissao', '6.0');
if (getConfig('totalCaixa') === null) setConfig('totalCaixa', '0');

// (definidos aqui, antes do seed, porque a migração do catálogo já usa registrar)
const agora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const registrar = (texto) =>
  db.prepare('INSERT INTO historico (data, texto) VALUES (?,?)').run(agora(), texto);

// Seed: catálogo v2 (07/12/2026) — os mesmos 52 produtos do Java
// (Main.inicializarProdutos). [nome, categoria, preço, estoque,
// estoque mínimo, opções em JSON ou null]
// COQUETEL = preço que o cliente paga para as garotas beberem.
// Estoque inicial dos itens novos: 50 (mín. 10) drinks/doses/coquetéis,
// 96 (mín. 24) cervejas, 80 (mín. 20) não alcoólicos — ponto de partida,
// o admin confere pela contagem do bar (ver README).
const OP_GIN = JSON.stringify(['Energético melancia', 'Energético tropical', 'Energético', 'Tônica', 'Água de côco']);
const OP_DEST = JSON.stringify(['Energético', 'Água de côco', 'Tônica', 'Coca', 'Suco']);
const OP_CAIPIRA = JSON.stringify(['Morango', 'Vodka']);
const PRODUTOS_INICIAIS = [
  // Coquetel Brasil
  ['Heinikita', 'COQUETEL BRASIL', 50, 50, 10, null],
  ['Heiniken 0', 'COQUETEL BRASIL', 50, 50, 10, null],
  // Coquetel Tropical (doses e drinks)
  ['Gin', 'COQUETEL TROPICAL', 80, 50, 10, OP_GIN],
  ['Aperol', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Whisky', 'COQUETEL TROPICAL', 80, 50, 10, OP_DEST],
  ['Vodka', 'COQUETEL TROPICAL', 80, 50, 10, OP_DEST],
  ['Lagoa azul', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Sex on the bitch', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Cabaré', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Dama da noite', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Coquetel', 'COQUETEL TROPICAL', 60, 50, 10, null],
  ['Tequila', 'COQUETEL TROPICAL', 60, 50, 10, null],
  ['Caipira', 'COQUETEL TROPICAL', 60, 50, 10, OP_CAIPIRA],
  ['Campari', 'COQUETEL TROPICAL', 60, 50, 10, null],
  // Coquetel Sunset (sem álcool)
  ['Energético', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Coca', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Água de côco', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Suco', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Tônica', 'COQUETEL SUNSET', 80, 50, 10, null],
  // Cliente — Cervejas
  ['Heiniken', 'CERVEJA', 23.5, 96, 24, null],
  ['Budweiser', 'CERVEJA', 22, 96, 24, null],
  ['Corona', 'CERVEJA', 23.5, 96, 24, null],
  ['Stella', 'CERVEJA', 23, 96, 24, null],
  ['Stella gold', 'CERVEJA', 23, 96, 24, null],
  // Cliente — Doses
  ['Jack Daniels', 'DOSE', 42, 50, 10, null],
  ['Old par', 'DOSE', 42, 50, 10, null],
  ['Red label', 'DOSE', 37, 50, 10, null],
  ['Black label', 'DOSE', 42, 50, 10, null],
  ['Chivas', 'DOSE', 42, 50, 10, null],
  ['Buchanas', 'DOSE', 42, 50, 10, null],
  ['Smirnoff', 'DOSE', 32, 50, 10, null],
  ['Absolut', 'DOSE', 42, 50, 10, null],
  ['Belvedere', 'DOSE', 42, 50, 10, null],
  ['43', 'DOSE', 42, 50, 10, null],
  ['Jagamaster', 'DOSE', 42, 50, 10, null],
  ['Gin tropical', 'DOSE', 55, 50, 10, null],
  ['Gin tônica', 'DOSE', 55, 50, 10, null],
  ['Negroni', 'DOSE', 55, 50, 10, null],
  // Cliente — Não alcoólico
  ['Coca', 'SEM ALCOOL', 10, 80, 20, null],
  ['Citrus', 'SEM ALCOOL', 10, 80, 20, null],
  ['Tônica', 'SEM ALCOOL', 15, 80, 20, null],
  ['Água de côco', 'SEM ALCOOL', 15, 80, 20, null],
  ['Suco - pêssego/uva', 'SEM ALCOOL', 15, 80, 20, null],
  // Comida (mantidos do catálogo antigo)
  ['Porcao Batata Frita', 'COMIDA', 28, 40, 5, null],
  ['Porcao Frango a Passarinho', 'COMIDA', 35, 30, 5, null],
  ['Porcao Calabresa', 'COMIDA', 32, 30, 5, null],
  // Quarto / Serviço (mantidos do catálogo antigo)
  ['Quarto - 1 hora', 'QUARTO', 80, 999, 0, null],
  ['Quarto - Pernoite', 'QUARTO', 200, 999, 0, null],
  ['Servico - 30 min', 'SERVICO', 150, 999, 0, null],
  ['Servico - 1 hora', 'SERVICO', 250, 999, 0, null],
  // Outros (mantidos do catálogo antigo)
  ['Cigarro - Maco', 'OUTROS', 15, 40, 10, null],
  ['Couvert Artistico', 'OUTROS', 15, 999, 0, null],
];
const semearCatalogo = () => {
  const ins = db.prepare('INSERT INTO produtos (nome, categoria, preco, estoque, estoqueMinimo, opcoes, ativo) VALUES (?,?,?,?,?,?,1)');
  for (const p of PRODUTOS_INICIAIS) ins.run(...p);
  setConfig('catalogoVersao', '2');
};
if (db.prepare('SELECT count(*) c FROM produtos').get().c === 0) {
  semearCatalogo();
} else if (getConfig('catalogoVersao') !== '2') {
  // Migração idempotente do catálogo v1 -> v2: só substitui o catálogo se
  // NÃO houver nenhuma comanda no banco. Com comandas, o catálogo antigo
  // é mantido e o admin migra manualmente (ver README).
  if (db.prepare('SELECT count(*) c FROM comandas').get().c === 0) {
    db.prepare('DELETE FROM produtos').run();
    semearCatalogo();
    registrar('Catálogo migrado para a versão 2: 52 produtos (preços novos do dono).');
    console.log('Catálogo atualizado para a versão 2: 52 produtos.');
  } else {
    console.log('AVISO: catálogo antigo mantido — há comandas no banco. Migração manual necessária (ver README).');
  }
}

// ---------------- Segurança: PBKDF2 igual ao Java ----------------
function criarHash(senha) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = crypto.pbkdf2Sync(senha, Buffer.from(salt, 'base64'), ITERACOES, 32, 'sha256').toString('base64');
  return { salt, hash };
}
function verificarSenha(senha, salt, hashArmazenado) {
  const calc = crypto.pbkdf2Sync(senha, Buffer.from(salt, 'base64'), ITERACOES, 32, 'sha256');
  return crypto.timingSafeEqual(calc, Buffer.from(hashArmazenado, 'base64'));
}
const r2 = (n) => Math.round(n * 100) / 100; // dinheiro: arredonda em 2 casas (Java usa double — problema conhecido, fica para a refatoração)

function publico(u) {
  if (!u) return null;
  return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, ativo: !!u.ativo, taxaComissao: u.taxaComissao, bloqueado: !!u.bloqueado, trocarSenha: !!u.trocarSenha };
}

// ---------------- App / auth ----------------
const app = express();
app.use(express.json({ limit: '10mb' })); // backup/restauração pode passar de 100kb
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ erro: 'Não autenticado. Faça login.' });
  const s = db.prepare('SELECT * FROM sessoes WHERE token=?').get(token);
  if (!s) return res.status(401).json({ erro: 'Sessão inválida. Faça login novamente.' });
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(s.usuario_id);
  if (!u || !u.ativo || u.bloqueado) return res.status(401).json({ erro: 'Usuário inativo ou bloqueado.' });
  req.usuario = u;
  next();
}
// Guarda no servidor: cada endpoint exige o perfil aqui, não só no botão.
function exigir(...perfis) {
  return (req, res, next) => {
    if (!perfis.includes(req.usuario.perfil)) {
      return res.status(403).json({ erro: `Acesso negado: seu perfil ${req.usuario.perfil} não tem permissão para esta ação.` });
    }
    next();
  };
}
const ehGarcom = (u) => u.perfil === 'GARCOM';

// ---------------- Setup / login ----------------
app.get('/api/setup-needed', (req, res) => {
  res.json({ setupNeeded: db.prepare('SELECT count(*) c FROM usuarios').get().c === 0 });
});

// Primeira abertura: o dono cria o admin com a PRÓPRIA senha. Não há senha padrão.
app.post('/api/setup', (req, res) => {
  if (db.prepare('SELECT count(*) c FROM usuarios').get().c > 0)
    return res.status(409).json({ erro: 'Já existe usuário. Faça login como admin.' });
  const { nome, login, senha } = req.body || {};
  if (!login || !senha || senha.length < 4)
    return res.status(400).json({ erro: 'Informe login e senha com no mínimo 4 caracteres.' });
  const { salt, hash } = criarHash(senha);
  const taxa = parseFloat(getConfig('taxaComissao')) || 6;
  const r = db.prepare('INSERT INTO usuarios (nome, login, senhaHash, salt, perfil, ativo, taxaComissao) VALUES (?,?,?,?,?,1,?)')
    .run(nome || 'Administrador', login, hash, salt, 'ADMINISTRADOR', taxa);
  registrar(`Administrador criado: ${login}`);
  res.status(201).json({ ok: true, usuario: publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(r.lastInsertRowid)) });
});

app.post('/api/login', (req, res) => {
  const { login, senha } = req.body || {};
  const u = db.prepare('SELECT * FROM usuarios WHERE login=?').get((login || '').trim());
  if (!u || !u.ativo || u.bloqueado)
    return res.status(401).json({ erro: 'Login ou senha inválidos, ou conta bloqueada/inativa.' });
  if (!senha || !verificarSenha(senha, u.salt, u.senhaHash)) {
    const tent = (u.tentativas || 0) + 1;
    db.prepare('UPDATE usuarios SET tentativas=? WHERE id=?').run(tent, u.id);
    if (tent >= 3) {
      db.prepare('UPDATE usuarios SET bloqueado=1 WHERE id=?').run(u.id);
      return res.status(403).json({ erro: 'Conta bloqueada após 3 tentativas. Peça ao admin para desbloquear.' });
    }
    return res.status(401).json({ erro: `Login ou senha inválidos. Tentativa ${tent} de 3.` });
  }
  db.prepare('UPDATE usuarios SET tentativas=0 WHERE id=?').run(u.id);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessoes (token, usuario_id, criado_em) VALUES (?,?,?)').run(token, u.id, agora());
  registrar(`Login: ${u.login} (${u.perfil})`);
  res.json({ token, usuario: publico(u), trocarSenha: !!u.trocarSenha });
});

app.post('/api/logout', auth, (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  db.prepare('DELETE FROM sessoes WHERE token=?').run(token);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json({ usuario: publico(req.usuario) }));

app.post('/api/me/senha', auth, (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  if (!novaSenha || novaSenha.length < 4) return res.status(400).json({ erro: 'Nova senha precisa de no mínimo 4 caracteres.' });
  if (!verificarSenha(senhaAtual || '', req.usuario.salt, req.usuario.senhaHash))
    return res.status(401).json({ erro: 'Senha atual incorreta.' });
  const { salt, hash } = criarHash(novaSenha);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, trocarSenha=0 WHERE id=?').run(hash, salt, req.usuario.id);
  registrar(`Senha alterada: ${req.usuario.login}`);
  res.json({ ok: true });
});

// ---------------- Produtos / estoque (só ADMIN) ----------------
app.get('/api/produtos', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM produtos ORDER BY id').all());
});

app.post('/api/produtos', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nome, categoria, preco, estoque, estoqueMinimo } = req.body || {};
  if (!nome || preco < 0 || estoque < 0 || (estoqueMinimo ?? 0) < 0)
    return res.status(400).json({ erro: 'Valores negativos não são permitidos.' });
  const r = db.prepare('INSERT INTO produtos (nome, categoria, preco, estoque, estoqueMinimo, ativo) VALUES (?,?,?,?,?,1)')
    .run(nome, (categoria || 'OUTROS').toUpperCase(), preco, estoque, estoqueMinimo || 0);
  registrar(`Produto cadastrado: ${nome} R$ ${preco} por ${req.usuario.login}`);
  res.status(201).json(db.prepare('SELECT * FROM produtos WHERE id=?').get(r.lastInsertRowid));
});

app.put('/api/produtos/:id', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const p = db.prepare('SELECT * FROM produtos WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const { nome, categoria, preco, estoque, estoqueMinimo, ativo } = req.body || {};
  if (preco < 0 || estoque < 0 || estoqueMinimo < 0)
    return res.status(400).json({ erro: 'Valores negativos não são permitidos.' });
  db.prepare('UPDATE produtos SET nome=?, categoria=?, preco=?, estoque=?, estoqueMinimo=?, ativo=? WHERE id=?')
    .run(nome ?? p.nome, (categoria ?? p.categoria).toUpperCase(), preco ?? p.preco, estoque ?? p.estoque, estoqueMinimo ?? p.estoqueMinimo, ativo === undefined ? p.ativo : (ativo ? 1 : 0), p.id);
  res.json(db.prepare('SELECT * FROM produtos WHERE id=?').get(p.id));
});

app.post('/api/produtos/:id/entrada', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const p = db.prepare('SELECT * FROM produtos WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const qtd = Number(req.body?.qtd);
  if (!qtd || qtd <= 0) return res.status(400).json({ erro: 'Quantidade deve ser maior que zero.' });
  db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=?').run(qtd, p.id);
  registrar(`Entrada estoque: +${qtd}x ${p.nome} por ${req.usuario.login}`);
  res.json(db.prepare('SELECT * FROM produtos WHERE id=?').get(p.id));
});

app.post('/api/produtos/:id/contagem', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const p = db.prepare('SELECT * FROM produtos WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const real = Number(req.body?.quantidade);
  if (real < 0 || Number.isNaN(real)) return res.status(400).json({ erro: 'Contagem negativa não permitida.' });
  db.prepare('UPDATE produtos SET estoque=? WHERE id=?').run(real, p.id);
  registrar(`Contagem: ${p.nome} ajustado p/ ${real} (dif ${real - p.estoque}) por ${req.usuario.login}`);
  res.json(db.prepare('SELECT * FROM produtos WHERE id=?').get(p.id));
});

// ---------------- Comandas ----------------
function comandaComItens(numero) {
  const c = db.prepare('SELECT * FROM comandas WHERE numero=?').get(numero);
  if (!c) return null;
  c.itens = db.prepare(`SELECT i.*, p.nome AS produtoNome, p.categoria
    FROM itens i JOIN produtos p ON p.id=i.produto_id
    WHERE i.comanda_numero=? ORDER BY i.id`).all(numero);
  c.subtotal = r2(c.itens.filter(i => i.status === 'ATIVO').reduce((s, i) => s + i.qtd * i.precoUnit, 0));
  return c;
}
const controlaEstoque = (p) => p.categoria !== 'QUARTO' && p.categoria !== 'SERVICO';

app.get('/api/comandas', auth, (req, res) => {
  const status = req.query.status || 'ABERTA';
  let lista = db.prepare('SELECT * FROM comandas WHERE status=? ORDER BY numero').all(status);
  // Garçom consulta abertas de todos (precisa trabalhar); fechadas só as dele.
  // "Dele" = abriu OU lançou item nela — depois da regra da portaria o
  // responsável da abertura é a portaria, não o garçom.
  if (ehGarcom(req.usuario) && status === 'FECHADA') {
    const minhas = new Set(db.prepare(
      `SELECT DISTINCT comanda_numero FROM itens WHERE lancadoPor IN (?,?)`).all(req.usuario.login, req.usuario.nome).map(r => r.comanda_numero));
    lista = lista.filter(c => c.responsavel === req.usuario.login || c.responsavel === req.usuario.nome || minhas.has(c.numero));
  }
  res.json(lista.map(c => comandaComItens(c.numero)));
});

app.get('/api/comandas/:numero', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (ehGarcom(req.usuario) && c.status === 'FECHADA') {
    const lancei = db.prepare('SELECT count(*) n FROM itens WHERE comanda_numero=? AND lancadoPor IN (?,?)').get(c.numero, req.usuario.login, req.usuario.nome).n > 0;
    if (c.responsavel !== req.usuario.login && c.responsavel !== req.usuario.nome && !lancei)
      return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  }
  res.json(c);
});

app.post('/api/comandas', auth, exigir('PORTARIA', 'CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const { tipo, cliente, obs } = req.body || {};
  // Responsável é SEMPRE o usuário logado — igual ao Java corrigido.
  const r = db.prepare(`INSERT INTO comandas (tipo, cliente, responsavel, obs, abertura, status, desconto, formaPagamento, totalFinal)
    VALUES (?,?,?,?,?, 'ABERTA', 0, '', 0)`).run(
      ['MESA', 'QUARTO', 'BALCAO', 'CLIENTE'].includes((tipo || '').toUpperCase()) ? tipo.toUpperCase() : 'MESA',
      cliente || '', req.usuario.login, obs || '', agora());
  registrar(`Comanda #${r.lastInsertRowid} aberta por ${req.usuario.login}`);
  res.status(201).json(comandaComItens(r.lastInsertRowid));
});

// Opções de acompanhamento do produto (coluna produtos.opcoes, JSON).
// [] = produto sem opção (lança direto).
const opcoesDe = (p) => {
  try { return p.opcoes ? JSON.parse(p.opcoes) : []; } catch { return []; }
};

// Lançar item — transação: baixa estoque + salva item + histórico.
// Produto com opções (Gin, Whisky, Vodka, Caipira): a escolha é
// OBRIGATÓRIA — sem opção válida, o lançamento é recusado (400).
// A opção fica no obs do item e viaja com ele na transferência.
app.post('/api/comandas/:numero/itens', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=?').get(req.params.numero, 'ABERTA');
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND ativo=1').get(req.body?.produtoId);
  if (!p) return res.status(404).json({ erro: 'Produto inválido.' });
  const qtd = Number(req.body?.qtd);
  if (!qtd || qtd <= 0) return res.status(400).json({ erro: 'Quantidade inválida.' });
  const opcoes = opcoesDe(p);
  const opcao = (req.body?.opcao || '').trim();
  if (opcoes.length > 0 && !opcoes.includes(opcao))
    return res.status(400).json({ erro: `Escolha uma opção para ${p.nome}: ${opcoes.join(', ')}.` });
  const obsLivre = (req.body?.obs || '').trim();
  const obs = opcao ? `Opção: ${opcao}` + (obsLivre ? ` | ${obsLivre}` : '') : obsLivre;
  if (controlaEstoque(p) && p.estoque < qtd)
    return res.status(400).json({ erro: `Estoque insuficiente! Tem ${p.estoque} em estoque.` });
  try {
    const tx = db.transaction(() => {
      if (controlaEstoque(p)) db.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=?').run(qtd, p.id);
      const r = db.prepare(`INSERT INTO itens (comanda_numero, produto_id, qtd, precoUnit, obs, status, lancadoPor, hora)
        VALUES (?,?,?,?,?,'ATIVO',?,?)`).run(c.numero, p.id, qtd, p.preco, obs, req.usuario.login, agora());
      registrar(`Item ${qtd}x ${p.nome} lançado na comanda #${c.numero} por ${req.usuario.login}${obs ? ' | ' + obs : ''}`);
      return r.lastInsertRowid;
    });
    res.status(201).json({ itemId: tx(), comanda: comandaComItens(c.numero) });
  } catch (e) { res.status(500).json({ erro: 'Falha ao lançar item (transação revertida): ' + e.message }); }
});

// Cancelar — motivo obrigatório, devolve estoque, em transação.
app.post('/api/itens/:id/cancelar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND status=?').get(req.params.id, 'ATIVO');
  if (!item) return res.status(404).json({ erro: 'Item não encontrado ou já cancelado.' });
  const motivo = (req.body?.motivo || '').trim();
  if (!motivo) return res.status(400).json({ erro: 'Motivo do cancelamento é obrigatório.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=?').get(item.produto_id);
  try {
    db.transaction(() => {
      if (controlaEstoque(p)) db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=?').run(item.qtd, p.id);
      db.prepare("UPDATE itens SET status='CANCELADO' WHERE id=?").run(item.id);
      registrar(`Item #${item.id} ${item.qtd}x ${p.nome} CANCELADO na comanda #${item.comanda_numero} | Motivo: ${motivo} | Por: ${req.usuario.login}`);
    })();
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ erro: 'Falha ao cancelar (transação revertida): ' + e.message }); }
});

// Transferir — preserva o precoUnit ORIGINAL, em transação.
app.post('/api/comandas/:numero/transferir', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=?').get(req.params.numero, 'ABERTA');
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=?').get(req.body?.destinoNumero, 'ABERTA');
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND comanda_numero=? AND status=?').get(req.body?.itemId, origem.numero, 'ATIVO');
  if (!item) return res.status(404).json({ erro: 'Item inválido.' });
  const qtd = Number(req.body?.qtd);
  if (!qtd || qtd <= 0 || qtd > item.qtd) return res.status(400).json({ erro: 'Quantidade inválida.' });
  try {
    db.transaction(() => {
      if (qtd === item.qtd) db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=?").run(item.id);
      else db.prepare('UPDATE itens SET qtd=qtd-? WHERE id=?').run(qtd, item.id);
      db.prepare(`INSERT INTO itens (comanda_numero, produto_id, qtd, precoUnit, obs, status, lancadoPor, hora)
        VALUES (?,?,?,?,?,'ATIVO',?,?)`).run(dest.numero, item.produto_id, qtd, item.precoUnit,
          (item.obs || '') + ` (transferido da #${origem.numero})`, req.usuario.login, agora());
      registrar(`Transferência: ${qtd}x da comanda #${origem.numero} para #${dest.numero} por ${req.usuario.login}`);
    })();
    res.json({ ok: true, destino: comandaComItens(dest.numero) });
  } catch (e) { res.status(500).json({ erro: 'Falha ao transferir (transação revertida): ' + e.message }); }
});

// Juntar — move todos os itens ativos, preservando preço, em transação.
app.post('/api/comandas/:numero/juntar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=?').get(req.params.numero, 'ABERTA');
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=?').get(req.body?.destinoNumero, 'ABERTA');
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const ativos = db.prepare("SELECT * FROM itens WHERE comanda_numero=? AND status='ATIVO'").all(origem.numero);
  try {
    db.transaction(() => {
      for (const i of ativos) {
        db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=?").run(i.id);
        db.prepare(`INSERT INTO itens (comanda_numero, produto_id, qtd, precoUnit, obs, status, lancadoPor, hora)
          VALUES (?,?,?,?,?,'ATIVO',?,?)`).run(dest.numero, i.produto_id, i.qtd, i.precoUnit,
            (i.obs || '') + ` (juntado da #${origem.numero})`, i.lancadoPor, agora());
      }
      db.prepare("UPDATE comandas SET status='FECHADA', fechamento=?, formaPagamento=?, totalFinal=0 WHERE numero=?")
        .run(agora(), `JUNTADA A #${dest.numero}`, origem.numero);
      registrar(`Comandas juntadas: #${origem.numero} -> #${dest.numero} (${ativos.length} itens) por ${req.usuario.login}`);
    })();
    res.json({ ok: true, movidos: ativos.length });
  } catch (e) { res.status(500).json({ erro: 'Falha ao juntar (transação revertida): ' + e.message }); }
});

// Fechar — taxa 10%, desconto e dinheiro validados, em transação.
app.post('/api/comandas/:numero/fechar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  const sub = c.subtotal;
  if (sub === 0) return res.status(400).json({ erro: 'Comanda vazia, nada a fechar.' });
  const taxa = req.body?.usarTaxa === false ? 0 : r2(sub * TAXA_SERVICO);
  const desc = Number(req.body?.desconto || 0);
  if (desc < 0 || desc > sub + taxa)
    return res.status(400).json({ erro: `Desconto inválido: deve ser entre R$ 0 e R$ ${r2(sub + taxa)}.` });
  const total = r2(Math.max(0, sub + taxa - desc));
  const forma = ['DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'FIADO'].includes((req.body?.formaPagamento || '').toUpperCase())
    ? req.body.formaPagamento.toUpperCase() : 'DINHEIRO';
  let troco = 0;
  if (forma === 'DINHEIRO') {
    const recebido = Number(req.body?.recebido);
    if (!recebido || recebido < total)
      return res.status(400).json({ erro: `Valor recebido menor que o total (R$ ${total}).` });
    troco = r2(recebido - total);
  }
  try {
    db.transaction(() => {
      db.prepare('UPDATE comandas SET status=?, fechamento=?, desconto=?, formaPagamento=?, totalFinal=? WHERE numero=?')
        .run('FECHADA', agora(), desc, forma, total, c.numero);
      if (forma !== 'FIADO') setConfig('totalCaixa', String(r2(parseFloat(getConfig('totalCaixa') || '0') + total)));
      registrar(`Comanda #${c.numero} FECHADA | Total R$ ${total} | ${forma} | Desconto R$ ${desc} | Por: ${req.usuario.login}`);
    })();
    res.json({ ok: true, total, troco, forma });
  } catch (e) { res.status(500).json({ erro: 'Falha ao fechar (transação revertida): ' + e.message }); }
});

// ---------------- MINHAS VENDAS (só as suas) ----------------
// BASE DA COMISSÃO (mudou com a regra da portaria):
// antes era o totalFinal das comandas cujo responsavel era o garçom.
// Agora quem abre a comanda é a portaria, então o responsavel NÃO é
// mais o garçom. A comissão é sobre a soma dos SUBTOTAIS (qtd x
// precoUnit) dos itens ATIVOS lançados por este garçom (lancadoPor =
// login) nas comandas FECHADAS no mês, excluindo JUNTADA e FIADO.
// NÃO há rateio do totalFinal: a taxa de 10% e o desconto NÃO entram
// na base. Isso é uma mudança comercial real — se o dono quiser outra
// base, é decisão dele. Limitação conhecida: item transferido fica com
// lancadoPor de quem transferiu (caixa/admin) e sai da base do garçom;
// na junção o autor original é preservado. Itens CANCELADOS e
// TRANSFERIDOS não entram. Comandas atendidas = fechadas no mês em que
// ele lançou pelo menos 1 item ATIVO. O histórico mostra, por comanda,
// o subtotal dos itens dele e o total final da comanda.
app.get('/api/minhas-vendas', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const u = req.usuario;
  const taxa = u.taxaComissao || parseFloat(getConfig('taxaComissao')) || 6;
  const mes = new Date().toISOString().slice(0, 7); // yyyy-MM
  const fechadas = db.prepare(`
    SELECT * FROM comandas WHERE status='FECHADA'
    AND formaPagamento NOT LIKE 'JUNTADA%' AND formaPagamento <> 'FIADO'
    AND substr(fechamento,1,7)=?
    ORDER BY fechamento`).all(mes);
  const historico = [];
  let total = 0;
  const porDia = {};
  for (const c of fechadas) {
    const meus = db.prepare(`
      SELECT COALESCE(SUM(qtd * precoUnit), 0) AS sub
      FROM itens WHERE comanda_numero=? AND status='ATIVO' AND lancadoPor IN (?,?)`)
      .get(c.numero, u.login, u.nome).sub;
    if (!meus || meus <= 0) continue;
    const sub = r2(meus);
    total = r2(total + sub);
    const dia = (c.fechamento || '').slice(0, 10);
    porDia[dia] = r2((porDia[dia] || 0) + sub);
    historico.push({ ...c, subtotalGarcom: sub });
  }
  total = r2(total);
  res.json({
    garcom: u.login, mes, taxaComissao: taxa, totalVendido: total,
    comandasAtendidas: historico.length, comissao: r2(total * taxa / 100),
    vendasPorDia: porDia, historico,
    base: 'Soma dos subtotais dos itens ATIVOS lançados pelo garçom nas comandas FECHADAS no mês atual, excluindo juntadas e fiado. Taxa de serviço e desconto NÃO entram na base (sem rateio do totalFinal).',
  });
});

// ---------------- Relatórios (CAIXA/ADMIN) ----------------
app.get('/api/relatorios', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const { de, ate, funcionario } = req.query; // de/ate: yyyy-MM-dd
  let comandas = db.prepare('SELECT * FROM comandas ORDER BY numero').all();
  if (de) comandas = comandas.filter(c => (c.abertura || '').slice(0, 10) >= de || (c.fechamento || '').slice(0, 10) >= de);
  if (ate) comandas = comandas.filter(c => (c.abertura || '').slice(0, 10) <= ate || (c.fechamento || '').slice(0, 10) <= ate);
  if (funcionario) comandas = comandas.filter(c => c.responsavel === funcionario);
  const abertas = comandas.filter(c => c.status === 'ABERTA');
  const fechadas = comandas.filter(c => c.status === 'FECHADA' && !c.formaPagamento.startsWith('JUNTADA'));
  const porForma = {};
  for (const c of fechadas) porForma[c.formaPagamento] = r2((porForma[c.formaPagamento] || 0) + c.totalFinal);
  const cancelados = db.prepare(`SELECT i.*, p.nome AS produtoNome FROM itens i JOIN produtos p ON p.id=i.produto_id WHERE i.status='CANCELADO'`).all()
    .filter(i => !funcionario || i.lancadoPor === funcionario);
  res.json({
    abertas: { qtd: abertas.length, totalParcial: r2(abertas.reduce((s, c) => s + comandaComItens(c.numero).subtotal, 0)) },
    fechadas: { qtd: fechadas.length, total: r2(fechadas.reduce((s, c) => s + c.totalFinal, 0)), porForma },
    cancelados: { qtd: cancelados.length, valor: r2(cancelados.reduce((s, i) => s + i.qtd * i.precoUnit, 0)), itens: cancelados },
    caixa: parseFloat(getConfig('totalCaixa') || '0'),
  });
});

app.get('/api/historico', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM historico ORDER BY id DESC LIMIT 200').all());
});

// ---------------- Usuários (só ADMIN) ----------------
app.get('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM usuarios ORDER BY id').all().map(publico));
});

app.post('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nome, login, senha, perfil, taxaComissao } = req.body || {};
  if (!login || !senha || senha.length < 4) return res.status(400).json({ erro: 'Login e senha (mín. 4 caracteres) são obrigatórios.' });
  if (!['GARCOM', 'CAIXA', 'ADMINISTRADOR', 'PORTARIA'].includes(perfil)) return res.status(400).json({ erro: 'Perfil inválido.' });
  if (db.prepare('SELECT * FROM usuarios WHERE login=?').get(login)) return res.status(409).json({ erro: 'Login já existe.' });
  const { salt, hash } = criarHash(senha);
  const taxa = taxaComissao || parseFloat(getConfig('taxaComissao')) || 6;
  const r = db.prepare('INSERT INTO usuarios (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, trocarSenha) VALUES (?,?,?,?,?,1,?,1)')
    .run(nome || login, login, hash, salt, perfil, taxa);
  registrar(`Usuário criado: ${login} (${perfil}) por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.status(201).json(publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(r.lastInsertRowid)));
});

app.put('/api/usuarios/:id/ativo', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  if (u.id === req.usuario.id) return res.status(400).json({ erro: 'Você não pode desativar a si mesmo.' });
  db.prepare('UPDATE usuarios SET ativo=? WHERE id=?').run(req.body?.ativo ? 1 : 0, u.id);
  registrar(`Usuário ${u.login} ${req.body?.ativo ? 'ativado' : 'desativado'} por ${req.usuario.login}`);
  res.json(publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(u.id)));
});

app.post('/api/usuarios/:id/desbloquear', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  db.prepare('UPDATE usuarios SET bloqueado=0, tentativas=0 WHERE id=?').run(u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id);
  registrar(`Usuário ${u.login} desbloqueado por ${req.usuario.login}`);
  res.json({ ok: true });
});

app.post('/api/usuarios/:id/redefinir-senha', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  const nova = req.body?.novaSenha;
  if (!nova || nova.length < 4) return res.status(400).json({ erro: 'Nova senha precisa de no mínimo 4 caracteres.' });
  const { salt, hash } = criarHash(nova);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, tentativas=0, bloqueado=0, trocarSenha=1 WHERE id=?').run(hash, salt, u.id);
  registrar(`Senha redefinida: ${u.login} por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.json({ ok: true });
});

app.get('/api/caixa', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json({ totalCaixa: parseFloat(getConfig('totalCaixa') || '0') });
});

// ---------------- Backup / restauração (só ADMIN) ----------------
// O plano gratuito do Render perde o banco a cada restart: o admin
// baixa o backup (JSON com tudo) e restaura quando precisar. A
// restauração apaga tudo e coloca os dados do arquivo, em transação;
// só a sessão atual é mantida, para o admin não cair no meio do ato.
app.get('/api/backup', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json({
    app: 'NOX AUREA', versao: 1, data: agora(),
    produtos: db.prepare('SELECT * FROM produtos ORDER BY id').all(),
    comandas: db.prepare('SELECT * FROM comandas ORDER BY numero').all(),
    itens: db.prepare('SELECT * FROM itens ORDER BY id').all(),
    historico: db.prepare('SELECT * FROM historico ORDER BY id').all(),
    config: db.prepare('SELECT * FROM config').all(),
    usuarios: db.prepare('SELECT * FROM usuarios ORDER BY id').all(),
  });
});

app.post('/api/restore', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const b = req.body || {};
  if (b.app !== 'NOX AUREA' || !Array.isArray(b.produtos) || !Array.isArray(b.comandas) || !Array.isArray(b.itens) || !Array.isArray(b.usuarios))
    return res.status(400).json({ erro: 'Arquivo de backup inválido.' });
  const tokenAtual = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    db.transaction(() => {
      db.prepare('DELETE FROM itens').run();
      db.prepare('DELETE FROM comandas').run();
      db.prepare('DELETE FROM produtos').run();
      db.prepare('DELETE FROM historico').run();
      db.prepare('DELETE FROM config').run();
      db.prepare('DELETE FROM usuarios').run();
      db.prepare('DELETE FROM sessoes WHERE token<>?').run(tokenAtual);
      const ip = db.prepare('INSERT INTO produtos (id, nome, categoria, preco, estoque, estoqueMinimo, ativo, opcoes) VALUES (?,?,?,?,?,?,?,?)');
      for (const p of b.produtos) ip.run(p.id, p.nome, p.categoria, p.preco, p.estoque, p.estoqueMinimo, p.ativo ?? 1, p.opcoes ?? null);
      const ic = db.prepare('INSERT INTO comandas (numero, tipo, cliente, responsavel, obs, abertura, fechamento, status, desconto, formaPagamento, totalFinal) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      for (const c of b.comandas) ic.run(c.numero, c.tipo, c.cliente, c.responsavel, c.obs, c.abertura, c.fechamento, c.status, c.desconto, c.formaPagamento, c.totalFinal);
      const ii = db.prepare('INSERT INTO itens (id, comanda_numero, produto_id, qtd, precoUnit, obs, status, lancadoPor, hora) VALUES (?,?,?,?,?,?,?,?,?)');
      for (const i of b.itens) ii.run(i.id, i.comanda_numero, i.produto_id, i.qtd, i.precoUnit, i.obs, i.status, i.lancadoPor, i.hora);
      const ih = db.prepare('INSERT INTO historico (id, data, texto) VALUES (?,?,?)');
      for (const h of (b.historico || [])) ih.run(h.id, h.data, h.texto);
      const icf = db.prepare('INSERT INTO config (chave, valor) VALUES (?,?)');
      for (const cf of (b.config || [])) icf.run(cf.chave, cf.valor);
      const iu = db.prepare('INSERT INTO usuarios (id, nome, login, senhaHash, salt, perfil, ativo, taxaComissao, tentativas, bloqueado, trocarSenha) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      for (const u of b.usuarios) iu.run(u.id, u.nome, u.login, u.senhaHash, u.salt, u.perfil, u.ativo ?? 1, u.taxaComissao, u.tentativas || 0, u.bloqueado || 0, u.trocarSenha || 0);
      registrar('Backup restaurado por ' + req.usuario.login);
    })();
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ erro: 'Falha ao restaurar backup: ' + e.message }); }
});

// Frontend: qualquer rota não-API serve o index.
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`NOX AUREA standalone rodando em http://localhost:${PORT}`);
  console.log(`Banco: ${DB_PATH} | Produtos: ${db.prepare('SELECT count(*) c FROM produtos').get().c} | Usuários: ${db.prepare('SELECT count(*) c FROM usuarios').get().c}`);
});
