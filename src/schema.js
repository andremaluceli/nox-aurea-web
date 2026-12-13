// src/schema.js — schema + MIGRAÇÕES VERSIONADAS de subida.
// A migração 1 (baseline) é o corpo histórico de inicialização do
// monolito (CREATE TABLE + migrações idempotentes centavos/multi-
// estabelecimento, na ordem original), movido como estava. Bancos
// anteriores a esta versão não têm schema_migracoes: a baseline roda
// uma vez (idempotente, sem perder dados) e fica registrada; nas
// subidas seguintes só rodam migrações novas. Como adicionar uma
// migração: docs/MIGRACOES.md. Nunca edite uma migração já aplicada
// em produção — crie a próxima versão.
module.exports = function criarSchema(deps) {
const { agora, db, normalizarLogin, slugDe, registrarLog } = deps;
function migracaoBaseline() {
// ---------------- Banco: mesmo esquema do Java ----------------
db.exec(`
CREATE TABLE IF NOT EXISTS estabelecimentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  criado_em TEXT, trial_ate TEXT, ativo INTEGER NOT NULL DEFAULT 1,
  plano TEXT, termos_aceito_em TEXT, termos_versao TEXT,
  demo INTEGER NOT NULL DEFAULT 0, demo_expira_em TEXT);
CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, categoria TEXT,
  precoCentavos INTEGER NOT NULL DEFAULT 0, precoCustoCentavos INTEGER,
  estoque INTEGER CHECK (estoque >= 0), estoqueMinimo INTEGER, ativo INTEGER,
  estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS comandas (
  numero INTEGER PRIMARY KEY, tipo TEXT, cliente TEXT, responsavel TEXT,
  obs TEXT, abertura TEXT, fechamento TEXT, status TEXT,
  descontoCentavos INTEGER NOT NULL DEFAULT 0, formaPagamento TEXT,
  totalFinalCentavos INTEGER NOT NULL DEFAULT 0,
  taxaServicoCentavos INTEGER NOT NULL DEFAULT 0, taxaServicoPercentual REAL,
  clienteId INTEGER, estabelecimento_id INTEGER,
  demonstracao INTEGER NOT NULL DEFAULT 0,
  nfce_status TEXT, nfce_chave TEXT, nfce_protocolo TEXT, nfce_url TEXT,
  nfce_erro TEXT, nfce_emitida_em TEXT);
CREATE TABLE IF NOT EXISTS itens (
  id INTEGER PRIMARY KEY, comanda_numero INTEGER, produto_id INTEGER,
  qtd INTEGER, precoUnitCentavos INTEGER NOT NULL DEFAULT 0, obs TEXT, status TEXT,
  lancadoPor TEXT, hora TEXT, pago INTEGER NOT NULL DEFAULT 0, pagamentoId INTEGER,
  estabelecimento_id INTEGER, rodada_id TEXT);
CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, texto TEXT,
  estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS config (
  estabelecimento_id INTEGER NOT NULL, chave TEXT NOT NULL, valor TEXT,
  PRIMARY KEY (estabelecimento_id, chave));
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT UNIQUE NOT NULL,
  senhaHash TEXT NOT NULL, salt TEXT NOT NULL, perfil TEXT NOT NULL,
  ativo INTEGER, taxaComissao REAL,
  tentativas INTEGER NOT NULL DEFAULT 0, bloqueado INTEGER NOT NULL DEFAULT 0,
  estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL,
  criado_em TEXT NOT NULL, estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT,
  limiteFiadoCentavos INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT, estabelecimento_id INTEGER,
  demonstracao INTEGER NOT NULL DEFAULT 0, cpf TEXT);
CREATE TABLE IF NOT EXISTS pagamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, comanda_numero INTEGER, cliente_id INTEGER,
  forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL,
  recebidoCentavos INTEGER, trocoCentavos INTEGER NOT NULL DEFAULT 0,
  tipo TEXT NOT NULL DEFAULT 'FECHAMENTO',
  subtotalCentavos INTEGER, taxaServicoCentavos INTEGER, descontoCentavos INTEGER,
  registradoPor TEXT, data TEXT, estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS fiado_baixas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, cliente_id INTEGER NOT NULL,
  comanda_numero INTEGER, forma TEXT NOT NULL, valorCentavos INTEGER NOT NULL,
  registradoPor TEXT, data TEXT, obs TEXT, estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, quem TEXT,
  tamanhoBytes INTEGER, versao INTEGER, estabelecimento_id INTEGER);
CREATE TABLE IF NOT EXISTS lancamentos_idempotentes (
  usuario_login TEXT NOT NULL, chave TEXT NOT NULL,
  item_id INTEGER, comanda_numero INTEGER, produto_id INTEGER,
  criado_em TEXT, estabelecimento_id INTEGER,
  PRIMARY KEY (usuario_login, chave));
CREATE TABLE IF NOT EXISTS operacoes_idempotentes (
  usuario_login TEXT NOT NULL, chave TEXT NOT NULL,
  tipo TEXT NOT NULL, comanda_numero INTEGER,
  resultado TEXT, criado_em TEXT, estabelecimento_id INTEGER,
  PRIMARY KEY (usuario_login, chave));
CREATE TABLE IF NOT EXISTS login_falhas_ip (
  ip TEXT NOT NULL, instante_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_login_falhas_ip ON login_falhas_ip (ip, instante_ms);
CREATE TABLE IF NOT EXISTS preferencias_produto (
  usuario_id INTEGER NOT NULL, estabelecimento_id INTEGER NOT NULL,
  produto_id INTEGER NOT NULL, favorito INTEGER NOT NULL DEFAULT 0,
  ultima_opcao TEXT, atualizado_em TEXT,
  PRIMARY KEY (usuario_id, produto_id));
`);

// Migração leve: bancos antigos sem tentativas/bloqueado/trocarSenha ganham as colunas.
// bloqueado_ate (FASE 1): instante ISO até quando a conta fica bloqueada
// após 3 senhas erradas; passado o prazo, desbloqueia sozinha.
for (const col of ['tentativas INTEGER NOT NULL DEFAULT 0', 'bloqueado INTEGER NOT NULL DEFAULT 0', 'trocarSenha INTEGER NOT NULL DEFAULT 0', 'bloqueado_ate TEXT']) {
  try { db.exec(`ALTER TABLE usuarios ADD COLUMN ${col}`); } catch { /* já existe */ }
}
// Login normalizado: sem espaços nas pontas e sempre em minúsculas.
// "Admin", "ADMIN" e " admin " são o mesmo login: "admin".
// Migração defensiva: logins antigos com maiúsculas viram minúsculas.
// Se dois logins colidirem ao normalizar (ex.: "Admin" e "admin" já
// existiam), NÃO quebra a subida do servidor: mantém o original e
// registra aviso no log. Também roda após restaurar backup.
// v3.1.0: lancadoPor é LOGIN, sempre. Legado com NOME no campo vira o
// login do dono do nome (só quando o nome é único no bar e nenhum
// login é igual a ele) — antes, garçom com nome igual ao login de
// outro recebia a comissão dele (casamento IN (login, nome)).
function migrarLancadoPorParaLogin() {
  const usuarios = db.prepare('SELECT login, nome, estabelecimento_id FROM usuarios').all();
  for (const u of usuarios) {
    if (!u.nome || u.nome === u.login) continue;
    const mesmoNome = usuarios.filter(x => x.nome === u.nome && x.estabelecimento_id === u.estabelecimento_id);
    const loginIgual = usuarios.some(x => x.login === u.nome && x.estabelecimento_id === u.estabelecimento_id);
    if (mesmoNome.length !== 1 || loginIgual) continue;
    try {
      db.prepare('UPDATE itens SET lancadoPor=? WHERE lancadoPor=? AND estabelecimento_id=?')
        .run(u.login, u.nome, u.estabelecimento_id);
    } catch { /* tabela itens pode não existir em banco muito antigo */ }
  }
}
function normalizarLoginsExistentes() {
  const usuarios = db.prepare('SELECT id, login FROM usuarios').all();
  for (const u of usuarios) {
    const norm = normalizarLogin(u.login);
    if (norm === u.login) continue;
    try {
      db.prepare('UPDATE usuarios SET login=? WHERE id=?').run(norm, u.id);
      registrarLog('info', `Login normalizado: "${u.login}" -> "${norm}"`);
    } catch (e) {
      registrarLog('warn', `AVISO: não foi possível normalizar o login "${u.login}" para "${norm}" (provável colisão). Mantido como está; corrija manualmente.`);
    }
  }
}
normalizarLoginsExistentes();
// Catálogo v2: coluna de opções do produto (Gin/Whisky/Vodka/Caipira).
try { db.exec('ALTER TABLE produtos ADD COLUMN opcoes TEXT'); } catch { /* já existe */ }

// FASE 2: migração para centavos inteiros. Bancos antigos (v1.x) têm
// preco/precoUnit/desconto/totalFinal em REAIS (REAL). Aqui as colunas
// novas são criadas, preenchidas com ROUND(valor*100) — nenhum total
// muda — e as colunas antigas são removidas. Idempotente: rodar de
// novo num banco já migrado não faz nada.
function colunasDe(tabela) {
  return db.prepare(`PRAGMA table_info(${tabela})`).all().map(c => c.name);
}
function garantirColuna(tabela, coluna, definicao) {
  if (!colunasDe(tabela).includes(coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
}
function migrarParaCentavos() {
  garantirColuna('produtos', 'precoCentavos', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('produtos', 'precoCustoCentavos', 'INTEGER');
  garantirColuna('comandas', 'descontoCentavos', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('comandas', 'totalFinalCentavos', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('comandas', 'taxaServicoCentavos', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('comandas', 'taxaServicoPercentual', 'REAL');
  garantirColuna('comandas', 'clienteId', 'INTEGER');
  garantirColuna('itens', 'precoUnitCentavos', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('itens', 'pago', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna('itens', 'pagamentoId', 'INTEGER');
  const conversoes = [
    ['produtos', 'preco', 'precoCentavos'],
    ['comandas', 'desconto', 'descontoCentavos'],
    ['comandas', 'totalFinal', 'totalFinalCentavos'],
    ['itens', 'precoUnit', 'precoUnitCentavos'],
  ];
  let migrou = false;
  for (const [tabela, antiga, nova] of conversoes) {
    if (colunasDe(tabela).includes(antiga)) {
      db.exec(`UPDATE ${tabela} SET ${nova}=CAST(ROUND(COALESCE(${antiga},0)*100) AS INTEGER)`);
      try { db.exec(`ALTER TABLE ${tabela} DROP COLUMN ${antiga}`); } catch (e) {
        registrarLog('warn', `AVISO: coluna antiga ${tabela}.${antiga} não pôde ser removida (${e.message}); valores já convertidos para ${nova}.`);
      }
      migrou = true;
    }
  }
  if (migrou) registrarLog('info', 'Banco migrado para centavos inteiros (ROUND(valor*100), totais preservados).');
}
migrarParaCentavos();

// ---------------- FASE 4: migração multi-estabelecimento ----------------
// Banco pré-multi (v1.x): ganha estabelecimento_id em TODAS as tabelas
// de dados, a tabela estabelecimentos e a config com chave composta
// (estabelecimento_id, chave). Se já havia dados, nasce o
// estabelecimento 1 (nome vindo do nomeBar configurado, SEM trial —
// o dono atual nunca é trancado para fora) e TODOS os dados existentes
// são atribuídos a ele, sem perder nada. Banco novo e vazio NÃO ganha
// estabelecimento aqui: quem cria é o setup (onboarding) ou o
// super-admin. Idempotente: rodar de novo não faz nada.
const TABELAS_DADOS = ['produtos', 'comandas', 'itens', 'historico', 'usuarios',
  'sessoes', 'clientes', 'pagamentos', 'fiado_baixas', 'backups', 'lancamentos_idempotentes',
  'preferencias_produto'];
for (const tabela of TABELAS_DADOS) garantirColuna(tabela, 'estabelecimento_id', 'INTEGER');
garantirColuna('comandas', 'demonstracao', 'INTEGER NOT NULL DEFAULT 0');
garantirColuna('comandas', 'nfce_status', 'TEXT');
garantirColuna('comandas', 'nfce_chave', 'TEXT');
garantirColuna('comandas', 'nfce_protocolo', 'TEXT');
garantirColuna('comandas', 'nfce_url', 'TEXT');
garantirColuna('comandas', 'nfce_erro', 'TEXT');
garantirColuna('comandas', 'nfce_emitida_em', 'TEXT');
garantirColuna('clientes', 'demonstracao', 'INTEGER NOT NULL DEFAULT 0');
garantirColuna('clientes', 'cpf', 'TEXT');
// v3: rodada nos itens e tenant de demonstração com expiração.
garantirColuna('itens', 'rodada_id', 'TEXT');
// v3.1.0: flag de baixa de estoque NO ITEM (trocar a categoria do
// produto depois não cria nem some estoque no cancelamento), data do
// cancelamento (relatório por período) e grupo do pagamento (taxa/
// desconto de parciais idênticos no mesmo segundo somam certo).
garantirColuna('itens', 'baixou_estoque', 'INTEGER');
garantirColuna('itens', 'cancelado_em', 'TEXT');
garantirColuna('pagamentos', 'grupo_id', 'TEXT');
garantirColuna('comandas', 'nfce_tentativa_em', 'TEXT');
db.exec(`UPDATE itens SET baixou_estoque = CASE WHEN EXISTS (
    SELECT 1 FROM produtos p WHERE p.id=itens.produto_id
      AND p.categoria IN ('QUARTO','SERVICO')) THEN 0 ELSE 1 END
  WHERE baixou_estoque IS NULL`);
garantirColuna('estabelecimentos', 'demo', 'INTEGER NOT NULL DEFAULT 0');
garantirColuna('estabelecimentos', 'demo_expira_em', 'TEXT');
// config antiga (chave PRIMARY KEY) -> chave composta por estabelecimento.
if (!colunasDe('config').includes('estabelecimento_id')) {
  db.transaction(() => {
    db.exec(`CREATE TABLE config_nova (
      estabelecimento_id INTEGER NOT NULL, chave TEXT NOT NULL, valor TEXT,
      PRIMARY KEY (estabelecimento_id, chave))`);
    db.exec('INSERT INTO config_nova (estabelecimento_id, chave, valor) SELECT 1, chave, valor FROM config');
    db.exec('DROP TABLE config');
    db.exec('ALTER TABLE config_nova RENAME TO config');
  })();
  registrarLog('info', 'Config migrada para chave composta (estabelecimento_id, chave).');
}
function migrarMultiEstabelecimento() {
  const qtdEstab = db.prepare('SELECT count(*) c FROM estabelecimentos').get().c;
  if (qtdEstab === 0) {
    const temDados = ['usuarios', 'produtos', 'comandas', 'clientes', 'config']
      .some(t => db.prepare(`SELECT count(*) c FROM ${t}`).get().c > 0);
    if (!temDados) return; // banco novo: setup/super-admin cria o 1º bar
    const nomeCfg = db.prepare("SELECT valor FROM config WHERE chave='nomeBar'").get();
    const nome = (nomeCfg && nomeCfg.valor) || 'NOX AUREA';
    const r = db.prepare(`INSERT INTO estabelecimentos
      (nome, slug, criado_em, trial_ate, ativo, plano) VALUES (?,?,?,NULL,1,'principal')`)
      .run(nome, slugDe(nome), agora());
    const id = Number(r.lastInsertRowid);
    db.transaction(() => {
      for (const tabela of TABELAS_DADOS)
        db.prepare(`UPDATE ${tabela} SET estabelecimento_id=? WHERE estabelecimento_id IS NULL`).run(id);
      db.prepare('UPDATE config SET estabelecimento_id=?').run(id);
      // Sessões antigas ganham o estabelecimento do dono da sessão.
      db.prepare(`UPDATE sessoes SET estabelecimento_id=
        (SELECT estabelecimento_id FROM usuarios WHERE usuarios.id=sessoes.usuario_id)
        WHERE estabelecimento_id IS NULL`).run();
    })();
    registrarLog('info', `Banco migrado p/ multi-estabelecimento: dados existentes atribuídos ao estabelecimento ${id} (${nome}), sem trial.`);
    return;
  }
  // Defensivo: linha órfã sem estabelecimento (não deveria existir)
  // vai para o primeiro estabelecimento, nunca fica visível p/ todos.
  const primeiro = db.prepare('SELECT MIN(id) id FROM estabelecimentos').get().id;
  for (const tabela of TABELAS_DADOS)
    db.prepare(`UPDATE ${tabela} SET estabelecimento_id=? WHERE estabelecimento_id IS NULL`).run(primeiro);
}
migrarMultiEstabelecimento();
migrarLancadoPorParaLogin();

}
// Migrações numeradas, em ordem crescente. Cada uma roda UMA vez por
// banco, dentro de transação, e fica registrada em schema_migracoes.
const MIGRACOES = [
  { versao: 1, nome: 'baseline-v3.1.1', aplicar: migracaoBaseline },
];
function inicializarBanco() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migracoes (
    versao INTEGER PRIMARY KEY, nome TEXT NOT NULL, aplicada_em TEXT NOT NULL)`);
  const aplicadas = new Set(db.prepare('SELECT versao FROM schema_migracoes').all().map(r => r.versao));
  for (const m of MIGRACOES) {
    if (aplicadas.has(m.versao)) continue;
    db.transaction(() => {
      m.aplicar();
      db.prepare('INSERT INTO schema_migracoes (versao, nome, aplicada_em) VALUES (?,?,?)')
        .run(m.versao, m.nome, agora());
    })();
    registrarLog('info', `Migração de schema aplicada: v${m.versao} (${m.nome}).`);
  }
}
const versaoSchemaAtual = () =>
  db.prepare('SELECT COALESCE(MAX(versao),0) v FROM schema_migracoes').get().v;
return { inicializarBanco, versaoSchemaAtual, MIGRACOES };
};
