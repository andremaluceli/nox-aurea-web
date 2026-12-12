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
// comandas fechadas (sem taxa e sem desconto, sem rateio do total final)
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
// FASE 1 — fundação profissional (segurança e robustez, 11/12/2026):
// login normalizado (minúsculas, sem espaço — "Admin" entra como
// "admin"), bloqueio de 15 min após 3 senhas erradas (desbloqueia
// sozinho), código de recuperação do admin mostrado UMA vez no setup
// (só o hash fica no banco), sessões expiram em 12h, senha do admin
// com mín. 8 caracteres (demais perfis mín. 4, velocidade no bar),
// headers de segurança, throttle de login por IP, GET /api/health e
// erros sempre em JSON {erro} sem stack trace pro cliente.
// FASE 2 — operação de bar (v1.2.0, 11/12/2026): dinheiro em CENTAVOS
// inteiros ponta a ponta (banco/API/frontend; migração automática de
// bancos antigos com ROUND(valor*100) e remoção das colunas em reais),
// configurações da casa, fechamento com pagamento misto/divisão/
// pagamento parcial por itens, clientes e fiado com limite e baixas,
// custo/margem/inventário em lote, dashboard, exportação CSV, mapa de
// comandas, impressão térmica 80mm pelo navegador, backup registrado
// com alerta, auditoria filtrada e cardápio público sem dados internos.
// FASE 3 — resiliência/offline (v1.3.0, 11/12/2026): lançamento de item
// com chave de idempotência gerada no aparelho (fila offline no PWA:
// sem rede o lançamento fica guardado no celular e é enviado ao
// reconectar, sem duplicar item nem baixar estoque duas vezes — ver
// tabela lancamentos_idempotentes e public/fila-offline.js) e botão
// para o admin logado gerar um novo código de recuperação (exige a
// senha atual; o código anterior morre na hora).
// FASE 4 — vendável/multi-estabelecimento (v2.0.0, 11/12/2026): vários
// bares no mesmo servidor com ISOLAMENTO TOTAL. Toda tabela de dados
// tem estabelecimento_id e TODA consulta filtra pelo estabelecimento
// do usuário autenticado (ID de outro bar = 404, sem vazar existência).
// O login continua ÚNICO GLOBAL (é ele que resolve o estabelecimento).
// IDs (produto, comanda, cliente...) são únicos globais — a numeração
// de comanda NÃO reinicia por bar. Super-admin por SUPER_ADMIN_TOKEN
// provisiona bares com trial; vencido/desativado bloqueia o login sem
// apagar dados. Onboarding na primeira abertura, termos/privacidade
// (LGPD) com aceite registrado, exportação completa, exclusão do
// estabelecimento e estrutura de NFC-e desativada sem credenciais
// (falha de emissão nunca impede o fechamento). Ver MANUAL.md/VENDA.md.
// v3.1.0 — refinamento "noite dourada" (12/12/2026): identidade visual
// tinta/dourado/serifa no app, páginas públicas e PWA (ícones PNG), e
// auditoria completa de bugs (frontend + backend) com correções e
// testes de regressão — destaques: cancelar item de comanda fechada
// bloqueado, demo não cria usuários nem configura NFC-e, trust proxy
// só com NOX_TRUST_PROXY=1, comissão só pelo login (nome igual ao login
// de outro não credita), relatórios/dashboard/comissão no fuso local
// (NOX_FUSO_HORAS, padrão -3), quantidade inteira com teto, opção da
// mistura preservada em transferência/junção, estoque devolvido pela
// flag do item, CSV sem injeção de fórmula, sessões encerradas ao
// redefinir senha, NFC-e com trava anti dupla emissão e URL só https
// pública, portaria sem valores de fechadas, idempotência confere
// comanda/produto. Regras de negócio preservadas.
// v3.0.1 — correção de layout no celular (11/12/2026, print do dono):
// painel de confirmação cortado (animação apagava o translateX(-50%)),
// auditoria anti-overflow em todas as telas/páginas públicas e nome do
// responsável (não o login) nas respostas de comanda/recibo/ticket.
// v3.0.0 — versão final de mercado (11/12/2026): atalhos do garçom
// (favoritos, recentes e última mistura por usuário, tabela
// preferencias_produto), rodada (itens.rodada_id + repetir a última
// rodada com idempotência), desfazer lançamento em até 30s pelo autor,
// demonstração um-clique isolada (tenant demo que expira em 2h e é
// apagado), página pública de vendas /conheca, ajuda por perfil
// (/ajuda e /api/ajuda) e série diária de 7 dias no dashboard. Todas
// as regras da v2 (perfis, comissão, preço/mistura em transferência e
// junção, centavos, offline idempotente, isolamento) preservadas.
// ============================================================================
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VERSAO = '3.1.1';
const INICIO = Date.now(); // para o uptime do /api/health
const PORT = process.env.PORT || 3000;
let DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'nox-aurea.db');
const TAXA_SERVICO_PADRAO_PERCENTUAL = 10; // default; o valor vigente vem das configurações da casa
const ITERACOES = 120000; // PBKDF2 — igual ao Java (Seguranca.java)
const BLOQUEIO_MINUTOS = 15; // 3 senhas erradas -> bloqueia por 15 min
const SESSAO_HORAS = 12; // token de sessão vale 12h
const SENHA_MIN_ADMIN = 8;
const SENHA_MIN_OUTROS = 8; // v3.1.1: funcionário também mín. 8 (senhas antigas seguem valendo)
const LOGIN_FALHAS_MAX_IP = 30; // throttle por IP (bar compartilha Wi-Fi/NAT)
const LOGIN_JANELA_IP_MS = 10 * 60 * 1000;
const RECUPERACAO_MAX_ERROS = 3; // códigos errados -> recuperação bloqueada 1h
const RECUPERACAO_BLOQUEIO_MS = 60 * 60 * 1000;
const TERMOS_VERSAO = '1.0'; // versão dos Termos/Privacidade aceita no setup
const TRIAL_DIAS_PADRAO = 14; // provisionamento pelo super-admin
// v3: demonstração um-clique — tenant isolado que expira e é apagado.
// Limites anti-abuso ajustáveis por ambiente (testes usam valores baixos).
const DEMO_HORAS = 2;
const DEMO_MAX_ATIVAS = Math.max(1, parseInt(process.env.NOX_DEMO_MAX_ATIVAS || '30', 10) || 30);
const DEMO_MAX_POR_IP = Math.max(1, parseInt(process.env.NOX_DEMO_MAX_POR_IP || '5', 10) || 5);
const DEMO_ENTRAR_MAX_POR_IP = Math.max(1, parseInt(process.env.NOX_DEMO_ENTRAR_MAX_POR_IP || '30', 10) || 30);
const DEMO_JANELA_IP_MS = 60 * 60 * 1000; // janela de 1h por IP
const DESFAZER_JANELA_MS = 30 * 1000; // desfazer lançamento: até 30s
// Super-admin (dono do sistema): segredo longo em variável de ambiente.
// Sem a variável (ou curta demais), as rotas /api/super/* respondem 404
// como se não existissem. O token NUNCA aparece em log nem em resposta.
const SUPER_ADMIN_TOKEN = process.env.SUPER_ADMIN_TOKEN || '';
const SUPER_ADMIN_ATIVO = SUPER_ADMIN_TOKEN.length >= 16;
if (SUPER_ADMIN_TOKEN && !SUPER_ADMIN_ATIVO)
  console.warn('[NOX AUREA] SUPER_ADMIN_TOKEN definido mas curto demais (mín. 16 caracteres): rotas /api/super/* desativadas.');
// Contexto do estabelecimento da requisição (AsyncLocalStorage): o auth
// grava o estabelecimento do usuário e os helpers de config/histórico/
// caixa leem daqui. As consultas SQL filtram estabelecimento_id de
// forma EXPLÍCITA em cada endpoint — o contexto é só p/ os helpers.
const { AsyncLocalStorage } = require('async_hooks');
const contextoEstab = new AsyncLocalStorage();
const estabAtual = () => contextoEstab.getStore()?.estabelecimentoId ?? null;
const comEstabelecimento = (id, fn) => contextoEstab.run({ estabelecimentoId: id }, fn);
const agora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
// v3.1.0: os instantes são gravados em UTC, mas dia/mês de relatório,
// dashboard e comissão são os do RELÓGIO DO BAR (padrão America/
// Sao_Paulo = UTC-3, sem horário de verão desde 2019). Antes, venda
// das 21h-23h59 de Curitiba caía no dia/mês seguinte. Ajustável por
// NOX_FUSO_HORAS (inteiro de -12 a 14) p/ bar em outro fuso.
const FUSO_HORAS = (() => {
  const v = parseInt(process.env.NOX_FUSO_HORAS ?? '-3', 10);
  return Number.isInteger(v) && v >= -12 && v <= 14 ? v : -3;
})();
const FUSO_SQL = `${FUSO_HORAS >= 0 ? '+' : ''}${FUSO_HORAS} hours`; // p/ datetime(x, ?)
const dataLocalDe = (dataHoraUtc) => {
  const t = new Date(String(dataHoraUtc || '').replace(' ', 'T') + 'Z').getTime();
  if (!t) return '';
  return new Date(t + FUSO_HORAS * 3600000).toISOString().slice(0, 10);
};
const hojeLocal = () => dataLocalDe(agora());
const mesLocalAtual = () => hojeLocal().slice(0, 7);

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
// v3.1.1 confiabilidade: WAL (leitura não trava escrita, backup
// consistente com o app rodando), espera em vez de "database is
// locked" sob concorrência e fsync completo (dinheiro não se perde
// num desligamento). journal_mode devolve o modo efetivo.
const JOURNAL_MODE = db.pragma('journal_mode = WAL', { simple: true });
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = FULL');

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
const normalizarLogin = (login) => String(login || '').trim().toLowerCase();
const loginValido = (login) => /^[a-z0-9._-]{1,30}$/.test(login);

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
      console.log(`[NOX AUREA] Login normalizado: "${u.login}" -> "${norm}"`);
    } catch (e) {
      console.warn(`[NOX AUREA] AVISO: não foi possível normalizar o login "${u.login}" para "${norm}" (provável colisão). Mantido como está; corrija manualmente.`);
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
        console.warn(`[NOX AUREA] AVISO: coluna antiga ${tabela}.${antiga} não pôde ser removida (${e.message}); valores já convertidos para ${nova}.`);
      }
      migrou = true;
    }
  }
  if (migrou) console.log('[NOX AUREA] Banco migrado para centavos inteiros (ROUND(valor*100), totais preservados).');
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
  console.log('[NOX AUREA] Config migrada para chave composta (estabelecimento_id, chave).');
}
// Slug do cardápio público: nome sem acento/espaço, único (sufixo -2, -3...).
function slugDe(nome, ignorarId = null) {
  const base = String(nome || 'bar').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'bar';
  let slug = base, n = 2;
  while (db.prepare('SELECT id FROM estabelecimentos WHERE slug=? AND id IS NOT ?').get(slug, ignorarId))
    slug = `${base}-${n++}`;
  return slug;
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
    console.log(`[NOX AUREA] Banco migrado p/ multi-estabelecimento: dados existentes atribuídos ao estabelecimento ${id} (${nome}), sem trial.`);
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

// Config POR ESTABELECIMENTO. Sem estabelecimento no contexto (ex.:
// boot, super-admin), getConfig devolve null e setConfig não grava —
// quem precisa passa o id explicitamente.
const getConfig = (chave, estabelecimentoId = estabAtual()) => {
  if (!estabelecimentoId) return null;
  const r = db.prepare('SELECT valor FROM config WHERE estabelecimento_id=? AND chave=?')
    .get(estabelecimentoId, chave);
  return r ? r.valor : null;
};
const setConfig = (chave, valor, estabelecimentoId = estabAtual()) => {
  if (!estabelecimentoId) throw new Error('setConfig sem estabelecimento no contexto: ' + chave);
  db.prepare(`INSERT INTO config (estabelecimento_id, chave, valor) VALUES (?, ?, ?)
    ON CONFLICT(estabelecimento_id, chave) DO UPDATE SET valor=excluded.valor`)
    .run(estabelecimentoId, chave, valor);
};
// Defaults da casa de UM estabelecimento (só preenche o que falta).
// Inclui a conversão antiga totalCaixa (reais) -> totalCaixaCentavos.
function garantirConfigPadrao(estabelecimentoId, nomeBar) {
  const get = (chave) => getConfig(chave, estabelecimentoId);
  const set = (chave, valor) => setConfig(chave, valor, estabelecimentoId);
  if (get('taxaComissao') === null) set('taxaComissao', '6.0');
  if (get('totalCaixaCentavos') === null) {
    const antigo = get('totalCaixa');
    set('totalCaixaCentavos', String(antigo === null ? 0 : Math.round((parseFloat(antigo) || 0) * 100)));
  }
  if (get('totalCaixa') !== null)
    db.prepare("DELETE FROM config WHERE estabelecimento_id=? AND chave='totalCaixa'").run(estabelecimentoId);
  if (get('nomeBar') === null) set('nomeBar', nomeBar || 'NOX AUREA');
  if (get('taxaServicoPadraoPercentual') === null) set('taxaServicoPadraoPercentual', String(TAXA_SERVICO_PADRAO_PERCENTUAL));
  if (get('comissaoPadraoPercentual') === null) set('comissaoPadraoPercentual', get('taxaComissao') || '6.0');
  if (get('textoRecibo') === null) set('textoRecibo', 'Obrigado pela preferência!');
  if (get('imprimirAutomaticoAoFechar') === null) set('imprimirAutomaticoAoFechar', '0');
}
for (const e of db.prepare('SELECT id, nome FROM estabelecimentos').all())
  garantirConfigPadrao(e.id, e.nome);

// Histórico/auditoria POR ESTABELECIMENTO.
const registrar = (texto, estabelecimentoId = estabAtual()) =>
  db.prepare('INSERT INTO historico (data, texto, estabelecimento_id) VALUES (?,?,?)')
    .run(agora(), texto, estabelecimentoId);
// Estabelecimento utilizável? Desativado ou trial vencido bloqueia o
// login (sem apagar dado nenhum); trial_ate NULL = sem vencimento.
function demoExpirada(e) {
  return !!(e && e.demo && e.demo_expira_em
    && new Date(e.demo_expira_em).getTime() <= Date.now());
}
function estadoEstabelecimento(e) {
  if (!e) return 'inexistente';
  if (demoExpirada(e)) return 'demo_expirada';
  if (!e.ativo) return 'desativado';
  if (e.trial_ate && new Date(e.trial_ate).getTime() < Date.now()) return 'trial_vencido';
  return 'ativo';
}
const mensagemBloqueioEstab = (estado) => estado === 'trial_vencido'
  ? 'Período de teste encerrado — fale com o suporte.'
  : estado === 'demo_expirada'
    ? 'Demonstração expirada. Crie uma nova demonstração para continuar testando.'
    : 'Estabelecimento desativado — fale com o suporte.';
const estabelecimentoPorId = (id) => db.prepare('SELECT * FROM estabelecimentos WHERE id=?').get(id);
function estabelecimentoPublico(e) {
  if (!e) return null;
  return {
    id: e.id, nome: e.nome, slug: e.slug, criadoEm: e.criado_em,
    trialAte: e.trial_ate, ativo: !!e.ativo, plano: e.plano,
    estado: estadoEstabelecimento(e),
    termosAceitoEm: e.termos_aceito_em, termosVersao: e.termos_versao,
    cardapioPath: '/cardapio/' + e.slug,
    demo: !!e.demo, demoExpiraEm: e.demo_expira_em || null,
  };
}
// Apaga um estabelecimento INTEIRO e só ele (super-admin LGPD e
// limpeza de demonstração expirada compartilham este caminho).
function apagarEstabelecimentoCompleto(id) {
  db.transaction(() => {
    db.prepare('DELETE FROM sessoes WHERE estabelecimento_id=? OR usuario_id IN (SELECT id FROM usuarios WHERE estabelecimento_id=?)').run(id, id);
    for (const tabela of ['preferencias_produto', 'lancamentos_idempotentes', 'fiado_baixas',
      'pagamentos', 'itens', 'comandas', 'clientes', 'produtos', 'historico', 'backups', 'usuarios'])
      db.prepare(`DELETE FROM ${tabela} WHERE estabelecimento_id=?`).run(id);
    db.prepare('DELETE FROM config WHERE estabelecimento_id=?').run(id);
    db.prepare('DELETE FROM estabelecimentos WHERE id=?').run(id);
  })();
}
// Limpeza preguiçosa: demonstrações vencidas são apagadas ao criar/
// entrar numa demo, no login e no auth. excetoSlug preserva a demo
// alvo do /api/demo/entrar para ela responder 410 (e não 404).
function limparDemosExpiradas(excetoSlug = null) {
  const vencidas = db.prepare(
    "SELECT id, slug FROM estabelecimentos WHERE demo=1 AND demo_expira_em IS NOT NULL AND demo_expira_em<=?")
    .all(new Date().toISOString());
  let apagadas = 0;
  for (const d of vencidas) {
    if (excetoSlug && d.slug === excetoSlug) continue;
    apagarEstabelecimentoCompleto(d.id);
    apagadas++;
  }
  return apagadas;
}

// ---- Dinheiro em centavos (FASE 2) ----
// Toda a API fala centavos inteiros (sufixo Centavos). Reais só
// aparecem formatados em texto (histórico, CSV, recibo).
const fmtCentavos = (c) => {
  const v = Math.round(Number(c || 0));
  const sinal = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sinal + 'R$ ' + inteiro + ',' + String(abs % 100).padStart(2, '0');
};
const centavosDeReais = (v) => Math.round((Number(v) || 0) * 100);
const percentualEmCentavos = (baseCentavos, percentual) => Math.round(baseCentavos * percentual / 100);
const CENTAVOS_MAX = 10000000000; // R$ 100 milhões: teto anti-overflow
const ehCentavosValido = (v, { permitirZero = true } = {}) =>
  Number.isInteger(v) && v <= CENTAVOS_MAX && (permitirZero ? v >= 0 : v > 0);
const taxaComissaoValida = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
const taxaDoUsuario = (u) => taxaComissaoValida(u?.taxaComissao)
  ? u.taxaComissao : configCasa().comissaoPadraoPercentual;
// v3.0.1: teto generoso p/ texto que vira tela (nome/obs/motivo sem
// limite viravam token gigante e cortavam o layout no celular).
// Dado legado maior continua exibido com defesa no CSS do frontend.
const textoCurto = (v, max) => v === undefined || v === null
  || (typeof v === 'string' && v.length <= max);
function erroHttp(status, mensagem) { const e = new Error(mensagem); e.status = status; return e; }
// Configurações vigentes da casa (defaults seguros se algo faltar).
function configCasa(estabelecimentoId = estabAtual()) {
  const taxa = parseFloat(getConfig('taxaServicoPadraoPercentual', estabelecimentoId));
  const comissao = parseFloat(getConfig('comissaoPadraoPercentual', estabelecimentoId));
  return {
    nomeBar: getConfig('nomeBar', estabelecimentoId) || 'NOX AUREA',
    taxaServicoPadraoPercentual: Number.isFinite(taxa) ? taxa : TAXA_SERVICO_PADRAO_PERCENTUAL,
    comissaoPadraoPercentual: Number.isFinite(comissao) ? comissao : 6,
    textoRecibo: getConfig('textoRecibo', estabelecimentoId) || '',
    imprimirAutomaticoAoFechar: getConfig('imprimirAutomaticoAoFechar', estabelecimentoId) === '1',
  };
}
const FORMAS_PAGAMENTO = ['DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'FIADO'];
// Período yyyy-MM-dd validado (de/ate opcionais). Lança erroHttp 400.
function validarPeriodo(de, ate) {
  const okData = (d) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const [a, m, dia] = d.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1, dia)); // 2026-02-30 rola p/ março: rejeita
    return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === dia;
  };
  if (de && !okData(de)) throw erroHttp(400, 'Data inicial inválida: use o formato AAAA-MM-DD.');
  if (ate && !okData(ate)) throw erroHttp(400, 'Data final inválida: use o formato AAAA-MM-DD.');
  if (de && ate && de > ate) throw erroHttp(400, 'Período inválido: a data inicial é depois da final.');
  return { de: de || null, ate: ate || null };
}
const noPeriodo = (dataHora, de, ate) => {
  const dia = dataLocalDe(dataHora); // dia do relógio do bar, não UTC
  if (!dia) return false;
  if (de && dia < de) return false;
  if (ate && dia > ate) return false;
  return true;
};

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
const semearCatalogo = (estabelecimentoId) => {
  const ins = db.prepare(`INSERT INTO produtos
    (nome, categoria, precoCentavos, estoque, estoqueMinimo, opcoes, ativo, estabelecimento_id)
    VALUES (?,?,?,?,?,?,1,?)`);
  // PRODUTOS_INICIAIS guarda os preços do dono em reais (legível);
  // no banco eles entram convertidos para centavos inteiros.
  for (const [nome, categoria, precoReais, estoque, estoqueMinimo, opcoes] of PRODUTOS_INICIAIS)
    ins.run(nome, categoria, centavosDeReais(precoReais), estoque, estoqueMinimo, opcoes, estabelecimentoId);
  setConfig('catalogoVersao', '2', estabelecimentoId);
};
// Boot: só o estabelecimento LEGADO (migrado, sem catalogoVersao na
// config) passa pela semeadura/migração v1->v2 de antes. Bar novo
// criado pelo setup/super-admin já nasce com catalogoVersao='2'
// (mesmo escolhendo começar vazio) e nunca é re-semeado no boot.
for (const e of db.prepare('SELECT id FROM estabelecimentos').all()) {
  if (getConfig('catalogoVersao', e.id) === '2') continue;
  const qtdProdutos = db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(e.id).c;
  const qtdComandas = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(e.id).c;
  if (qtdProdutos === 0) {
    semearCatalogo(e.id);
  } else if (qtdComandas === 0) {
    // Migração idempotente do catálogo v1 -> v2: só substitui o catálogo
    // se NÃO houver nenhuma comanda. Com comandas, o catálogo antigo é
    // mantido e o admin migra manualmente (ver README).
    db.prepare('DELETE FROM produtos WHERE estabelecimento_id=?').run(e.id);
    semearCatalogo(e.id);
    registrar('Catálogo migrado para a versão 2: 52 produtos (preços novos do dono).', e.id);
    console.log('Catálogo atualizado para a versão 2: 52 produtos.');
  } else {
    console.log('AVISO: catálogo antigo mantido — há comandas no banco. Migração manual necessária (ver README).');
  }
}
// Cria um estabelecimento completo (config padrão + catálogo opcional).
// Quem chama cria o admin e o código de recuperação em seguida.
function criarEstabelecimento({ nome, trialDias, plano, cardapioInicial, slug, demo, demoExpiraEm }) {
  const trialAte = trialDias === null || trialDias === undefined || trialDias === 0
    ? null : new Date(Date.now() + trialDias * 86400000).toISOString();
  const r = db.prepare(`INSERT INTO estabelecimentos
    (nome, slug, criado_em, trial_ate, ativo, plano, demo, demo_expira_em) VALUES (?,?,?,?,1,?,?,?)`)
    .run(nome, slug || slugDe(nome), agora(), trialAte, plano || (trialAte ? 'trial' : 'principal'),
      demo ? 1 : 0, demoExpiraEm || null);
  const id = Number(r.lastInsertRowid);
  garantirConfigPadrao(id, nome);
  setConfig('nomeBar', nome, id);
  if (cardapioInicial === 'vazio') setConfig('catalogoVersao', '2', id);
  else semearCatalogo(id);
  return estabelecimentoPorId(id);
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
// (FASE 2) dinheiro não é mais double: centavos inteiros em tudo — ver fmtCentavos/percentualEmCentavos.

// Política de senha (FASE 1): admin mín. 8; demais perfis mín. 4
// (velocidade no bar — garçom digita a senha toda hora no turno).
const senhaMinima = (perfil) => perfil === 'ADMINISTRADOR' ? SENHA_MIN_ADMIN : SENHA_MIN_OUTROS;
const senhaValida = (senha, perfil) => typeof senha === 'string' && senha.length >= senhaMinima(perfil);

// Bloqueio com prazo: bloqueado_ate no futuro = conta bloqueada.
// bloqueado=1 sem bloqueado_ate é bloqueio antigo (antes da FASE 1):
// só o admin desbloqueia, como era.
const minutosRestantes = (ateIso) => Math.max(1, Math.ceil((new Date(ateIso).getTime() - Date.now()) / 60000));
function estaBloqueado(u) {
  if (u.bloqueado_ate) return new Date(u.bloqueado_ate).getTime() > Date.now();
  return !!u.bloqueado;
}
// Se o prazo do bloqueio já passou, limpa o bloqueio e as tentativas
// (desbloqueio automático). Devolve true se desbloqueou agora.
function desbloquearSeExpirou(u) {
  if (u.bloqueado_ate && new Date(u.bloqueado_ate).getTime() <= Date.now()) {
    db.prepare('UPDATE usuarios SET bloqueado=0, bloqueado_ate=NULL, tentativas=0 WHERE id=?').run(u.id);
    u.bloqueado = 0; u.bloqueado_ate = null; u.tentativas = 0;
    return true;
  }
  return false;
}

// Código de recuperação do admin: XXXX-XXXX-XXXX, alfabeto sem
// caracteres ambíguos (sem I, L, O, 0, 1 — não confunde ao anotar).
// O código em texto puro aparece UMA vez (setup/recuperação); no
// banco fica só hash PBKDF2 + salt na tabela config.
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 31 símbolos
function gerarCodigoRecuperacao() {
  let s = '';
  while (s.length < 12) {
    for (const b of crypto.randomBytes(24)) {
      if (b < 248 && s.length < 12) s += ALFABETO_CODIGO[b % ALFABETO_CODIGO.length]; // 248 = 31*8, sem viés
    }
  }
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
// Aceita o código com ou sem hífens/espaços, maiúsculas ou minúsculas.
const normalizarCodigo = (codigo) => String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function salvarCodigoRecuperacao(estabelecimentoId = estabAtual()) {
  const codigo = gerarCodigoRecuperacao();
  const { salt, hash } = criarHash(normalizarCodigo(codigo));
  setConfig('recuperacaoHash', hash, estabelecimentoId);
  setConfig('recuperacaoSalt', salt, estabelecimentoId);
  setConfig('recuperacaoTentativas', '0', estabelecimentoId);
  setConfig('recuperacaoBloqueadaAte', '', estabelecimentoId);
  return codigo;
}

function publico(u) {
  if (!u) return null;
  return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, ativo: !!u.ativo, taxaComissao: u.taxaComissao, bloqueado: estaBloqueado(u), trocarSenha: !!u.trocarSenha, estabelecimentoId: u.estabelecimento_id };
}

// ---------------- App / auth ----------------
const app = express();
// Só confia em X-Forwarded-For quando o deploy está atrás de UM proxy
// conhecido (Render: NOX_TRUST_PROXY=1 no render.yaml; Oracle: Caddy
// local, no unit do systemd). Sem isso, qualquer um forjaria o IP e
// anularia throttle de login e limite da demonstração.
// RENDER=true é definido pela própria plataforma (proxy de 1 salto).
if (process.env.NOX_TRUST_PROXY === '1' || process.env.RENDER === 'true')
  app.set('trust proxy', 1);
app.disable('x-powered-by');
// Headers de segurança em toda resposta (API e páginas).
// v3.1.1 CSP: o frontend ainda usa <script> inline e onclick=, então
// script-src precisa de 'unsafe-inline' por enquanto — mas todo o
// resto já fica fechado: nada carrega de fora (sem CDN/fonte/script
// externo), sem objetos/plugins, sem iframe de terceiros, formulário
// só p/ a própria origem e conexão só com a própria origem (um XSS
// não consegue exfiltrar p/ servidor do atacante). Plano p/ tirar o
// 'unsafe-inline': docs/PLANO-MODULARIZACAO.md (nonce + remover
// onclick). img data:/blob: = QR do cardápio e prévia de impressão.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
  next();
});
app.use(express.json({ limit: '10mb' })); // backup/restauração pode passar de 100kb
app.use(express.static(path.join(__dirname, 'public')));

// Throttle de login por IP: no máximo 30 falhas em 10 minutos por
// IP. Limite alto de propósito — o bar inteiro compartilha o mesmo
// Wi-Fi/NAT. v3.1.1: PERSISTIDO no banco (login_falhas_ip): restart
// do processo não zera mais a contagem de um ataque em andamento.
// O IP é o req.ip do Express — com trust proxy só atrás de proxy
// conhecido (regra acima), X-Forwarded-For forjado não fura.
function falhasRecentes(ip) {
  const corte = Date.now() - LOGIN_JANELA_IP_MS;
  db.prepare('DELETE FROM login_falhas_ip WHERE instante_ms<=?').run(corte);
  return db.prepare('SELECT instante_ms FROM login_falhas_ip WHERE ip=? AND instante_ms>?')
    .all(String(ip || ''), corte).map(r => r.instante_ms);
}
const loginThrottled = (ip) => falhasRecentes(ip).length >= LOGIN_FALHAS_MAX_IP;
function registrarFalhaLogin(ip) {
  db.prepare('INSERT INTO login_falhas_ip (ip, instante_ms) VALUES (?,?)')
    .run(String(ip || ''), Date.now());
}

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ erro: 'Não autenticado. Faça login.' });
  const s = db.prepare('SELECT * FROM sessoes WHERE token=?').get(token);
  if (!s) return res.status(401).json({ erro: 'Sessão inválida. Faça login novamente.' });
  // Sessão expira em 12h: token velho é rejeitado e apagado.
  const criadaEm = new Date(String(s.criado_em).replace(' ', 'T') + 'Z').getTime();
  if (!criadaEm || Date.now() - criadaEm > SESSAO_HORAS * 60 * 60 * 1000) {
    db.prepare('DELETE FROM sessoes WHERE token=?').run(token);
    return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
  }
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(s.usuario_id);
  if (u) desbloquearSeExpirou(u);
  if (!u || !u.ativo || estaBloqueado(u)) return res.status(401).json({ erro: 'Usuário inativo ou bloqueado.' });
  // FASE 4: a sessão vale só para o estabelecimento do usuário; bar
  // vencido/desativado bloqueia também quem já estava logado.
  if (s.estabelecimento_id && s.estabelecimento_id !== u.estabelecimento_id)
    return res.status(401).json({ erro: 'Sessão inválida. Faça login novamente.' });
  const estab = estabelecimentoPorId(u.estabelecimento_id);
  // v3: sessão de demonstração vencida não autentica e o tenant demo
  // é apagado na hora (limpeza preguiçosa também das outras demos).
  if (demoExpirada(estab)) {
    apagarEstabelecimentoCompleto(estab.id);
    limparDemosExpiradas();
    return res.status(401).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
  }
  limparDemosExpiradas();
  const estado = estadoEstabelecimento(estab);
  if (estado !== 'ativo')
    return res.status(403).json({ erro: mensagemBloqueioEstab(estado), codigo: 'ESTABELECIMENTO_INATIVO' });
  req.usuario = u;
  req.estabelecimento = estab;
  // Todo o restante da requisição roda com o estabelecimento no
  // contexto (config/histórico/caixa) — as consultas SQL também
  // filtram estabelecimento_id explicitamente em cada endpoint.
  return comEstabelecimento(u.estabelecimento_id, () => next());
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
// Health público (monitoramento): sem nenhum dado sensível.
app.get('/api/health', (req, res) => {
  const uptimeSegundos = Math.floor((Date.now() - INICIO) / 1000);
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, versao: VERSAO, uptimeSegundos, banco: 'ok' });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] /api/health: banco não respondeu:`, e.message);
    res.status(500).json({ ok: false, versao: VERSAO, uptimeSegundos, banco: 'erro' });
  }
});

// Usuários de demonstração NÃO contam: criar uma demo num servidor
// novo não pode bloquear a primeira abertura do dono de verdade.
const qtdUsuariosReais = () => db.prepare(`SELECT count(*) c FROM usuarios u
  JOIN estabelecimentos e ON e.id=u.estabelecimento_id WHERE COALESCE(e.demo,0)=0`).get().c;
app.get('/api/setup-needed', (req, res) => {
  res.json({ setupNeeded: qtdUsuariosReais() === 0 });
});

// Dados de demonstração (onboarding): cliente + comandas MARCADOS como
// demonstração (coluna demonstracao=1 e texto [DEMONSTRAÇÃO]), nunca
// misturados sem marca. Apagar devolve o estoque dos itens ativos e
// tira do caixa o pagamento da comanda fechada de exemplo.
function criarDadosDemonstracao(estabelecimentoId, loginAdmin) {
  const jaTem = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=? AND demonstracao=1')
    .get(estabelecimentoId).c;
  if (jaTem > 0) return { jaExistia: true };
  const produtos = db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? AND ativo=1 ORDER BY id LIMIT 2')
    .all(estabelecimentoId);
  const cl = db.prepare(`INSERT INTO clientes
    (nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, demonstracao)
    VALUES ('[DEMONSTRAÇÃO] Cliente exemplo', '', 20000, 1, ?, ?, 1)`)
    .run(agora(), estabelecimentoId);
  const clienteId = Number(cl.lastInsertRowid);
  const insComanda = db.prepare(`INSERT INTO comandas
    (tipo, cliente, responsavel, obs, abertura, status, descontoCentavos, formaPagamento,
     totalFinalCentavos, clienteId, estabelecimento_id, demonstracao)
    VALUES ('MESA', ?, ?, '[DEMONSTRAÇÃO] Pode apagar em Configurações.', ?, 'ABERTA', 0, '', 0, ?, ?, 1)`);
  const insItem = db.prepare(`INSERT INTO itens
    (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque)
    VALUES (?,?,1,?,'[DEMONSTRAÇÃO]','ATIVO',?,?,?,?)`);
  const aberta = insComanda.run('[DEMONSTRAÇÃO] Mesa exemplo', loginAdmin, agora(), clienteId, estabelecimentoId);
  let subtotalFechada = 0;
  for (const pr of produtos) {
    if (pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 0)
      db.prepare('UPDATE produtos SET estoque=estoque-1 WHERE id=?').run(pr.id);
    insItem.run(Number(aberta.lastInsertRowid), pr.id, pr.precoCentavos, loginAdmin, agora(), estabelecimentoId,
      pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 0 ? 1 : 0);
  }
  const fechada = insComanda.run('[DEMONSTRAÇÃO] Conta exemplo', loginAdmin, agora(), clienteId, estabelecimentoId);
  const numeroFechada = Number(fechada.lastInsertRowid);
  for (const pr of produtos) {
    if (pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 1)
      db.prepare('UPDATE produtos SET estoque=estoque-1 WHERE id=?').run(pr.id);
    insItem.run(numeroFechada, pr.id, pr.precoCentavos, loginAdmin, agora(), estabelecimentoId,
      pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 1 ? 1 : 0);
    subtotalFechada += pr.precoCentavos;
  }
  const taxa = percentualEmCentavos(subtotalFechada, configCasa(estabelecimentoId).taxaServicoPadraoPercentual);
  const total = subtotalFechada + taxa;
  if (total > 0) {
    db.prepare(`INSERT INTO pagamentos
      (comanda_numero, cliente_id, forma, valorCentavos, tipo, subtotalCentavos,
       taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id)
      VALUES (?,?, 'PIX', ?, 'FECHAMENTO', ?, ?, 0, ?, ?, ?)`)
      .run(numeroFechada, clienteId, total, subtotalFechada, taxa, loginAdmin, agora(), estabelecimentoId);
    setConfig('totalCaixaCentavos',
      String((parseInt(getConfig('totalCaixaCentavos', estabelecimentoId) || '0', 10) || 0) + total),
      estabelecimentoId);
  }
  db.prepare(`UPDATE comandas SET status='FECHADA', fechamento=?, formaPagamento='PIX',
    totalFinalCentavos=?, taxaServicoCentavos=? WHERE numero=?`)
    .run(agora(), total, taxa, numeroFechada);
  registrar('Dados de demonstração criados (cliente e comandas marcados [DEMONSTRAÇÃO]).', estabelecimentoId);
  return { jaExistia: false, clienteId };
}
function apagarDadosDemonstracao(estabelecimentoId) {
  const comandas = db.prepare('SELECT numero FROM comandas WHERE estabelecimento_id=? AND demonstracao=1')
    .all(estabelecimentoId).map(c => c.numero);
  const clientes = db.prepare('SELECT id FROM clientes WHERE estabelecimento_id=? AND demonstracao=1')
    .all(estabelecimentoId).map(c => c.id);
  if (!comandas.length && !clientes.length) return { comandas: 0, clientes: 0 };
  db.transaction(() => {
    // Devolve estoque dos itens ativos e tira do caixa o que a demo pagou.
    const itens = db.prepare(`SELECT i.*, p.categoria FROM itens i JOIN produtos p ON p.id=i.produto_id
      WHERE i.estabelecimento_id=? AND i.comanda_numero IN (${comandas.map(() => '?').join(',') || 'NULL'})
        AND i.status='ATIVO'`).all(estabelecimentoId, ...comandas);
    for (const i of itens)
      if (i.baixou_estoque === 1 || (i.baixou_estoque == null && i.categoria !== 'QUARTO' && i.categoria !== 'SERVICO'))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?')
          .run(i.qtd, i.produto_id, estabelecimentoId);
    const pagoDemo = comandas.length ? db.prepare(`SELECT COALESCE(SUM(valorCentavos),0) s FROM pagamentos
      WHERE estabelecimento_id=? AND forma<>'FIADO'
        AND comanda_numero IN (${comandas.map(() => '?').join(',')})`)
      .get(estabelecimentoId, ...comandas).s : 0;
    if (pagoDemo > 0)
      setConfig('totalCaixaCentavos',
        String(Math.max(0, (parseInt(getConfig('totalCaixaCentavos', estabelecimentoId) || '0', 10) || 0) - pagoDemo)),
        estabelecimentoId);
    if (comandas.length) {
      const ph = comandas.map(() => '?').join(',');
      db.prepare(`DELETE FROM lancamentos_idempotentes WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM fiado_baixas WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM pagamentos WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM itens WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM comandas WHERE estabelecimento_id=? AND demonstracao=1`).run(estabelecimentoId);
    }
    db.prepare('DELETE FROM fiado_baixas WHERE estabelecimento_id=? AND cliente_id IN (SELECT id FROM clientes WHERE estabelecimento_id=? AND demonstracao=1)')
      .run(estabelecimentoId, estabelecimentoId);
    db.prepare('DELETE FROM clientes WHERE estabelecimento_id=? AND demonstracao=1').run(estabelecimentoId);
    registrar(`Dados de demonstração apagados (${comandas.length} comanda(s), ${clientes.length} cliente(s)).`, estabelecimentoId);
  })();
  return { comandas: comandas.length, clientes: clientes.length };
}

// Primeira abertura (onboarding): nome do bar -> admin -> usuários
// padrão opcionais -> cardápio inicial -> demonstração opcional, com
// aceite dos Termos/Privacidade registrado (data + versão). Sem senha
// padrão. A resposta traz o código de recuperação UMA vez.
// Se o banco foi migrado e já existe o estabelecimento legado (com o
// catálogo, mas sem nenhum usuário), o setup assume ESSE
// estabelecimento em vez de criar outro órfão.
app.post('/api/setup', (req, res) => {
  if (qtdUsuariosReais() > 0)
    return res.status(409).json({ erro: 'Já existe usuário. Faça login como admin.' });
  const nomeBar = String(req.body?.nomeBar || req.body?.nomeEstabelecimento || 'NOX AUREA').trim().slice(0, 80) || 'NOX AUREA';
  const nome = req.body?.nome;
  const login = normalizarLogin(req.body?.login);
  const senha = req.body?.senha;
  const cardapioInicial = req.body?.cardapioInicial === 'vazio' ? 'vazio' : 'padrao';
  if (!loginValido(login))
    return res.status(400).json({ erro: 'Login inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!textoCurto(nome, 80)) return res.status(400).json({ erro: 'Nome do usuário até 80 caracteres.' });
  if (!senhaValida(senha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  if (req.body?.aceiteTermos !== true)
    return res.status(400).json({ erro: 'É preciso aceitar os Termos de Uso e a Política de Privacidade para continuar.' });
  // Usuários padrão opcionais (portaria/caixa/garçom), validados ANTES
  // de criar qualquer coisa: login único global e senha mínima.
  const padrao = Array.isArray(req.body?.usuariosPadrao) ? req.body.usuariosPadrao : [];
  if (padrao.length > 10) return res.status(400).json({ erro: 'Máximo de 10 usuários padrão no onboarding.' });
  const loginsVistos = new Set([login]);
  for (const u of padrao) {
    const l = normalizarLogin(u?.login);
    if (!['PORTARIA', 'CAIXA', 'GARCOM'].includes(u?.perfil))
      return res.status(400).json({ erro: 'Usuário padrão com perfil inválido: use PORTARIA, CAIXA ou GARCOM.' });
    if (!loginValido(l) || loginsVistos.has(l))
      return res.status(400).json({ erro: `Login de usuário padrão inválido ou repetido: ${u?.login || '(vazio)'}.` });
    if (!senhaValida(u?.senha, u.perfil))
      return res.status(400).json({ erro: `Senha do usuário ${l} precisa de no mínimo ${senhaMinima(u.perfil)} caracteres.` });
    loginsVistos.add(l);
  }
  for (const l of loginsVistos)
    if (db.prepare('SELECT id FROM usuarios WHERE login=?').get(l))
      return res.status(409).json({ erro: `O login "${l}" já está em uso (pode ser de uma demonstração temporária). Escolha outro login ou tente de novo em até 2 horas.` });
  let resultado;
  try {
    resultado = db.transaction(() => {
      let estab = db.prepare('SELECT * FROM estabelecimentos WHERE COALESCE(demo,0)=0 ORDER BY id LIMIT 1').get();
      if (estab) {
        // Estabelecimento legado da migração: assume, renomeia e ajusta
        // o cardápio conforme a escolha (só apaga catálogo sem comandas).
        const slug = estab.nome === nomeBar ? estab.slug : slugDe(nomeBar, estab.id);
        db.prepare('UPDATE estabelecimentos SET nome=?, slug=? WHERE id=?').run(nomeBar, slug, estab.id);
        garantirConfigPadrao(estab.id, nomeBar);
        setConfig('nomeBar', nomeBar, estab.id);
        const qtdComandas = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(estab.id).c;
        const qtdProdutos = db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(estab.id).c;
        if (cardapioInicial === 'vazio' && qtdComandas === 0) {
          db.prepare('DELETE FROM produtos WHERE estabelecimento_id=?').run(estab.id);
          setConfig('catalogoVersao', '2', estab.id);
        } else if (cardapioInicial === 'padrao' && qtdProdutos === 0) {
          semearCatalogo(estab.id);
        }
        estab = estabelecimentoPorId(estab.id);
      } else {
        estab = criarEstabelecimento({ nome: nomeBar, trialDias: null, plano: 'principal', cardapioInicial });
      }
      db.prepare('UPDATE estabelecimentos SET termos_aceito_em=?, termos_versao=? WHERE id=?')
        .run(agora(), TERMOS_VERSAO, estab.id);
      const taxa = configCasa(estab.id).comissaoPadraoPercentual;
      const { salt, hash } = criarHash(senha);
      const r = db.prepare(`INSERT INTO usuarios
        (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
        VALUES (?,?,?,?,?,1,?,?)`)
        .run(nome || 'Administrador', login, hash, salt, 'ADMINISTRADOR', taxa, estab.id);
      const adminId = Number(r.lastInsertRowid);
      const usuariosCriados = [];
      for (const u of padrao) {
        const h = criarHash(u.senha);
        db.prepare(`INSERT INTO usuarios
          (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, trocarSenha, estabelecimento_id)
          VALUES (?,?,?,?,?,1,?,1,?)`)
          .run(u.nome || normalizarLogin(u.login), normalizarLogin(u.login), h.hash, h.salt, u.perfil, taxa, estab.id);
        usuariosCriados.push(normalizarLogin(u.login));
      }
      const codigoRecuperacao = salvarCodigoRecuperacao(estab.id);
      if (req.body?.dadosDemonstracao === true) criarDadosDemonstracao(estab.id, login);
      registrar(`Administrador criado: ${login} (código de recuperação gerado; termos v${TERMOS_VERSAO} aceitos)`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), adminId, codigoRecuperacao, usuariosCriados };
    })();
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha no setup (transação revertida):`, e);
    return res.status(500).json({ erro: 'Falha ao concluir a primeira abertura. Tente de novo.' });
  }
  res.status(201).json({
    ok: true,
    usuario: publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(resultado.adminId)),
    estabelecimento: estabelecimentoPublico(resultado.estab),
    usuariosCriados: resultado.usuariosCriados,
    codigoRecuperacao: resultado.codigoRecuperacao,
  });
});

app.post('/api/login', (req, res) => {
  const ip = req.ip || 'desconhecido';
  if (loginThrottled(ip))
    return res.status(429).json({ erro: 'Muitas tentativas de login seguidas. Aguarde alguns minutos e tente de novo.' });
  const login = normalizarLogin(req.body?.login);
  const senha = req.body?.senha;
  // Login é único GLOBAL: é ele que resolve o estabelecimento.
  const u = db.prepare('SELECT * FROM usuarios WHERE login=?').get(login);
  // v3: usuário de demonstração expirada não autentica; o tenant demo
  // é apagado (e as outras demos vencidas também, limpeza preguiçosa).
  if (u) {
    const estabDemo = estabelecimentoPorId(u.estabelecimento_id);
    if (demoExpirada(estabDemo)) {
      apagarEstabelecimentoCompleto(estabDemo.id);
      limparDemosExpiradas();
      return res.status(410).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
    }
  }
  limparDemosExpiradas();
  if (!u || !u.ativo) {
    registrarFalhaLogin(ip);
    return res.status(401).json({ erro: 'Login ou senha inválidos.' }); // idem p/ inexistente/inativo
  }
  desbloquearSeExpirou(u); // prazo passou: desbloqueia sozinho e zera tentativas
  if (estaBloqueado(u)) {
    registrarFalhaLogin(ip);
    if (u.bloqueado_ate)
      return res.status(403).json({ erro: `Conta bloqueada após 3 tentativas. Tente de novo em ${minutosRestantes(u.bloqueado_ate)} minuto(s) ou peça ao admin para desbloquear.` });
    return res.status(403).json({ erro: 'Conta bloqueada. Peça ao admin para desbloquear.' });
  }
  if (typeof senha !== 'string' || !senha || !verificarSenha(senha, u.salt, u.senhaHash)) {
    registrarFalhaLogin(ip);
    const tent = (u.tentativas || 0) + 1;
    if (tent >= 3) {
      const ate = new Date(Date.now() + BLOQUEIO_MINUTOS * 60000).toISOString();
      db.prepare('UPDATE usuarios SET tentativas=?, bloqueado=1, bloqueado_ate=? WHERE id=?').run(tent, ate, u.id);
      registrar(`Conta bloqueada por ${BLOQUEIO_MINUTOS} min após 3 senhas erradas: ${u.login}`, u.estabelecimento_id);
      return res.status(403).json({ erro: `Conta bloqueada após 3 tentativas. Tente de novo em ${BLOQUEIO_MINUTOS} minutos ou peça ao admin para desbloquear.` });
    }
    db.prepare('UPDATE usuarios SET tentativas=? WHERE id=?').run(tent, u.id);
    // Mensagem única (não revela se o login existe nem quantas faltam).
    return res.status(401).json({ erro: 'Login ou senha inválidos.' });
  }
  // Senha certa, mas o bar está vencido/desativado: bloqueia com
  // mensagem clara, sem apagar dado nenhum (super-admin reativa).
  const estab = estabelecimentoPorId(u.estabelecimento_id);
  const estado = estadoEstabelecimento(estab);
  if (estado !== 'ativo')
    return res.status(403).json({ erro: mensagemBloqueioEstab(estado), codigo: 'ESTABELECIMENTO_INATIVO' });
  db.prepare('UPDATE usuarios SET tentativas=0, bloqueado=0, bloqueado_ate=NULL WHERE id=?').run(u.id);
  // Limpeza oportunista: sessões com mais de 12h não servem mais.
  const corteSessoes = new Date(Date.now() - SESSAO_HORAS * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('DELETE FROM sessoes WHERE criado_em < ?').run(corteSessoes);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessoes (token, usuario_id, criado_em, estabelecimento_id) VALUES (?,?,?,?)')
    .run(token, u.id, agora(), u.estabelecimento_id);
  registrar(`Login: ${u.login} (${u.perfil})`, u.estabelecimento_id);
  res.json({
    token, usuario: publico(u), trocarSenha: !!u.trocarSenha,
    estabelecimento: estabelecimentoPublico(estab),
  });
});

// Recuperação do admin pelo código anotado no setup: desbloqueia,
// redefine a senha e ROTACIONA o código (o antigo morre). O código é
// POR ESTABELECIMENTO: o login do admin identifica de qual bar é o
// código (código do bar A nunca redefine o admin do bar B). Sem login,
// só funciona se houver um único bar com admin (compatível v1.x).
// Limite rígido: 3 códigos errados bloqueiam a recuperação por 1 hora.
const falhasRecuperacaoPorIp = new Map(); // ip -> [instantes]
function recuperacaoThrottled(ip) {
  const corte = Date.now() - 60 * 60 * 1000;
  const lista = (falhasRecuperacaoPorIp.get(ip) || []).filter(t => t > corte);
  if (lista.length) falhasRecuperacaoPorIp.set(ip, lista); else falhasRecuperacaoPorIp.delete(ip);
  return lista.length >= 10;
}
app.post('/api/recuperar-admin', (req, res) => {
  const ipRec = req.ip || 'desconhecido';
  if (recuperacaoThrottled(ipRec))
    return res.status(429).json({ erro: 'Muitas tentativas de recuperação a partir deste endereço. Aguarde e tente de novo.' });
  const loginAdmin = normalizarLogin(req.body?.login);
  let admin = null;
  if (loginAdmin) {
    admin = db.prepare(`SELECT u.* FROM usuarios u JOIN estabelecimentos e ON e.id=u.estabelecimento_id
      WHERE u.login=? AND u.perfil='ADMINISTRADOR' AND u.ativo=1 AND COALESCE(e.demo,0)=0`).get(loginAdmin);
    if (!admin) return res.status(400).json({ erro: 'Não foi possível recuperar: confira o login do administrador.' });
  } else {
    const admins = db.prepare(`SELECT u.* FROM usuarios u JOIN estabelecimentos e ON e.id=u.estabelecimento_id
      WHERE u.perfil='ADMINISTRADOR' AND u.ativo=1 AND COALESCE(e.demo,0)=0 ORDER BY u.id`).all();
    const estabs = new Set(admins.map(a => a.estabelecimento_id));
    if (estabs.size > 1)
      return res.status(400).json({ erro: 'Informe o login do administrador para identificar o estabelecimento.' });
    admin = admins[0] || null;
    if (!admin) return res.status(400).json({ erro: 'Nenhum administrador ativo encontrado.' });
  }
  const estabId = admin.estabelecimento_id;
  const hashSalvo = getConfig('recuperacaoHash', estabId);
  const saltSalvo = getConfig('recuperacaoSalt', estabId);
  if (!hashSalvo || !saltSalvo)
    return res.status(400).json({ erro: 'Recuperação não configurada neste sistema. Fale com o suporte.' });
  const bloqueadaAte = getConfig('recuperacaoBloqueadaAte', estabId);
  if (bloqueadaAte && new Date(bloqueadaAte).getTime() > Date.now())
    return res.status(429).json({ erro: `Recuperação bloqueada por tentativas erradas. Tente de novo em ${minutosRestantes(bloqueadaAte)} minuto(s).` });
  const novaSenha = req.body?.novaSenha;
  if (!senhaValida(novaSenha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A nova senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  const codigo = normalizarCodigo(req.body?.codigo);
  if (!codigo || !verificarSenha(codigo, saltSalvo, hashSalvo)) {
    const listaRec = falhasRecuperacaoPorIp.get(ipRec) || [];
    listaRec.push(Date.now());
    falhasRecuperacaoPorIp.set(ipRec, listaRec);
    const tent = (parseInt(getConfig('recuperacaoTentativas', estabId) || '0', 10) || 0) + 1;
    if (tent >= RECUPERACAO_MAX_ERROS) {
      setConfig('recuperacaoTentativas', '0', estabId);
      setConfig('recuperacaoBloqueadaAte', new Date(Date.now() + RECUPERACAO_BLOQUEIO_MS).toISOString(), estabId);
      registrar('Recuperação do admin bloqueada por 1h: 3 códigos errados.', estabId);
      return res.status(429).json({ erro: 'Código incorreto. Recuperação bloqueada por 1 hora após 3 tentativas erradas.' });
    }
    setConfig('recuperacaoTentativas', String(tent), estabId);
    return res.status(401).json({ erro: `Código de recuperação incorreto. Tentativa ${tent} de ${RECUPERACAO_MAX_ERROS}.` });
  }
  const { salt, hash } = criarHash(novaSenha);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, tentativas=0, bloqueado=0, bloqueado_ate=NULL, trocarSenha=0 WHERE id=?')
    .run(hash, salt, admin.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(admin.id);
  const novoCodigoRecuperacao = salvarCodigoRecuperacao(estabId); // rotaciona: o código usado morre
  registrar(`Admin recuperado pelo código de recuperação: ${admin.login} (senha redefinida, código rotacionado)`, estabId);
  res.json({ ok: true, novoCodigoRecuperacao });
});

app.post('/api/logout', auth, (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  db.prepare('DELETE FROM sessoes WHERE token=?').run(token);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json({ usuario: publico(req.usuario) }));

app.post('/api/me/senha', auth, (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  if (!senhaValida(novaSenha, req.usuario.perfil))
    return res.status(400).json({ erro: `Nova senha precisa de no mínimo ${senhaMinima(req.usuario.perfil)} caracteres.` });
  if (typeof senhaAtual !== 'string' || !verificarSenha(senhaAtual, req.usuario.salt, req.usuario.senhaHash))
    return res.status(401).json({ erro: 'Senha atual incorreta.' });
  const { salt, hash } = criarHash(novaSenha);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, trocarSenha=0 WHERE id=?').run(hash, salt, req.usuario.id);
  // Outras sessões do usuário morrem (a atual continua).
  const tokenAtual = (req.headers.authorization || '').replace(/^Bearer /, '');
  db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token<>?').run(req.usuario.id, tokenAtual);
  registrar(`Senha alterada: ${req.usuario.login}`);
  res.json({ ok: true });
});

// FASE 3: admin LOGADO gera um novo código de recuperação (fecha a
// lacuna da Fase 1: quem perdeu o papel, ou foi criado antes da Fase 1
// e nunca teve código, não precisava esperar travar a conta). Exige a
// senha atual, invalida o código anterior na hora (só o hash novo fica
// no banco) e devolve o código novo UMA vez. Só ADMINISTRADOR.
app.post('/api/me/codigo-recuperacao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não gera código de recuperação.' });
  if (typeof req.body?.senhaAtual !== 'string' || !verificarSenha(req.body.senhaAtual, req.usuario.salt, req.usuario.senhaHash)) {
    registrar(`Tentativa de gerar código de recuperação com senha atual errada: ${req.usuario.login}`);
    return res.status(401).json({ erro: 'Senha atual incorreta. O código de recuperação não foi alterado.' });
  }
  const codigoRecuperacao = salvarCodigoRecuperacao(); // rotaciona: o anterior morre
  registrar(`Novo código de recuperação gerado pelo admin logado: ${req.usuario.login} (anterior invalidado)`);
  res.json({ ok: true, codigoRecuperacao });
});

// ---------------- Produtos / estoque ----------------
// Listar: qualquer logado (cardápio do lançador). Custo e margem são
// dados do dono: só o ADMIN recebe precoCustoCentavos/margem na API.
// Criar/editar/entrada/contagem/inventário: só ADMIN.
function produtoPublico(prod, usuario) {
  const { precoCustoCentavos, ...resto } = prod;
  if (!usuario || usuario.perfil !== 'ADMINISTRADOR') return resto;
  const margemCentavos = precoCustoCentavos === null || precoCustoCentavos === undefined
    ? null : prod.precoCentavos - precoCustoCentavos;
  return {
    ...prod, margemCentavos,
    margemPercentual: margemCentavos === null || !prod.precoCentavos ? null
      : Math.round((margemCentavos / prod.precoCentavos) * 10000) / 100,
    estoqueBaixo: prod.categoria !== 'QUARTO' && prod.categoria !== 'SERVICO' && prod.estoque <= prod.estoqueMinimo,
  };
}
const estoqueValido = (v) => Number.isInteger(v) && v >= 0 && v <= 1000000;

app.get('/api/produtos', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id')
    .all(estabAtual()).map(pr => produtoPublico(pr, req.usuario)));
});

app.post('/api/produtos', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, opcoes } = req.body || {};
  if (!nome || typeof nome !== 'string' || !textoCurto(nome, 80) || !textoCurto(categoria, 40)
      || (opcoes !== undefined && opcoes !== null && !Array.isArray(opcoes))
      || (Array.isArray(opcoes) && (opcoes.length > 12 || opcoes.some(o => typeof o !== 'string' || !o.trim() || !textoCurto(o, 60))))
      || !ehCentavosValido(precoCentavos) || !estoqueValido(estoque ?? 0) || !estoqueValido(estoqueMinimo ?? 0)
      || (precoCustoCentavos !== undefined && precoCustoCentavos !== null && !ehCentavosValido(precoCustoCentavos)))
    return res.status(400).json({ erro: 'Valores inválidos: preço e custo em centavos inteiros, estoque inteiro, nada negativo.' });
  const r = db.prepare(`INSERT INTO produtos
    (nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, opcoes, ativo, estabelecimento_id)
    VALUES (?,?,?,?,?,?,?,1,?)`)
    .run(nome, (categoria || 'OUTROS').toUpperCase(), precoCentavos, precoCustoCentavos ?? null, estoque ?? 0, estoqueMinimo ?? 0,
      Array.isArray(opcoes) && opcoes.length ? JSON.stringify(opcoes) : null, estabAtual());
  registrar(`Produto cadastrado: ${nome} ${fmtCentavos(precoCentavos)} por ${req.usuario.login}`);
  res.status(201).json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual()), req.usuario));
});

// Inventário rápido em lote: contagem de vários produtos de uma vez,
// em transação, com o histórico de cada diferença. (Rota declarada
// antes de /api/produtos/:id para não colidir.)
app.post('/api/produtos/inventario', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const contagens = req.body?.contagens;
  if (!Array.isArray(contagens) || contagens.length === 0)
    return res.status(400).json({ erro: 'Envie contagens: [{produtoId, quantidade}].' });
  const vistos = new Set();
  const linhas = [];
  for (const c of contagens) {
    const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(c?.produtoId, estabAtual());
    if (!prod) return res.status(404).json({ erro: `Produto ${c?.produtoId} não encontrado.` });
    if (vistos.has(prod.id)) return res.status(400).json({ erro: `Produto ${prod.nome} repetido na contagem.` });
    if (!estoqueValido(c.quantidade)) return res.status(400).json({ erro: `Contagem inválida para ${prod.nome}: inteiro maior ou igual a zero.` });
    vistos.add(prod.id);
    linhas.push({ prod, quantidade: c.quantidade, diferenca: c.quantidade - prod.estoque });
  }
  try {
    db.transaction(() => {
      for (const l of linhas) {
        db.prepare('UPDATE produtos SET estoque=? WHERE id=? AND estabelecimento_id=?').run(l.quantidade, l.prod.id, estabAtual());
        registrar(`Inventário: ${l.prod.nome} de ${l.prod.estoque} para ${l.quantidade} (dif ${l.diferenca >= 0 ? '+' : ''}${l.diferenca}) por ${req.usuario.login}`);
      }
    })();
    res.json({
      ok: true,
      diferencas: linhas.map(l => ({ produtoId: l.prod.id, nome: l.prod.nome, antes: l.prod.estoque, depois: l.quantidade, diferenca: l.diferenca })),
      produtos: db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id').all(estabAtual()).map(pr => produtoPublico(pr, req.usuario)),
    });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha no inventário (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao salvar o inventário (transação revertida).' });
  }
});

app.put('/api/produtos/:id', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const { nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, ativo, opcoes } = req.body || {};
  if (!textoCurto(nome, 80) || (nome !== undefined && (typeof nome !== 'string' || !nome.trim()))
      || !textoCurto(categoria, 40)
      || (opcoes !== undefined && opcoes !== null
        && (!Array.isArray(opcoes) || opcoes.length > 12
          || opcoes.some(o => typeof o !== 'string' || !o.trim() || !textoCurto(o, 60))))
      || (precoCentavos !== undefined && !ehCentavosValido(precoCentavos))
      || (precoCustoCentavos !== undefined && precoCustoCentavos !== null && !ehCentavosValido(precoCustoCentavos))
      || (estoque !== undefined && !estoqueValido(estoque))
      || (estoqueMinimo !== undefined && !estoqueValido(estoqueMinimo)))
    return res.status(400).json({ erro: 'Valores inválidos: preço e custo em centavos inteiros, estoque inteiro, nada negativo.' });
  db.prepare('UPDATE produtos SET nome=?, categoria=?, precoCentavos=?, precoCustoCentavos=?, estoque=?, estoqueMinimo=?, ativo=?, opcoes=? WHERE id=? AND estabelecimento_id=?')
    .run(nome ?? prod.nome, (categoria ?? prod.categoria).toUpperCase(),
      precoCentavos ?? prod.precoCentavos,
      precoCustoCentavos === undefined ? prod.precoCustoCentavos : precoCustoCentavos,
      estoque ?? prod.estoque, estoqueMinimo ?? prod.estoqueMinimo,
      ativo === undefined ? prod.ativo : (ativo ? 1 : 0),
      opcoes === undefined ? prod.opcoes
        : (Array.isArray(opcoes) && opcoes.length ? JSON.stringify(opcoes) : null),
      prod.id, estabAtual());
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

app.post('/api/produtos/:id/entrada', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const qtd = Number(req.body?.qtd);
  if (!qtd || qtd <= 0 || !Number.isInteger(qtd) || qtd > 1000000) return res.status(400).json({ erro: 'Quantidade deve ser um inteiro maior que zero.' });
  db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?').run(qtd, prod.id, estabAtual());
  registrar(`Entrada estoque: +${qtd}x ${prod.nome} por ${req.usuario.login}`);
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

app.post('/api/produtos/:id/contagem', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const real = Number(req.body?.quantidade);
  if (!estoqueValido(real)) return res.status(400).json({ erro: 'Contagem inválida: inteiro maior ou igual a zero.' });
  db.prepare('UPDATE produtos SET estoque=? WHERE id=? AND estabelecimento_id=?').run(real, prod.id, estabAtual());
  registrar(`Contagem: ${prod.nome} ajustado p/ ${real} (dif ${real - prod.estoque}) por ${req.usuario.login}`);
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

// ---------------- Comandas ----------------
function pagamentosDaComanda(numero, estabelecimentoId = estabAtual()) {
  return db.prepare('SELECT * FROM pagamentos WHERE comanda_numero=? AND estabelecimento_id=? ORDER BY id')
    .all(numero, estabelecimentoId);
}
// Comanda só existe dentro do próprio estabelecimento: número de outro
// bar devolve null -> 404 no endpoint, sem vazar que ela existe.
// Nome de exibição de um login (responsável/autor): a tela mostra o
// NOME, nunca o login (longo e inquebrável — ex.: demo.garcom.75bb96ac
// quebrava o cabeçalho da comanda). Fallback: o próprio valor gravado
// (legado pode ter nome em vez de login). O campo original continua
// sendo a chave de filtro/permissão — só se ACRESCENTA o *Nome.
function nomeDoLogin(login, estabelecimentoId = estabAtual()) {
  if (!login) return login;
  const u = db.prepare('SELECT nome FROM usuarios WHERE login=? AND estabelecimento_id=?')
    .get(login, estabelecimentoId);
  return (u && u.nome) || login;
}
function comandaComItens(numero, estabelecimentoId = estabAtual()) {
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabelecimentoId);
  if (!c) return null;
  c.responsavelNome = nomeDoLogin(c.responsavel, estabelecimentoId);
  c.itens = db.prepare(`SELECT i.*, p.nome AS produtoNome, p.categoria,
      COALESCE(u.nome, i.lancadoPor) AS lancadoPorNome
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    LEFT JOIN usuarios u ON u.login=i.lancadoPor AND u.estabelecimento_id=i.estabelecimento_id
    WHERE i.comanda_numero=? AND i.estabelecimento_id=? ORDER BY i.id`).all(numero, estabelecimentoId)
    .map(i => ({ ...i, pago: !!i.pago, subtotalCentavos: i.qtd * i.precoUnitCentavos }));
  const ativos = c.itens.filter(i => i.status === 'ATIVO');
  c.subtotalCentavos = ativos.reduce((s, i) => s + i.subtotalCentavos, 0);
  // Restante = itens ativos ainda não pagos num pagamento parcial.
  c.subtotalRestanteCentavos = ativos.filter(i => !i.pago).reduce((s, i) => s + i.subtotalCentavos, 0);
  c.pagamentos = pagamentosDaComanda(numero, estabelecimentoId);
  c.valorPagoParcialCentavos = c.pagamentos
    .filter(pg => pg.tipo === 'PARCIAL_SELECAO')
    .reduce((s, pg) => s + pg.valorCentavos, 0);
  // Config efetiva p/ a tela de fechamento/impressão (a tela de
  // configurações em si continua só do ADMIN — ver /api/configuracoes).
  const cfg = configCasa(estabelecimentoId);
  c.configEfetiva = {
    nomeBar: cfg.nomeBar, taxaServicoPadraoPercentual: cfg.taxaServicoPadraoPercentual,
    textoRecibo: cfg.textoRecibo, imprimirAutomaticoAoFechar: cfg.imprimirAutomaticoAoFechar,
  };
  return c;
}
const controlaEstoque = (p) => p.categoria !== 'QUARTO' && p.categoria !== 'SERVICO';

// Saldo de fiado em aberto do cliente: débitos (parcelas FIADO de
// fechamento/pagamento parcial) menos as baixas já registradas.
function saldoFiadoCentavos(clienteId, estabelecimentoId = estabAtual()) {
  const debitos = db.prepare(
    "SELECT COALESCE(SUM(valorCentavos),0) s FROM pagamentos WHERE cliente_id=? AND forma='FIADO' AND estabelecimento_id=?")
    .get(clienteId, estabelecimentoId).s;
  const baixas = db.prepare(
    'SELECT COALESCE(SUM(valorCentavos),0) s FROM fiado_baixas WHERE cliente_id=? AND estabelecimento_id=?')
    .get(clienteId, estabelecimentoId).s;
  return debitos - baixas;
}
// Valida cliente + limite para um novo fiado. Lança erroHttp.
function validarFiado(clienteId, valorFiadoCentavos) {
  if (!clienteId) throw erroHttp(400, 'Pagamento no fiado exige um cliente vinculado. Selecione o cliente.');
  const cliente = db.prepare('SELECT * FROM clientes WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(clienteId, estabAtual());
  if (!cliente) throw erroHttp(400, 'Cliente do fiado não encontrado ou inativo.');
  const saldo = saldoFiadoCentavos(cliente.id);
  if (saldo + valorFiadoCentavos > cliente.limiteFiadoCentavos)
    throw erroHttp(400, `Fiado acima do limite de ${cliente.nome}: em aberto ${fmtCentavos(saldo)} + novo ${fmtCentavos(valorFiadoCentavos)} passa do limite de ${fmtCentavos(cliente.limiteFiadoCentavos)}.`);
  return cliente;
}
// Normaliza e valida as parcelas de um pagamento (misto ou simples).
// Regras: soma das parcelas = total exato; dinheiro pode passar do
// valor aplicado (recebidoCentavos maior, ou parcela em dinheiro
// maior que o restante) e a diferença vira troco. Devolve parcelas
// com valorCentavos = valor APLICADO ao total.
function processarParcelas(body, totalCentavos) {
  const clienteIdPadrao = body?.clienteId ?? null;
  if (clienteIdPadrao !== null && !Number.isInteger(clienteIdPadrao))
    throw erroHttp(400, 'clienteId inválido.');
  if (Array.isArray(body?.parcelas) && body.parcelas.length > 20)
    throw erroHttp(400, 'Máximo de 20 parcelas por pagamento.');
  if (totalCentavos === 0) {
    if (Array.isArray(body?.parcelas) && body.parcelas.length)
      throw erroHttp(400, 'Total zerado não aceita parcelas de pagamento.');
    return { parcelas: [], trocoCentavos: 0, clienteId: clienteIdPadrao };
  }
  let brutas;
  if (Array.isArray(body?.parcelas) && body.parcelas.length) {
    brutas = body.parcelas.map(pg => ({
      forma: String(pg?.forma || '').toUpperCase(),
      valorCentavos: pg?.valorCentavos,
      recebidoCentavos: pg?.recebidoCentavos ?? null,
      clienteId: pg?.clienteId ?? clienteIdPadrao,
    }));
  } else {
    // Fechamento simples antigo (uma forma) continua funcionando,
    // agora em centavos: {formaPagamento, recebidoCentavos}.
    const forma = String(body?.formaPagamento || 'DINHEIRO').toUpperCase();
    brutas = [{
      forma, valorCentavos: totalCentavos,
      recebidoCentavos: forma === 'DINHEIRO' ? (body?.recebidoCentavos ?? null) : null,
      clienteId: clienteIdPadrao,
    }];
    if (forma === 'DINHEIRO' && (body?.recebidoCentavos === undefined || body?.recebidoCentavos === null))
      throw erroHttp(400, `Informe o valor recebido em dinheiro (total ${fmtCentavos(totalCentavos)}).`);
  }
  for (const pg of brutas) {
    if (!FORMAS_PAGAMENTO.includes(pg.forma))
      throw erroHttp(400, `Forma de pagamento inválida: ${pg.forma || '(vazia)'}. Use DINHEIRO, PIX, DEBITO, CREDITO ou FIADO.`);
    if (!ehCentavosValido(pg.valorCentavos, { permitirZero: false }))
      throw erroHttp(400, 'Cada parcela precisa de valorCentavos inteiro maior que zero.');
    if (pg.recebidoCentavos !== null && !ehCentavosValido(pg.recebidoCentavos))
      throw erroHttp(400, 'recebidoCentavos precisa ser inteiro maior ou igual a zero.');
    if (pg.recebidoCentavos !== null && pg.forma !== 'DINHEIRO')
      throw erroHttp(400, 'Valor recebido/troco só faz sentido em parcela DINHEIRO.');
    if (pg.clienteId !== null && pg.clienteId !== undefined && !Number.isInteger(pg.clienteId))
      throw erroHttp(400, 'clienteId da parcela inválido.');
    // Cliente vinculado em qualquer parcela precisa ser DESTE bar
    // (antes, parcela PIX aceitava cliente de outro tenant/inexistente).
    if (pg.clienteId && !db.prepare('SELECT id FROM clientes WHERE id=? AND estabelecimento_id=?')
        .get(pg.clienteId, estabAtual()))
      throw erroHttp(400, 'Cliente vinculado não encontrado neste estabelecimento.');
  }
  const soma = brutas.reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  let trocoCentavos = 0;
  if (soma < totalCentavos)
    throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, menos que o total ${fmtCentavos(totalCentavos)}.`);
  if (soma > totalCentavos) {
    // Só o dinheiro pode exceder (troco). Se já veio recebidoCentavos,
    // a soma precisa ser exata para não contar troco duas vezes.
    if (brutas.some(pg => pg.recebidoCentavos !== null))
      throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, mais que o total ${fmtCentavos(totalCentavos)}. Ajuste os valores.`);
    const excesso = soma - totalCentavos;
    const dinheiro = [...brutas].reverse().find(pg => pg.forma === 'DINHEIRO' && pg.valorCentavos >= excesso);
    if (!dinheiro)
      throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, mais que o total ${fmtCentavos(totalCentavos)}. Só dinheiro pode exceder (troco).`);
    dinheiro.recebidoCentavos = dinheiro.valorCentavos;
    dinheiro.valorCentavos -= excesso;
    trocoCentavos += excesso;
    dinheiro.trocoJaContado = true; // o laço abaixo não conta de novo
    if (dinheiro.valorCentavos === 0) brutas.splice(brutas.indexOf(dinheiro), 1); // dinheiro era só troco
  }
  for (const pg of brutas) {
    if (pg.forma === 'DINHEIRO' && pg.recebidoCentavos !== null) {
      if (pg.recebidoCentavos < pg.valorCentavos)
        throw erroHttp(400, `Valor recebido em dinheiro (${fmtCentavos(pg.recebidoCentavos)}) menor que a parcela (${fmtCentavos(pg.valorCentavos)}).`);
      if (!pg.trocoJaContado) trocoCentavos += pg.recebidoCentavos - pg.valorCentavos;
    }
  }
  const fiado = brutas.filter(pg => pg.forma === 'FIADO').reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  const clienteId = (brutas.find(pg => pg.forma === 'FIADO') || {}).clienteId ?? clienteIdPadrao;
  if (fiado > 0) validarFiado(clienteId, fiado);
  return {
    parcelas: brutas.map(pg => ({
      forma: pg.forma, valorCentavos: pg.valorCentavos,
      recebidoCentavos: pg.recebidoCentavos,
      trocoCentavos: pg.forma === 'DINHEIRO' && pg.recebidoCentavos !== null
        ? Math.max(0, pg.recebidoCentavos - pg.valorCentavos) : 0,
      clienteId: pg.forma === 'FIADO' ? clienteId : (pg.clienteId ?? null),
    })),
    trocoCentavos, clienteId,
  };
}
// Grava as parcelas e alimenta o caixa (fiado NÃO entra no caixa;
// entra depois, na baixa). Chamar dentro de transação.
function gravarParcelas(numero, parcelas, tipo, extras, login) {
  const ins = db.prepare(`INSERT INTO pagamentos
    (comanda_numero, cliente_id, forma, valorCentavos, recebidoCentavos, trocoCentavos,
     tipo, subtotalCentavos, taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id, grupo_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const grupoId = crypto.randomUUID(); // um ato de pagamento = um grupo
  const ids = [];
  for (const pg of parcelas) {
    const r = ins.run(numero, pg.clienteId ?? null, pg.forma, pg.valorCentavos,
      pg.recebidoCentavos ?? null, pg.trocoCentavos || 0, tipo,
      extras.subtotalCentavos ?? null, extras.taxaServicoCentavos ?? null,
      extras.descontoCentavos ?? null, login, agora(), estabAtual(), grupoId);
    ids.push(Number(r.lastInsertRowid));
  }
  const noCaixa = parcelas.filter(pg => pg.forma !== 'FIADO').reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  if (noCaixa > 0)
    setConfig('totalCaixaCentavos', String((parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0) + noCaixa));
  return ids;
}
// Taxa de serviço de um fechamento/pagamento: % ajustável ou valor
// fixo em centavos; sem nada, vale o padrão das configurações.
function calcularTaxa(body, subtotalCentavos) {
  if (body?.usarTaxa === false) return { taxaCentavos: 0, percentual: 0 };
  if (body?.taxaServicoCentavos !== undefined && body?.taxaServicoCentavos !== null) {
    if (!ehCentavosValido(body.taxaServicoCentavos))
      throw erroHttp(400, 'taxaServicoCentavos precisa ser inteiro maior ou igual a zero.');
    if (body.taxaServicoCentavos > subtotalCentavos)
      throw erroHttp(400, `Taxa de serviço fixa (${fmtCentavos(body.taxaServicoCentavos)}) maior que o subtotal (${fmtCentavos(subtotalCentavos)}).`);
    return { taxaCentavos: body.taxaServicoCentavos, percentual: null };
  }
  const percentual = body?.taxaServicoPercentual ?? configCasa().taxaServicoPadraoPercentual;
  if (typeof percentual !== 'number' || !Number.isFinite(percentual) || percentual < 0 || percentual > 100)
    throw erroHttp(400, 'Taxa de serviço percentual inválida: entre 0 e 100.');
  return { taxaCentavos: percentualEmCentavos(subtotalCentavos, percentual), percentual };
}
function descontoValido(body, maximoCentavos) {
  const desc = body?.descontoCentavos ?? 0;
  if (!ehCentavosValido(desc) || desc > maximoCentavos)
    throw erroHttp(400, `Desconto inválido: deve ser entre R$ 0,00 e ${fmtCentavos(maximoCentavos)} (em centavos inteiros).`);
  return desc;
}

app.get('/api/comandas', auth, (req, res) => {
  const status = req.query.status || 'ABERTA';
  // Portaria abre/consulta ABERTAS; valores de fechadas são do caixa.
  if (req.usuario.perfil === 'PORTARIA' && status !== 'ABERTA')
    return res.status(403).json({ erro: 'Acesso negado: a portaria consulta apenas comandas abertas.' });
  let lista = db.prepare('SELECT * FROM comandas WHERE status=? AND estabelecimento_id=? ORDER BY numero').all(status, estabAtual());
  // Garçom consulta abertas de todos (precisa trabalhar); fechadas só as dele.
  // "Dele" = abriu OU lançou item nela — depois da regra da portaria o
  // responsável da abertura é a portaria, não o garçom.
  if (ehGarcom(req.usuario) && status === 'FECHADA') {
    const minhas = new Set(db.prepare(
      `SELECT DISTINCT comanda_numero FROM itens WHERE estabelecimento_id=? AND lancadoPor=?`)
      .all(estabAtual(), req.usuario.login).map(r => r.comanda_numero));
    lista = lista.filter(c => c.responsavel === req.usuario.login || minhas.has(c.numero));
  }
  res.json(lista.map(c => comandaComItens(c.numero)));
});

app.get('/api/comandas/:numero', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (req.usuario.perfil === 'PORTARIA' && c.status !== 'ABERTA')
    return res.status(403).json({ erro: 'Acesso negado: a portaria consulta apenas comandas abertas.' });
  if (ehGarcom(req.usuario) && c.status === 'FECHADA') {
    const lancei = db.prepare('SELECT count(*) n FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND lancadoPor=?').get(c.numero, estabAtual(), req.usuario.login).n > 0;
    if (c.responsavel !== req.usuario.login && !lancei)
      return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  }
  res.json(c);
});

app.post('/api/comandas', auth, exigir('PORTARIA', 'CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const { tipo, cliente, obs, clienteId } = req.body || {};
  if (tipo !== undefined && tipo !== null && typeof tipo !== 'string')
    return res.status(400).json({ erro: 'Tipo de comanda inválido.' });
  if (clienteId !== undefined && clienteId !== null && !Number.isInteger(clienteId))
    return res.status(400).json({ erro: 'clienteId inválido.' });
  if (!textoCurto(cliente, 80) || !textoCurto(obs, 200))
    return res.status(400).json({ erro: 'Nome/identificação até 80 caracteres e observação até 200.' });
  if (clienteId !== undefined && clienteId !== null
      && !db.prepare('SELECT id FROM clientes WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(clienteId, estabAtual()))
    return res.status(400).json({ erro: 'Cliente vinculado não encontrado ou inativo.' });
  // Responsável é SEMPRE o usuário logado — igual ao Java corrigido.
  const r = db.prepare(`INSERT INTO comandas
    (tipo, cliente, responsavel, obs, abertura, status, descontoCentavos, formaPagamento, totalFinalCentavos, clienteId, estabelecimento_id)
    VALUES (?,?,?,?,?, 'ABERTA', 0, '', 0, ?, ?)`).run(
      ['MESA', 'QUARTO', 'BALCAO', 'CLIENTE'].includes((tipo || '').toUpperCase()) ? tipo.toUpperCase() : 'MESA',
      cliente || '', req.usuario.login, obs || '', agora(), clienteId ?? null, estabAtual());
  registrar(`Comanda #${r.lastInsertRowid} aberta por ${req.usuario.login}`);
  res.status(201).json(comandaComItens(r.lastInsertRowid));
});

// Opções de acompanhamento do produto (coluna produtos.opcoes, JSON).
// [] = produto sem opção (lança direto).
const opcoesDe = (p) => {
  try { return p.opcoes ? JSON.parse(p.opcoes) : []; } catch { return []; }
};
// A opção escolhida fica no obs ("Opção: X" ou "Opção: X | livre");
// aqui ela é lida de volta (recentes, rodada, última mistura).
const opcaoDoItem = (item) => {
  const m = /^Opção: ([^|]+?)(?: \||$)/.exec(String(item?.obs || ''));
  return m ? m[1].trim() : '';
};
// v3: grava a última mistura do autor p/ o produto (sem apagar o
// favorito). Lançamento sem opção não apaga mistura anterior.
function gravarUltimaOpcao(usuarioId, estabelecimentoId, produtoId, opcao) {
  if (!opcao) return;
  db.prepare(`INSERT INTO preferencias_produto
      (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
      VALUES (?,?,?,0,?,?)
    ON CONFLICT(usuario_id, produto_id) DO UPDATE SET
      estabelecimento_id=excluded.estabelecimento_id,
      ultima_opcao=excluded.ultima_opcao, atualizado_em=excluded.atualizado_em`)
    .run(usuarioId, estabelecimentoId, produtoId, opcao, agora());
}
const rodadaIdValido = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(v);

// Lançar item — transação: baixa estoque + salva item + histórico.
// Produto com opções (Gin, Whisky, Vodka, Caipira): a escolha é
// OBRIGATÓRIA — sem opção válida, o lançamento é recusado (400).
// A opção fica no obs do item e viaja com ele na transferência.
//
// FASE 3 — idempotência (fila offline do aparelho): o cliente pode
// enviar chaveIdempotencia (UUID gerado no celular, um por lançamento,
// inclusive no lançamento online normal). A chave é registrada por
// usuário na MESMA transação do item+estoque. Se a mesma chave chegar
// de novo (a rede caiu depois que o servidor gravou, ou a fila
// reenviou ao reconectar), o servidor devolve o resultado original
// (200, duplicado:true, mesmo itemId) SEM duplicar o item nem baixar
// o estoque de novo — mesmo que a comanda já tenha fechado depois.
// Só lançamento que DEU CERTO grava a chave: erro de negócio (comanda
// fechada/juntada, produto inativo, sem estoque, opção inválida) não
// grava nada, então tentar de novo reavalia a situação do momento
// (ex.: estoque reposto) e continua erro enquanto a causa existir.
// Sem chave (cliente antigo), o comportamento é o de antes.
const chaveIdempotenciaValida = (chave) =>
  typeof chave === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(chave);

// v3.1.1: idempotência de PAGAMENTO (fechar e pagamento parcial).
// Cenário real: o caixa confirma, a internet cai antes da resposta
// e ele repete — sem chave, a repetição caía em erro ambíguo
// ("comanda fechada"/"item já pago") e ele não sabia se cobrou.
// Com chaveIdempotencia (gerada pelo aparelho por tentativa de
// confirmação), a repetição devolve o RESULTADO original com
// duplicado:true, sem gravar pagamento de novo. Reuso da chave em
// outra operação/comanda = 409 claro. Sem chave: comportamento
// antigo (cliente antigo não quebra).
function operacaoJaFeita(req, tipo, numero) {
  const bruta = req.body?.chaveIdempotencia;
  const chave = (bruta === undefined || bruta === null || bruta === '') ? null : bruta;
  if (chave === null) return { chave: null };
  if (!chaveIdempotenciaValida(chave)) return { erro: 'Chave de idempotência inválida.' };
  const ja = db.prepare('SELECT * FROM operacoes_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
    .get(req.usuario.login, chave, estabAtual());
  if (!ja) return { chave };
  if (ja.tipo !== tipo || ja.comanda_numero !== Number(numero))
    return { erro409: 'Chave de idempotência já usada em outra operação. Gere uma nova chave.' };
  let resultado = null;
  try { resultado = JSON.parse(ja.resultado); } catch { /* resultado ilegível: devolve ok genérico */ }
  return { chave, duplicado: true, resultado };
}
function gravarOperacaoIdempotente(req, chave, tipo, numero, resultado) {
  if (!chave) return;
  db.prepare(`INSERT OR IGNORE INTO operacoes_idempotentes
    (usuario_login, chave, tipo, comanda_numero, resultado, criado_em, estabelecimento_id)
    VALUES (?,?,?,?,?,?,?)`)
    .run(req.usuario.login, chave, tipo, Number(numero),
      JSON.stringify(resultado), agora(), estabAtual());
}
app.post('/api/comandas/:numero/itens', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const chaveBruta = req.body?.chaveIdempotencia;
  const chave = (chaveBruta === undefined || chaveBruta === null || chaveBruta === '') ? null : chaveBruta;
  if (chave !== null && !chaveIdempotenciaValida(chave))
    return res.status(400).json({ erro: 'Chave de idempotência inválida.' });
  // v3: rodadaId (um por confirmação do garçom) agrupa os itens da
  // mesma rodada p/ "repetir rodada". Opcional (cliente antigo/offline).
  const rodadaBruta = req.body?.rodadaId;
  const rodadaId = (rodadaBruta === undefined || rodadaBruta === null || rodadaBruta === '') ? null : rodadaBruta;
  if (rodadaId !== null && !rodadaIdValido(rodadaId))
    return res.status(400).json({ erro: 'rodadaId inválido.' });
  if (chave) {
    // Dedupe ANTES das validações de negócio: o lançamento já entrou;
    // o reenvio é só a confirmação que se perdeu no caminho. Mas a
    // chave precisa ser DO MESMO lançamento: reuso em outra comanda/
    // produto é erro claro (409), não "sucesso" sem lançar nada; e
    // item já desfeito/cancelado não volta como sucesso.
    const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
      .get(req.usuario.login, chave, estabAtual());
    if (ja) {
      if (ja.comanda_numero !== Number(req.params.numero)
          || (Number.isInteger(req.body?.produtoId) && ja.produto_id !== req.body.produtoId))
        return res.status(409).json({ erro: 'Chave de idempotência já usada em outro lançamento. Gere uma nova chave.' });
      const itemJa = db.prepare('SELECT status FROM itens WHERE id=? AND estabelecimento_id=?')
        .get(ja.item_id, estabAtual());
      if (!itemJa || itemJa.status !== 'ATIVO')
        return res.status(409).json({ erro: 'Este lançamento já foi desfeito ou cancelado.' });
      return res.status(200).json({
        ok: true, duplicado: true, itemId: ja.item_id,
        comanda: comandaComItens(ja.comanda_numero),
      });
    }
  }
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  if (!c) {
    // Mensagem distingue o motivo p/ a fila offline marcar a falha:
    // comanda que existe mas não está aberta (fechada/juntada/
    // cancelada) é erro de negócio claro, não "não encontrada".
    const existe = db.prepare('SELECT numero, status FROM comandas WHERE numero=? AND estabelecimento_id=?').get(req.params.numero, estabAtual());
    if (existe)
      return res.status(409).json({ erro: `Comanda #${existe.numero} não está aberta (status ${existe.status}). O item não foi lançado.` });
    return res.status(404).json({ erro: 'Comanda não encontrada.' });
  }
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(req.body?.produtoId, estabAtual());
  if (!p) return res.status(404).json({ erro: 'Produto inválido ou inativo.' });
  const qtd = Number(req.body?.qtd);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 1000)
    return res.status(400).json({ erro: 'Quantidade inválida: inteiro de 1 a 1000.' });
  if ((req.body?.opcao !== undefined && req.body?.opcao !== null && typeof req.body.opcao !== 'string')
      || (req.body?.obs !== undefined && req.body?.obs !== null && typeof req.body.obs !== 'string'))
    return res.status(400).json({ erro: 'Opção e observação precisam ser texto.' });
  const opcoes = opcoesDe(p);
  const opcao = (req.body?.opcao || '').trim();
  if (opcoes.length > 0 && !opcoes.includes(opcao))
    return res.status(400).json({ erro: `Escolha uma opção para ${p.nome}: ${opcoes.join(', ')}.` });
  const obsLivre = (req.body?.obs || '').trim();
  if (obsLivre.length > 200) return res.status(400).json({ erro: 'Observação do item até 200 caracteres.' });
  const obs = opcao ? `Opção: ${opcao}` + (obsLivre ? ` | ${obsLivre}` : '') : obsLivre;
  if (controlaEstoque(p) && p.estoque < qtd)
    return res.status(400).json({ erro: `Estoque insuficiente! Tem ${p.estoque} em estoque.` });
  try {
    const tx = db.transaction(() => {
      // Reconfere a chave dentro da transação (a PK usuario+chave é a
      // trava final: dois envios simultâneos nunca gravam dois itens).
      if (chave) {
        const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
          .get(req.usuario.login, chave, estabAtual());
        if (ja) return { itemId: ja.item_id, duplicado: true };
      }
      if (controlaEstoque(p)) db.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=? AND estabelecimento_id=?').run(qtd, p.id, estabAtual());
      const r = db.prepare(`INSERT INTO itens
        (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, rodada_id, baixou_estoque)
        VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`).run(c.numero, p.id, qtd, p.precoCentavos, obs, req.usuario.login, agora(), estabAtual(), rodadaId, controlaEstoque(p) ? 1 : 0);
      const itemId = Number(r.lastInsertRowid);
      gravarUltimaOpcao(req.usuario.id, estabAtual(), p.id, opcao);
      if (chave)
        db.prepare(`INSERT INTO lancamentos_idempotentes
          (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
          VALUES (?,?,?,?,?,?,?)`).run(req.usuario.login, chave, itemId, c.numero, p.id, agora(), estabAtual());
      registrar(`Item ${qtd}x ${p.nome} lançado na comanda #${c.numero} por ${req.usuario.login}${obs ? ' | ' + obs : ''}`);
      return { itemId, duplicado: false };
    });
    const resultado = tx();
    res.status(resultado.duplicado ? 200 : 201).json({
      ok: true, duplicado: resultado.duplicado, itemId: resultado.itemId, rodadaId,
      comanda: comandaComItens(c.numero),
    });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao lançar item (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao lançar item (transação revertida).' });
  }
});

// Cancelar — motivo obrigatório, devolve estoque, em transação.
app.post('/api/itens/:id/cancelar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND status=? AND estabelecimento_id=?').get(req.params.id, 'ATIVO', estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item não encontrado ou já cancelado.' });
  if (item.pago) return res.status(400).json({ erro: 'Item já pago em pagamento parcial não pode ser cancelado.' });
  // Venda FECHADA não se cancela por aqui: mexeria em caixa, comissão,
  // estoque e fiado sem ajustar nenhum deles. Estorno é fluxo próprio.
  const comandaItem = db.prepare('SELECT status FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(item.comanda_numero, estabAtual());
  if (!comandaItem || comandaItem.status !== 'ABERTA')
    return res.status(409).json({ erro: 'A comanda já está fechada e o item não pode ser cancelado.' });
  if (req.body?.motivo !== undefined && req.body?.motivo !== null && typeof req.body.motivo !== 'string')
    return res.status(400).json({ erro: 'Motivo do cancelamento precisa ser texto.' });
  const motivo = (req.body?.motivo || '').trim();
  if (!motivo) return res.status(400).json({ erro: 'Motivo do cancelamento é obrigatório.' });
  if (motivo.length > 200) return res.status(400).json({ erro: 'Motivo do cancelamento até 200 caracteres.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(item.produto_id, estabAtual());
  try {
    db.transaction(() => {
      if (item.baixou_estoque === 1 || (item.baixou_estoque == null && p && controlaEstoque(p)))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?').run(item.qtd, p.id, estabAtual());
      db.prepare("UPDATE itens SET status='CANCELADO', cancelado_em=? WHERE id=? AND estabelecimento_id=?").run(agora(), item.id, estabAtual());
      registrar(`Item #${item.id} ${item.qtd}x ${p.nome} CANCELADO na comanda #${item.comanda_numero} | Motivo: ${motivo} | Por: ${req.usuario.login}`);
    })();
    res.json({ ok: true });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao cancelar (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao cancelar (transação revertida).' });
  }
});

// ---------------- v3: atalhos do garçom (favoritos/recentes/mistura) ----------------
// Preferências POR USUÁRIO e POR ESTABELECIMENTO: favorito e última
// mistura de um garçom nunca aparecem para outro, nem em outro bar.
app.get('/api/garcom/atalhos', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const estabId = estabAtual();
  const favoritos = db.prepare(`SELECT pp.produto_id AS produtoId, p.nome AS produtoNome,
      p.categoria, p.precoCentavos, pp.ultima_opcao AS opcao
    FROM preferencias_produto pp
    JOIN produtos p ON p.id=pp.produto_id AND p.estabelecimento_id=pp.estabelecimento_id
    WHERE pp.usuario_id=? AND pp.estabelecimento_id=? AND pp.favorito=1 AND p.ativo=1
    ORDER BY pp.atualizado_em DESC, p.nome`).all(req.usuario.id, estabId);
  // Recentes reais: últimos itens ATIVOS lançados pelo próprio usuário
  // (cancelado/transferido fora), agrupados por produto+opção, máx. 8.
  // qtd = quantidade do lançamento mais recente daquele produto+opção.
  const recentes = [];
  const vistos = new Set();
  const ultimos = db.prepare(`SELECT i.produto_id, i.qtd, i.obs, i.hora, p.nome AS produtoNome
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.estabelecimento_id=? AND i.lancadoPor=? AND i.status='ATIVO' AND p.ativo=1
    ORDER BY i.id DESC LIMIT 200`).all(estabId, req.usuario.login);
  for (const i of ultimos) {
    const opcao = opcaoDoItem(i);
    const chaveGrupo = i.produto_id + '|' + opcao;
    if (vistos.has(chaveGrupo)) continue;
    vistos.add(chaveGrupo);
    recentes.push({ produtoId: i.produto_id, produtoNome: i.produtoNome, opcao, qtd: i.qtd, ultimaEm: i.hora });
    if (recentes.length >= 8) break;
  }
  const ultimasMisturas = {};
  for (const r of db.prepare(`SELECT pp.produto_id, pp.ultima_opcao FROM preferencias_produto pp
      JOIN produtos p ON p.id=pp.produto_id AND p.estabelecimento_id=pp.estabelecimento_id
      WHERE pp.usuario_id=? AND pp.estabelecimento_id=? AND pp.ultima_opcao IS NOT NULL
        AND pp.ultima_opcao<>'' AND p.ativo=1`).all(req.usuario.id, estabId))
    ultimasMisturas[r.produto_id] = r.ultima_opcao;
  res.json({ favoritos, recentes, ultimasMisturas });
});
app.post('/api/garcom/favoritos/:produtoId', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const produto = db.prepare('SELECT * FROM produtos WHERE id=? AND ativo=1 AND estabelecimento_id=?')
    .get(Number(req.params.produtoId), estabAtual());
  if (!produto) return res.status(404).json({ erro: 'Produto não encontrado.' });
  let favorito;
  if (req.body?.favorito === undefined) {
    const atual = db.prepare('SELECT favorito FROM preferencias_produto WHERE usuario_id=? AND produto_id=?')
      .get(req.usuario.id, produto.id);
    favorito = !(atual && atual.favorito);
  } else if (typeof req.body.favorito === 'boolean') favorito = req.body.favorito;
  else return res.status(400).json({ erro: 'Informe favorito como true ou false (ou omita para alternar).' });
  db.prepare(`INSERT INTO preferencias_produto
      (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
      VALUES (?,?,?,?,NULL,?)
    ON CONFLICT(usuario_id, produto_id) DO UPDATE SET
      estabelecimento_id=excluded.estabelecimento_id,
      favorito=excluded.favorito, atualizado_em=excluded.atualizado_em`)
    .run(req.usuario.id, estabAtual(), produto.id, favorito ? 1 : 0, agora());
  res.json({ ok: true, produtoId: produto.id, favorito });
});

// ---------------- v3: última rodada / repetir rodada ----------------
// Última rodada ATIVA lançada pelo próprio usuário na comanda:
// agrupa por rodada_id; item legado (sem rodada_id) agrupa pela
// mesma hora do lançamento mais recente. Preços são os ATUAIS do
// catálogo (repetir relança pelo preço de hoje).
function ultimaRodadaDoAutor(numero, login, estabelecimentoId) {
  const itens = db.prepare(`SELECT i.*, p.nome AS produtoNome, p.precoCentavos AS precoAtualCentavos,
      p.ativo AS produtoAtivo, p.opcoes AS produtoOpcoes, p.estoque AS produtoEstoque, p.categoria
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.comanda_numero=? AND i.estabelecimento_id=? AND i.status='ATIVO' AND i.lancadoPor=?
    ORDER BY i.id DESC`).all(numero, estabelecimentoId, login);
  if (!itens.length) return null;
  const topo = itens[0];
  const grupo = topo.rodada_id
    ? itens.filter(i => i.rodada_id === topo.rodada_id)
    : itens.filter(i => !i.rodada_id && i.hora === topo.hora);
  const agregados = new Map();
  for (const i of grupo) {
    const opcao = opcaoDoItem(i);
    const k = i.produto_id + '|' + opcao;
    if (!agregados.has(k)) agregados.set(k, {
      produtoId: i.produto_id, produtoNome: i.produtoNome, opcao, qtd: 0,
      precoUnitCentavos: i.precoAtualCentavos, produtoAtivo: !!i.produtoAtivo,
      produtoOpcoes: i.produtoOpcoes, produtoEstoque: i.produtoEstoque, categoria: i.categoria,
    });
    agregados.get(k).qtd += i.qtd;
  }
  const lista = [...agregados.values()].map(a => ({
    ...a, subtotalCentavos: a.qtd * a.precoUnitCentavos,
  }));
  return {
    rodadaId: topo.rodada_id || null, ultimaEm: topo.hora, itens: lista,
    totalCentavos: lista.reduce((s2, a) => s2 + a.subtotalCentavos, 0),
  };
}
app.get('/api/comandas/:numero/ultima-rodada', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const numero = Number(req.params.numero);
  const c = db.prepare('SELECT numero FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabAtual());
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  const rodada = ultimaRodadaDoAutor(numero, req.usuario.login, estabAtual());
  if (!rodada)
    return res.status(404).json({ erro: 'Você ainda não lançou nenhuma rodada ativa nesta comanda.' });
  res.json({
    ok: true, comandaNumero: numero, rodadaId: rodada.rodadaId, ultimaEm: rodada.ultimaEm,
    itens: rodada.itens.map(({ produtoAtivo, produtoOpcoes, produtoEstoque, categoria, ...resto }) => resto),
    totalCentavos: rodada.totalCentavos,
  });
});
app.post('/api/comandas/:numero/repetir-rodada', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const chave = req.body?.chaveIdempotencia;
  if (!chaveIdempotenciaValida(chave))
    return res.status(400).json({ erro: 'chaveIdempotencia é obrigatória para repetir a rodada.' });
  const numero = Number(req.params.numero);
  // Dedupe antes das validações: reenvio devolve a rodada já lançada.
  const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
    .get(req.usuario.login, chave, estabAtual());
  if (ja) {
    if (ja.comanda_numero !== numero)
      return res.status(409).json({ erro: 'Chave de idempotência já usada em outra comanda. Gere uma nova chave.' });
    const primeiro = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
      .get(ja.item_id, estabAtual());
    if (!primeiro || primeiro.status !== 'ATIVO')
      return res.status(409).json({ erro: 'Esta rodada já foi desfeita ou cancelada.' });
    const itensRodada = primeiro && primeiro.rodada_id
      ? db.prepare(`SELECT * FROM itens WHERE rodada_id=? AND lancadoPor=? AND estabelecimento_id=? ORDER BY id`)
          .all(primeiro.rodada_id, req.usuario.login, estabAtual())
      : (primeiro ? [primeiro] : []);
    return res.json({
      ok: true, duplicado: true, rodadaId: primeiro?.rodada_id || null,
      itens: itensRodada.map(i => ({ itemId: i.id, produtoId: i.produto_id, qtd: i.qtd, opcao: opcaoDoItem(i) })),
      totalCentavos: itensRodada.reduce((s2, i) => s2 + i.qtd * i.precoUnitCentavos, 0),
      comanda: comandaComItens(ja.comanda_numero),
    });
  }
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabAtual());
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (c.status !== 'ABERTA')
    return res.status(409).json({ erro: `Comanda #${c.numero} não está aberta (status ${c.status}). A rodada não foi repetida.` });
  const rodada = ultimaRodadaDoAutor(numero, req.usuario.login, estabAtual());
  if (!rodada)
    return res.status(404).json({ erro: 'Você ainda não lançou nenhuma rodada ativa nesta comanda.' });
  // Valida TUDO antes de gravar (tudo ou nada): produto ativo, opção
  // ainda válida e estoque total por produto.
  const estoqueNecessario = new Map();
  for (const a of rodada.itens) {
    if (!a.produtoAtivo)
      return res.status(409).json({ erro: `${a.produtoNome} está inativo e a rodada não foi repetida.` });
    const opcoes = (() => { try { return a.produtoOpcoes ? JSON.parse(a.produtoOpcoes) : []; } catch { return []; } })();
    if (opcoes.length > 0 && !opcoes.includes(a.opcao))
      return res.status(409).json({ erro: `A opção "${a.opcao}" não existe mais para ${a.produtoNome}. A rodada não foi repetida.` });
    if (a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO')
      estoqueNecessario.set(a.produtoId, (estoqueNecessario.get(a.produtoId) || 0) + a.qtd);
  }
  for (const [produtoId, qtd] of estoqueNecessario) {
    const a = rodada.itens.find(x => x.produtoId === produtoId);
    if (a.produtoEstoque < qtd)
      return res.status(400).json({ erro: `Estoque insuficiente para repetir a rodada: ${a.produtoNome} tem ${a.produtoEstoque} em estoque e a rodada precisa de ${qtd}. Nada foi lançado.` });
  }
  try {
    const resultado = db.transaction(() => {
      const jaTx = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
        .get(req.usuario.login, chave, estabAtual());
      if (jaTx) return { duplicado: true, itemId: jaTx.item_id, comandaNumero: jaTx.comanda_numero };
      const novoRodadaId = crypto.randomUUID();
      const lancados = [];
      for (const a of rodada.itens) {
        if (a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO')
          db.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=? AND estabelecimento_id=?')
            .run(a.qtd, a.produtoId, estabAtual());
        const obs = a.opcao ? `Opção: ${a.opcao}` : '';
        const r = db.prepare(`INSERT INTO itens
          (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, rodada_id, baixou_estoque)
          VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`)
          .run(numero, a.produtoId, a.qtd, a.precoUnitCentavos, obs, req.usuario.login, agora(), estabAtual(), novoRodadaId,
            a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO' ? 1 : 0);
        lancados.push({ itemId: Number(r.lastInsertRowid), produtoId: a.produtoId, qtd: a.qtd, opcao: a.opcao });
        gravarUltimaOpcao(req.usuario.id, estabAtual(), a.produtoId, a.opcao);
      }
      db.prepare(`INSERT INTO lancamentos_idempotentes
        (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?)`)
        .run(req.usuario.login, chave, lancados[0].itemId, numero, lancados[0].produtoId, agora(), estabAtual());
      registrar(`Rodada repetida na comanda #${numero} por ${req.usuario.login}: ${lancados.map(l => `${l.qtd}x produto ${l.produtoId}`).join(', ')} | Total ${fmtCentavos(rodada.totalCentavos)}`);
      return { duplicado: false, rodadaId: novoRodadaId, itens: lancados };
    })();
    if (resultado.duplicado) {
      const primeiro = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
        .get(resultado.itemId, estabAtual());
      const itensRodada = primeiro && primeiro.rodada_id
        ? db.prepare('SELECT * FROM itens WHERE rodada_id=? AND lancadoPor=? AND estabelecimento_id=? ORDER BY id')
            .all(primeiro.rodada_id, req.usuario.login, estabAtual())
        : (primeiro ? [primeiro] : []);
      return res.json({
        ok: true, duplicado: true, rodadaId: primeiro?.rodada_id || null,
        itens: itensRodada.map(i => ({ itemId: i.id, produtoId: i.produto_id, qtd: i.qtd, opcao: opcaoDoItem(i) })),
        totalCentavos: itensRodada.reduce((s2, i) => s2 + i.qtd * i.precoUnitCentavos, 0),
        comanda: comandaComItens(resultado.comandaNumero),
      });
    }
    res.status(201).json({
      ok: true, duplicado: false, rodadaId: resultado.rodadaId, itens: resultado.itens,
      totalCentavos: rodada.totalCentavos, comanda: comandaComItens(numero),
    });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao repetir rodada (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao repetir a rodada (transação revertida).' });
  }
});

// ---------------- v3: desfazer lançamento (até 30s, só o autor) ----------------
// hora é gravada por agora() em UTC sem Z ("AAAA-MM-DD HH:MM:SS");
// a comparação recoloca o Z — mesma convenção das sessões.
app.post('/api/itens/:id/desfazer', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
    .get(Number(req.params.id), estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item não encontrado.' });
  if (item.lancadoPor !== req.usuario.login)
    return res.status(403).json({ erro: 'Só quem lançou o item pode desfazer o lançamento.' });
  if (item.status !== 'ATIVO')
    return res.status(409).json({ erro: 'Este item já foi cancelado ou transferido e não pode ser desfeito.' });
  if (item.pago)
    return res.status(409).json({ erro: 'Item já pago em pagamento parcial não pode ser desfeito.' });
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(item.comanda_numero, estabAtual());
  if (!c || c.status !== 'ABERTA')
    return res.status(409).json({ erro: 'A comanda não está aberta e o lançamento não pode ser desfeito.' });
  const lancadoEm = new Date(String(item.hora).replace(' ', 'T') + 'Z').getTime();
  if (!lancadoEm || Date.now() - lancadoEm > DESFAZER_JANELA_MS)
    return res.status(409).json({ erro: 'Passou da janela de 30 segundos para desfazer. Peça o cancelamento ao caixa.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?')
    .get(item.produto_id, estabAtual());
  try {
    db.transaction(() => {
      const upd = db.prepare(`UPDATE itens SET status='CANCELADO', cancelado_em=?,
          obs=COALESCE(obs,'') || ' | desfeito pelo autor em até 30s'
        WHERE id=? AND estabelecimento_id=? AND status='ATIVO' AND pago=0`)
        .run(agora(), item.id, estabAtual());
      if (upd.changes === 0) throw erroHttp(409, 'Este item não pode mais ser desfeito.');
      if (p && (item.baixou_estoque === 1 || (item.baixou_estoque == null && controlaEstoque(p))))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?')
          .run(item.qtd, p.id, estabAtual());
      registrar(`Item #${item.id} ${item.qtd}x ${p ? p.nome : 'produto ' + item.produto_id} DESFEITO na comanda #${item.comanda_numero} por ${req.usuario.login} (janela de 30s, estoque devolvido)`);
    })();
    res.json({ ok: true, itemId: item.id, comanda: comandaComItens(item.comanda_numero) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(`[${new Date().toISOString()}] Falha ao desfazer (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao desfazer o lançamento (transação revertida).' });
  }
});

// Transferir — preserva o precoUnitCentavos ORIGINAL, em transação.
app.post('/api/comandas/:numero/transferir', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.body?.destinoNumero, 'ABERTA', estabAtual());
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND comanda_numero=? AND status=? AND estabelecimento_id=?').get(req.body?.itemId, origem.numero, 'ATIVO', estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item inválido.' });
  if (item.pago) return res.status(400).json({ erro: 'Item já pago em pagamento parcial não pode ser transferido.' });
  const qtd = Number(req.body?.qtd);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > item.qtd) return res.status(400).json({ erro: 'Quantidade inválida.' });
  try {
    db.transaction(() => {
      if (qtd === item.qtd) db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=? AND estabelecimento_id=?").run(item.id, estabAtual());
      else db.prepare('UPDATE itens SET qtd=qtd-? WHERE id=? AND estabelecimento_id=?').run(qtd, item.id, estabAtual());
      db.prepare(`INSERT INTO itens
        (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque)
        VALUES (?,?,?,?,?,'ATIVO',?,?,?,?)`).run(dest.numero, item.produto_id, qtd, item.precoUnitCentavos,
          // " | " separa da opção: opcaoDoItem lê "Opção: X" limpo.
          (item.obs ? item.obs + ' | ' : '') + `transferido da #${origem.numero}`,
          req.usuario.login, agora(), estabAtual(), item.baixou_estoque);
      registrar(`Transferência: ${qtd}x da comanda #${origem.numero} para #${dest.numero} por ${req.usuario.login}`);
    })();
    res.json({ ok: true, destino: comandaComItens(dest.numero) });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao transferir (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao transferir (transação revertida).' });
  }
});

// Juntar — move todos os itens ativos, preservando preço, em transação.
app.post('/api/comandas/:numero/juntar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.body?.destinoNumero, 'ABERTA', estabAtual());
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const ativos = db.prepare("SELECT * FROM itens WHERE comanda_numero=? AND status='ATIVO' AND estabelecimento_id=?").all(origem.numero, estabAtual());
  if (ativos.some(i => i.pago))
    return res.status(400).json({ erro: 'Comanda com item já pago em pagamento parcial não pode ser juntada.' });
  try {
    db.transaction(() => {
      for (const i of ativos) {
        db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=? AND estabelecimento_id=?").run(i.id, estabAtual());
        db.prepare(`INSERT INTO itens
          (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque, rodada_id)
          VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`).run(dest.numero, i.produto_id, i.qtd, i.precoUnitCentavos,
            (i.obs ? i.obs + ' | ' : '') + `juntado da #${origem.numero}`,
            i.lancadoPor, agora(), estabAtual(), i.baixou_estoque, i.rodada_id);
      }
      db.prepare("UPDATE comandas SET status='FECHADA', fechamento=?, formaPagamento=?, totalFinalCentavos=0 WHERE numero=? AND estabelecimento_id=?")
        .run(agora(), `JUNTADA A #${dest.numero}`, origem.numero, estabAtual());
      registrar(`Comandas juntadas: #${origem.numero} -> #${dest.numero} (${ativos.length} itens) por ${req.usuario.login}`);
    })();
    res.json({ ok: true, movidos: ativos.length });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao juntar (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao juntar (transação revertida).' });
  }
});

// ---------------- Fechamento profissional (FASE 2) ----------------
// Divisão igual por pessoa: cálculo puro (não registra nada). O resto
// da divisão em centavos vai 1 centavo a mais para as primeiras
// pessoas, e os valores exatos são devolvidos/exibidos.
app.post('/api/comandas/:numero/divisao', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  const pessoas = Number(req.body?.pessoas);
  if (!Number.isInteger(pessoas) || pessoas < 1 || pessoas > 100)
    return res.status(400).json({ erro: 'Informe o número de pessoas (inteiro de 1 a 100).' });
  try {
    const { taxaCentavos, percentual } = calcularTaxa(req.body, c.subtotalRestanteCentavos);
    const descontoCentavos = descontoValido(req.body, c.subtotalRestanteCentavos + taxaCentavos);
    const totalCentavos = c.subtotalRestanteCentavos + taxaCentavos - descontoCentavos;
    const base = Math.floor(totalCentavos / pessoas);
    const resto = totalCentavos - base * pessoas;
    const valoresPorPessoaCentavos = Array.from({ length: pessoas }, (_, i) => base + (i < resto ? 1 : 0));
    res.json({
      numero: c.numero, pessoas, subtotalCentavos: c.subtotalRestanteCentavos,
      taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, totalCentavos, valoresPorPessoaCentavos,
      restoCentavos: resto,
    });
  } catch (e) { res.status(e.status || 500).json({ erro: e.message }); }
});

// Seleção de itens para divisão: valida e soma (itens ativos e ainda
// não pagos desta comanda). Compartilhado pelo cálculo e pelo
// pagamento parcial.
function selecionarItens(c, itemIds) {
  if (!Array.isArray(itemIds) || itemIds.length === 0)
    throw erroHttp(400, 'Selecione pelo menos um item.');
  const unicos = [...new Set(itemIds.map(Number))];
  const itens = unicos.map(id => c.itens.find(i => i.id === id));
  if (itens.some(i => !i || i.status !== 'ATIVO'))
    throw erroHttp(400, 'Seleção contém item que não está ativo nesta comanda.');
  if (itens.some(i => i.pago))
    throw erroHttp(400, 'Seleção contém item já pago em pagamento parcial.');
  return itens;
}
// Divisão por itens — só cálculo: subtotal da seleção + taxa
// proporcional (percentual vigente ou o informado) - desconto.
app.post('/api/comandas/:numero/divisao-itens', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  try {
    const itens = selecionarItens(c, req.body?.itemIds);
    const subtotalCentavos = itens.reduce((s2, i) => s2 + i.subtotalCentavos, 0);
    const { taxaCentavos, percentual } = calcularTaxa(req.body, subtotalCentavos);
    const descontoCentavos = descontoValido(req.body, subtotalCentavos + taxaCentavos);
    res.json({
      numero: c.numero,
      itens: itens.map(i => ({ id: i.id, produtoNome: i.produtoNome, qtd: i.qtd, precoUnitCentavos: i.precoUnitCentavos, subtotalCentavos: i.subtotalCentavos, obs: i.obs })),
      subtotalCentavos, taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, totalCentavos: subtotalCentavos + taxaCentavos - descontoCentavos,
    });
  } catch (e) { res.status(e.status || 500).json({ erro: e.message }); }
});

// Pagamento parcial da seleção (decisão FASE 2: cálculo E registro).
// Os itens selecionados ficam marcados como pagos; o fechamento
// depois cobra só o restante (subtotal/taxa dos itens não pagos).
// O totalFinal da comanda soma parciais + fechamento. Item pago não
// pode ser transferido/juntado/cancelado de novo pela seleção.
app.post('/api/comandas/:numero/pagamento-parcial', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const op = operacaoJaFeita(req, 'PAGAMENTO_PARCIAL', req.params.numero);
  if (op.erro) return res.status(400).json({ erro: op.erro });
  if (op.erro409) return res.status(409).json({ erro: op.erro409 });
  if (op.duplicado) return res.status(200).json({ ...(op.resultado || { ok: true }), duplicado: true });
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  try {
    const itens = selecionarItens(c, req.body?.itemIds);
    const subtotalCentavos = itens.reduce((s2, i) => s2 + i.subtotalCentavos, 0);
    const { taxaCentavos } = calcularTaxa(req.body, subtotalCentavos);
    const descontoCentavos = descontoValido(req.body, subtotalCentavos + taxaCentavos);
    const totalCentavos = subtotalCentavos + taxaCentavos - descontoCentavos;
    const { parcelas, trocoCentavos, clienteId } = processarParcelas(req.body, totalCentavos);
    db.transaction(() => {
      const ids = gravarParcelas(c.numero, parcelas, 'PARCIAL_SELECAO',
        { subtotalCentavos, taxaServicoCentavos: taxaCentavos, descontoCentavos }, req.usuario.login);
      const marca = db.prepare('UPDATE itens SET pago=1, pagamentoId=? WHERE id=? AND estabelecimento_id=?');
      for (const i of itens) marca.run(ids[0] ?? null, i.id, estabAtual());
      if (clienteId) db.prepare('UPDATE comandas SET clienteId=? WHERE numero=? AND estabelecimento_id=?').run(clienteId, c.numero, estabAtual());
      registrar(`Pagamento parcial comanda #${c.numero}: ${itens.length} item(ns), total ${fmtCentavos(totalCentavos)} (${parcelas.map(pg => `${pg.forma} ${fmtCentavos(pg.valorCentavos)}`).join(' + ') || 'sem pagamento'}) por ${req.usuario.login}`);
    })();
    const resultadoParcial = {
      ok: true, subtotalCentavos, taxaServicoCentavos: taxaCentavos, descontoCentavos,
      totalCentavos, trocoCentavos, parcelas, comanda: comandaComItens(c.numero),
    };
    gravarOperacaoIdempotente(req, op.chave, 'PAGAMENTO_PARCIAL', c.numero, resultadoParcial);
    res.status(201).json(resultadoParcial);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(`[${new Date().toISOString()}] Falha no pagamento parcial (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha no pagamento parcial (transação revertida).' });
  }
});

// Fechar — taxa ajustável (% ou valor, padrão das configurações),
// desconto em centavos, pagamento simples ou misto (parcelas),
// fiado só com cliente e dentro do limite. Em transação.
app.post('/api/comandas/:numero/fechar', auth, exigir('CAIXA', 'ADMINISTRADOR'), async (req, res) => {
  const op = operacaoJaFeita(req, 'FECHAMENTO', req.params.numero);
  if (op.erro) return res.status(400).json({ erro: op.erro });
  if (op.erro409) return res.status(409).json({ erro: op.erro409 });
  if (op.duplicado) return res.status(200).json({ ...(op.resultado || { ok: true }), duplicado: true });
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  // Comanda vazia (aberta por engano) ou só com itens de preço zero
  // fecha como SEM_PAGAMENTO total 0 — antes ficava presa para sempre.
  try {
    const subRestante = c.subtotalRestanteCentavos;
    const { taxaCentavos, percentual } = calcularTaxa(req.body, subRestante);
    const descontoCentavos = descontoValido(req.body, subRestante + taxaCentavos);
    const totalDevidoCentavos = subRestante + taxaCentavos - descontoCentavos;
    const { parcelas, trocoCentavos, clienteId } = processarParcelas(req.body, totalDevidoCentavos);
    const formas = [...new Set(parcelas.map(pg => pg.forma))];
    const forma = formas.length === 0 ? 'SEM_PAGAMENTO' : formas.length === 1 ? formas[0] : 'MISTO';
    const totalGeralCentavos = c.valorPagoParcialCentavos + totalDevidoCentavos;
    // Taxa/desconto totais da comanda somam parciais + fechamento.
    const taxaTotalCentavos = taxaCentavos + somaDistintaParciais(c, 'taxaServicoCentavos');
    const descontoTotalCentavos = descontoCentavos + somaDistintaParciais(c, 'descontoCentavos');
    db.transaction(() => {
      gravarParcelas(c.numero, parcelas, 'FECHAMENTO',
        { subtotalCentavos: subRestante, taxaServicoCentavos: taxaCentavos, descontoCentavos }, req.usuario.login);
      db.prepare(`UPDATE comandas SET status='FECHADA', fechamento=?, descontoCentavos=?,
        formaPagamento=?, totalFinalCentavos=?, taxaServicoCentavos=?, taxaServicoPercentual=?,
        clienteId=COALESCE(?, clienteId) WHERE numero=? AND estabelecimento_id=?`)
        .run(agora(), descontoTotalCentavos, forma, totalGeralCentavos,
          taxaTotalCentavos, percentual, clienteId ?? null, c.numero, estabAtual());
      registrar(`Comanda #${c.numero} FECHADA | Total ${fmtCentavos(totalGeralCentavos)}${c.valorPagoParcialCentavos ? ` (parcial já pago ${fmtCentavos(c.valorPagoParcialCentavos)}, agora ${fmtCentavos(totalDevidoCentavos)})` : ''} | ${parcelas.map(pg => `${pg.forma} ${fmtCentavos(pg.valorCentavos)}`).join(' + ') || forma} | Taxa ${fmtCentavos(taxaTotalCentavos)} | Desconto ${fmtCentavos(descontoTotalCentavos)} | Por: ${req.usuario.login}`);
    })();
    // NFC-e (se configurada e automática): tenta DEPOIS do fechamento
    // gravado. Falha/timeout marca erro na comanda e NÃO desfaz nada.
    let nfce = null;
    const cfgNfce = configNfce();
    if (cfgNfce.ativo && cfgNfce.emitirAutomaticoAoFechar)
      nfce = await tentarEmitirNfce(c.numero, estabAtual(), req.usuario.login);
    const resultadoFechar = {
      ok: true, nfce, totalCentavos: totalDevidoCentavos, totalGeralCentavos,
      subtotalCentavos: c.subtotalCentavos, subtotalRestanteCentavos: subRestante,
      taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, trocoCentavos, forma, parcelas,
      imprimirAutomatico: configCasa().imprimirAutomaticoAoFechar,
      comanda: comandaComItens(c.numero),
    };
    gravarOperacaoIdempotente(req, op.chave, 'FECHAMENTO', c.numero, resultadoFechar);
    res.json(resultadoFechar);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(`[${new Date().toISOString()}] Falha ao fechar (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao fechar (transação revertida).' });
  }
});
// Taxa/desconto de um pagamento parcial são gravados em cada parcela
// dele; para somar sem duplicar, agrupa pelo grupo_id do ato (v3.1.0;
// legado sem grupo cai no agrupamento por data/valores).
function somaDistintaParciais(c, campo) {
  const vistos = new Set();
  let soma = 0;
  for (const pg of c.pagamentos.filter(x => x.tipo === 'PARCIAL_SELECAO')) {
    const chave = pg.grupo_id || [pg.data, pg.subtotalCentavos, pg.taxaServicoCentavos, pg.descontoCentavos].join('|');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    soma += pg[campo] ?? 0;
  }
  return soma;
}

// ---------------- MINHAS VENDAS (só as suas) ----------------
// BASE DA COMISSÃO (mudou com a regra da portaria):
// antes era o totalFinal das comandas cujo responsavel era o garçom.
// Agora quem abre a comanda é a portaria, então o responsavel NÃO é
// mais o garçom. A comissão é sobre a soma dos SUBTOTAIS (qtd x
// precoUnitCentavos) dos itens ATIVOS lançados por este garçom (lancadoPor =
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
  const taxa = taxaDoUsuario(u);
  const mes = mesLocalAtual(); // mês do relógio do bar
  // Exclui JUNTADA e qualquer comanda com parcela FIADO (mesmo mista):
  // decisão FASE 2 — se parte foi fiado, a comanda inteira sai da base.
  const fechadas = db.prepare(`
    SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' AND formaPagamento <> 'FIADO'
    AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=comandas.numero
      AND pg.estabelecimento_id=comandas.estabelecimento_id AND pg.forma='FIADO')
    AND substr(datetime(fechamento, ?),1,7)=?
    ORDER BY fechamento`).all(estabAtual(), FUSO_SQL, mes);
  const historico = [];
  let totalCentavos = 0;
  const porDia = {};
  for (const c of fechadas) {
    const sub = db.prepare(`
      SELECT COALESCE(SUM(qtd * precoUnitCentavos), 0) AS sub
      FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND status='ATIVO' AND lancadoPor=?`)
      .get(c.numero, estabAtual(), u.login).sub;
    if (!sub || sub <= 0) continue;
    totalCentavos += sub;
    const dia = dataLocalDe(c.fechamento);
    porDia[dia] = (porDia[dia] || 0) + sub;
    historico.push({ ...c, subtotalGarcomCentavos: sub });
  }
  res.json({
    garcom: u.login, mes, taxaComissao: taxa, totalVendidoCentavos: totalCentavos,
    comandasAtendidas: historico.length,
    comissaoCentavos: percentualEmCentavos(totalCentavos, taxa),
    vendasPorDiaCentavos: porDia, historico,
    base: 'Soma dos subtotais dos itens ATIVOS lançados pelo garçom nas comandas FECHADAS no mês atual, excluindo juntadas e comandas com pagamento fiado (mesmo misto). Taxa de serviço e desconto NÃO entram na base (sem rateio do total final).',
  });
});

// ---------------- Relatórios (CAIXA/ADMIN) ----------------
app.get('/api/relatorios', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const funcionario = req.query.funcionario;
  let comandas = db.prepare('SELECT * FROM comandas WHERE estabelecimento_id=? ORDER BY numero').all(estabAtual());
  if (funcionario) comandas = comandas.filter(c => c.responsavel === funcionario);
  // Período (dias locais do bar): abertas pela abertura, fechadas SÓ
  // pelo fechamento — somar dias não dobra a receita.
  const temPeriodo = periodo.de || periodo.ate;
  const abertas = comandas.filter(c => c.status === 'ABERTA'
    && (!temPeriodo || noPeriodo(c.abertura, periodo.de, periodo.ate)));
  const fechadas = comandas.filter(c => c.status === 'FECHADA'
    && !String(c.formaPagamento || '').startsWith('JUNTADA')
    && (!temPeriodo || noPeriodo(c.fechamento, periodo.de, periodo.ate)));
  // Por forma: soma das PARCELAS (pagamento misto entra dividido).
  // Comanda antiga sem parcelas (migrada) usa forma/total da comanda.
  const porFormaCentavos = {};
  for (const c of fechadas) {
    const parcelas = pagamentosDaComanda(c.numero);
    if (parcelas.length) {
      for (const pg of parcelas) porFormaCentavos[pg.forma] = (porFormaCentavos[pg.forma] || 0) + pg.valorCentavos;
    } else if (c.formaPagamento) {
      porFormaCentavos[c.formaPagamento] = (porFormaCentavos[c.formaPagamento] || 0) + c.totalFinalCentavos;
    }
  }
  const cancelados = db.prepare(`SELECT i.*, p.nome AS produtoNome FROM itens i
    JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='CANCELADO' AND i.estabelecimento_id=?`).all(estabAtual())
    .filter(i => !funcionario || i.lancadoPor === funcionario)
    .filter(i => !temPeriodo || noPeriodo(i.cancelado_em, periodo.de, periodo.ate))
    .map(i => ({ ...i, pago: !!i.pago, subtotalCentavos: i.qtd * i.precoUnitCentavos }));
  res.json({
    abertas: { qtd: abertas.length, totalParcialCentavos: abertas.reduce((s2, c) => s2 + comandaComItens(c.numero).subtotalRestanteCentavos, 0) },
    fechadas: { qtd: fechadas.length, totalCentavos: fechadas.reduce((s2, c) => s2 + c.totalFinalCentavos, 0), porFormaCentavos },
    cancelados: { qtd: cancelados.length, valorCentavos: cancelados.reduce((s2, i) => s2 + i.subtotalCentavos, 0), itens: cancelados },
    caixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0,
  });
});

app.get('/api/historico', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id DESC LIMIT 200').all(estabAtual()));
});

// ---------------- Usuários (só ADMIN) ----------------
app.get('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY id').all(estabAtual()).map(publico));
});

app.post('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  // Login é único global: admin de demonstração não pode reservar
  // logins (nem travar o setup do dono) — a demo já tem os 4 perfis.
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não cria usuários. Entre com os perfis de demonstração.' });
  const { nome, senha, perfil, taxaComissao } = req.body || {};
  if (!textoCurto(nome, 80) || (nome !== undefined && nome !== null && typeof nome !== 'string'))
    return res.status(400).json({ erro: 'Nome do usuário até 80 caracteres.' });
  if (taxaComissao !== undefined && taxaComissao !== null && !taxaComissaoValida(taxaComissao))
    return res.status(400).json({ erro: 'taxaComissao inválida: percentual entre 0 e 100.' });
  const login = normalizarLogin(req.body?.login);
  if (!['GARCOM', 'CAIXA', 'ADMINISTRADOR', 'PORTARIA'].includes(perfil)) return res.status(400).json({ erro: 'Perfil inválido.' });
  if (!loginValido(login))
    return res.status(400).json({ erro: 'Login inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!senhaValida(senha, perfil))
    return res.status(400).json({ erro: `Senha precisa de no mínimo ${senhaMinima(perfil)} caracteres para o perfil ${perfil}.` });
  if (db.prepare('SELECT * FROM usuarios WHERE login=?').get(login)) return res.status(409).json({ erro: 'Login já existe.' });
  const { salt, hash } = criarHash(senha);
  const taxa = taxaComissao ?? configCasa().comissaoPadraoPercentual; // 0% é válido
  const r = db.prepare(`INSERT INTO usuarios
    (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, trocarSenha, estabelecimento_id)
    VALUES (?,?,?,?,?,1,?,1,?)`)
    .run(nome || login, login, hash, salt, perfil, taxa, estabAtual());
  registrar(`Usuário criado: ${login} (${perfil}) por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.status(201).json(publico(db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual())));
});

app.put('/api/usuarios/:id/ativo', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  if (u.id === req.usuario.id) return res.status(400).json({ erro: 'Você não pode desativar a si mesmo.' });
  db.prepare('UPDATE usuarios SET ativo=? WHERE id=? AND estabelecimento_id=?').run(req.body?.ativo ? 1 : 0, u.id, estabAtual());
  registrar(`Usuário ${u.login} ${req.body?.ativo ? 'ativado' : 'desativado'} por ${req.usuario.login}`);
  res.json(publico(db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(u.id, estabAtual())));
});

app.post('/api/usuarios/:id/desbloquear', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  db.prepare('UPDATE usuarios SET bloqueado=0, bloqueado_ate=NULL, tentativas=0 WHERE id=?').run(u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id);
  registrar(`Usuário ${u.login} desbloqueado por ${req.usuario.login}`);
  res.json({ ok: true });
});

app.post('/api/usuarios/:id/redefinir-senha', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  const nova = req.body?.novaSenha;
  if (!senhaValida(nova, u.perfil))
    return res.status(400).json({ erro: `Nova senha precisa de no mínimo ${senhaMinima(u.perfil)} caracteres para o perfil ${u.perfil}.` });
  const { salt, hash } = criarHash(nova);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, tentativas=0, bloqueado=0, bloqueado_ate=NULL, trocarSenha=1 WHERE id=?').run(hash, salt, u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id); // expulsa sessão antiga
  registrar(`Senha redefinida: ${u.login} por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.json({ ok: true });
});

app.get('/api/caixa', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json({ totalCaixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0 });
});

// ---------------- Configurações da casa (só ADMIN) ----------------
// Ler/editar é só do ADMIN. O efeito (taxa padrão, nome/texto do
// recibo, imprimir automático) chega às outras telas pela
// configEfetiva da comanda e pelo recibo — sem abrir esta rota.
app.get('/api/configuracoes', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json({ ...configCasa(), estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});
app.put('/api/configuracoes', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nomeBar, taxaServicoPadraoPercentual, comissaoPadraoPercentual, textoRecibo, imprimirAutomaticoAoFechar } = req.body || {};
  const pctValido = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
  if (nomeBar !== undefined && (typeof nomeBar !== 'string' || !nomeBar.trim() || nomeBar.length > 80))
    return res.status(400).json({ erro: 'Nome do bar inválido.' });
  if (taxaServicoPadraoPercentual !== undefined && !pctValido(taxaServicoPadraoPercentual))
    return res.status(400).json({ erro: 'Taxa de serviço padrão inválida: percentual entre 0 e 100.' });
  if (comissaoPadraoPercentual !== undefined && !pctValido(comissaoPadraoPercentual))
    return res.status(400).json({ erro: 'Comissão padrão inválida: percentual entre 0 e 100.' });
  if (textoRecibo !== undefined && (typeof textoRecibo !== 'string' || textoRecibo.length > 300))
    return res.status(400).json({ erro: 'Texto do recibo inválido (máx. 300 caracteres).' });
  if (imprimirAutomaticoAoFechar !== undefined && typeof imprimirAutomaticoAoFechar !== 'boolean')
    return res.status(400).json({ erro: 'imprimirAutomaticoAoFechar deve ser true ou false.' });
  db.transaction(() => {
    if (nomeBar !== undefined) setConfig('nomeBar', nomeBar.trim());
    if (taxaServicoPadraoPercentual !== undefined) setConfig('taxaServicoPadraoPercentual', String(taxaServicoPadraoPercentual));
    if (comissaoPadraoPercentual !== undefined) {
      setConfig('comissaoPadraoPercentual', String(comissaoPadraoPercentual));
      setConfig('taxaComissao', String(comissaoPadraoPercentual)); // chave antiga em sincronia
    }
    if (textoRecibo !== undefined) setConfig('textoRecibo', textoRecibo);
    if (imprimirAutomaticoAoFechar !== undefined) setConfig('imprimirAutomaticoAoFechar', imprimirAutomaticoAoFechar ? '1' : '0');
    registrar(`Configurações da casa atualizadas por ${req.usuario.login}`);
  })();
  res.json({ ...configCasa(), estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});

// ---------------- Clientes e fiado (ADMIN/CAIXA) ----------------
// Garçom e portaria não acessam clientes nem fiado (403 no servidor).
function clientePublico(cl) {
  return { ...cl, ativo: !!cl.ativo, saldoFiadoCentavos: saldoFiadoCentavos(cl.id) };
}
app.get('/api/clientes', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  res.json(db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual()).map(clientePublico));
});
app.post('/api/clientes', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const { nome, telefone, limiteFiadoCentavos, cpf } = req.body || {};
  if (!nome || !String(nome).trim()) return res.status(400).json({ erro: 'Nome do cliente é obrigatório.' });
  if (!textoCurto(nome, 80) || !textoCurto(telefone, 30))
    return res.status(400).json({ erro: 'Nome do cliente até 80 caracteres e telefone até 30.' });
  if (limiteFiadoCentavos !== undefined && !ehCentavosValido(limiteFiadoCentavos))
    return res.status(400).json({ erro: 'limiteFiadoCentavos precisa ser inteiro maior ou igual a zero.' });
  const r = db.prepare(`INSERT INTO clientes
    (nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, cpf)
    VALUES (?,?,?,1,?,?,?)`)
    .run(String(nome).trim(), telefone || '', limiteFiadoCentavos ?? 0, agora(), estabAtual(),
      cpf ? String(cpf).replace(/\D/g, '') : null);
  registrar(`Cliente cadastrado: ${String(nome).trim()} (limite fiado ${fmtCentavos(limiteFiadoCentavos ?? 0)}) por ${req.usuario.login}`);
  res.status(201).json(clientePublico(db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual())));
});
app.put('/api/clientes/:id', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const { nome, telefone, limiteFiadoCentavos, ativo, cpf } = req.body || {};
  if (!textoCurto(nome, 80) || !textoCurto(telefone, 30))
    return res.status(400).json({ erro: 'Nome do cliente até 80 caracteres e telefone até 30.' });
  if (limiteFiadoCentavos !== undefined && !ehCentavosValido(limiteFiadoCentavos))
    return res.status(400).json({ erro: 'limiteFiadoCentavos precisa ser inteiro maior ou igual a zero.' });
  db.prepare('UPDATE clientes SET nome=?, telefone=?, limiteFiadoCentavos=?, ativo=?, cpf=? WHERE id=? AND estabelecimento_id=?')
    .run(nome ?? cl.nome, telefone ?? cl.telefone, limiteFiadoCentavos ?? cl.limiteFiadoCentavos,
      ativo === undefined ? cl.ativo : (ativo ? 1 : 0),
      cpf === undefined ? cl.cpf : (cpf ? String(cpf).replace(/\D/g, '') : null), cl.id, estabAtual());
  registrar(`Cliente atualizado: ${nome ?? cl.nome} por ${req.usuario.login}`);
  res.json(clientePublico(db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(cl.id, estabAtual())));
});
// Extrato: débitos (parcelas FIADO) e baixas, em ordem, com saldo.
app.get('/api/clientes/:id/extrato', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const debitos = db.prepare(
    "SELECT id, comanda_numero, valorCentavos, registradoPor, data FROM pagamentos WHERE cliente_id=? AND forma='FIADO' AND estabelecimento_id=? ORDER BY data, id").all(cl.id, estabAtual())
    .map(d => ({ tipo: 'DEBITO', ...d }));
  const baixas = db.prepare(
    'SELECT id, comanda_numero, forma, valorCentavos, registradoPor, data, obs FROM fiado_baixas WHERE cliente_id=? AND estabelecimento_id=? ORDER BY data, id').all(cl.id, estabAtual())
    .map(b => ({ tipo: 'BAIXA', ...b }));
  const movimentos = [...debitos, ...baixas].sort((a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id);
  let saldo = 0;
  for (const m of movimentos) {
    saldo += m.tipo === 'DEBITO' ? m.valorCentavos : -m.valorCentavos;
    m.saldoAposCentavos = saldo;
    m.registradoPorNome = nomeDoLogin(m.registradoPor);
  }
  res.json({ cliente: clientePublico(cl), saldoFiadoCentavos: saldo, movimentos });
});
// Baixa de fiado: pagamento parcial ou total do saldo, com forma
// (fiado não baixa fiado), registro e quem registrou. Entra no caixa.
app.post('/api/clientes/:id/baixas', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const { valorCentavos, comandaNumero, obs } = req.body || {};
  if (!textoCurto(obs, 200))
    return res.status(400).json({ erro: 'Observação da baixa até 200 caracteres.' });
  const forma = String(req.body?.forma || '').toUpperCase();
  if (!FORMAS_PAGAMENTO.includes(forma) || forma === 'FIADO')
    return res.status(400).json({ erro: 'Forma da baixa inválida: use DINHEIRO, PIX, DEBITO ou CREDITO.' });
  if (!ehCentavosValido(valorCentavos, { permitirZero: false }))
    return res.status(400).json({ erro: 'valorCentavos da baixa precisa ser inteiro maior que zero.' });
  const saldo = saldoFiadoCentavos(cl.id);
  if (valorCentavos > saldo)
    return res.status(400).json({ erro: `Baixa de ${fmtCentavos(valorCentavos)} maior que o fiado em aberto de ${cl.nome} (${fmtCentavos(saldo)}).` });
  if (comandaNumero !== undefined && comandaNumero !== null
      && !db.prepare('SELECT numero FROM comandas WHERE numero=? AND estabelecimento_id=?').get(comandaNumero, estabAtual()))
    return res.status(404).json({ erro: 'Comanda informada não encontrada.' });
  const r = db.transaction(() => {
    const ins = db.prepare(`INSERT INTO fiado_baixas
      (cliente_id, comanda_numero, forma, valorCentavos, registradoPor, data, obs, estabelecimento_id)
      VALUES (?,?,?,?,?,?,?,?)`).run(cl.id, comandaNumero ?? null, forma, valorCentavos, req.usuario.login, agora(), obs || '', estabAtual());
    setConfig('totalCaixaCentavos', String((parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0) + valorCentavos));
    registrar(`Baixa de fiado: ${cl.nome} pagou ${fmtCentavos(valorCentavos)} (${forma}) — saldo ${fmtCentavos(saldo - valorCentavos)} | Por: ${req.usuario.login}`);
    return ins;
  })();
  res.status(201).json({
    ok: true, baixaId: Number(r.lastInsertRowid),
    saldoFiadoCentavos: saldoFiadoCentavos(cl.id), cliente: clientePublico(cl),
  });
});
// Relatório de fiado em aberto por cliente (só quem deve).
app.get('/api/fiado', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const clientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .map(clientePublico).filter(cl => cl.saldoFiadoCentavos > 0);
  res.json({
    clientes,
    totalAbertoCentavos: clientes.reduce((s2, cl) => s2 + cl.saldoFiadoCentavos, 0),
  });
});

// ---------------- Dashboard (ADMIN/CAIXA) ----------------
// Vendas = totalFinalCentavos das comandas FECHADAS no período
// (exclui JUNTADA). Fiado CONTA como venda pelo total fechado e é
// mostrado separado (fiado no período e fiado em aberto), porque a
// venda aconteceu — o que falta é receber.
function vendasNoPeriodo(de, ate) {
  const fechadas = db.prepare(`SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' ORDER BY fechamento`).all(estabAtual())
    .filter(c => noPeriodo(c.fechamento, de, ate));
  const totalCentavos = fechadas.reduce((s2, c) => s2 + c.totalFinalCentavos, 0);
  return {
    comandas: fechadas.length, totalCentavos,
    ticketMedioCentavos: fechadas.length ? Math.round(totalCentavos / fechadas.length) : 0,
    lista: fechadas,
  };
}
app.get('/api/dashboard', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const hoje = hojeLocal(); // dia do relógio do bar
  const dHoje = new Date(hoje + 'T00:00:00Z');
  const diaSemana = (dHoje.getUTCDay() + 6) % 7; // segunda = 0
  const segunda = new Date(dHoje.getTime() - diaSemana * 86400000).toISOString().slice(0, 10);
  const domingo = new Date(dHoje.getTime() + (6 - diaSemana) * 86400000).toISOString().slice(0, 10);
  const mes = hoje.slice(0, 7);
  const vHoje = vendasNoPeriodo(hoje, hoje);
  const vSemana = vendasNoPeriodo(segunda, domingo);
  const vMes = vendasNoPeriodo(mes + '-01', mes + '-31');
  const abertas = db.prepare("SELECT * FROM comandas WHERE status='ABERTA' AND estabelecimento_id=?").all(estabAtual())
    .map(c => comandaComItens(c.numero));
  // Top 5 produtos do mês (itens ativos de comandas fechadas no mês).
  const topProdutos = db.prepare(`
    SELECT p.id, p.nome, p.categoria, SUM(i.qtd) AS qtd,
           SUM(i.qtd * i.precoUnitCentavos) AS receitaCentavos
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA'
      AND c.formaPagamento NOT LIKE 'JUNTADA%' AND substr(datetime(c.fechamento, ?),1,7)=?
    GROUP BY p.id ORDER BY receitaCentavos DESC LIMIT 5`).all(estabAtual(), FUSO_SQL, mes);
  // Vendas por forma no mês, das parcelas (misto dividido).
  const porFormaCentavos = {};
  for (const c of vMes.lista) {
    const parcelas = pagamentosDaComanda(c.numero);
    if (parcelas.length) for (const pg of parcelas) porFormaCentavos[pg.forma] = (porFormaCentavos[pg.forma] || 0) + pg.valorCentavos;
    else if (c.formaPagamento) porFormaCentavos[c.formaPagamento] = (porFormaCentavos[c.formaPagamento] || 0) + c.totalFinalCentavos;
  }
  // Vendas/comissão por garçom no mês (mesma base do Minhas Vendas:
  // itens lançados, sem juntada e sem comanda com fiado).
  const garcons = db.prepare("SELECT * FROM usuarios WHERE perfil='GARCOM' AND estabelecimento_id=?").all(estabAtual());
  const porGarcom = garcons.map(g => {
    const baseCentavos = db.prepare(`
      SELECT COALESCE(SUM(i.qtd * i.precoUnitCentavos),0) AS s
      FROM itens i JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
      WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND i.lancadoPor=?
        AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
        AND c.formaPagamento <> 'FIADO'
        AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=c.numero
          AND pg.estabelecimento_id=c.estabelecimento_id AND pg.forma='FIADO')
        AND substr(datetime(c.fechamento, ?),1,7)=?`).get(estabAtual(), g.login, FUSO_SQL, mes).s;
    const taxa = taxaDoUsuario(g);
    return {
      login: g.login, nome: g.nome, vendasCentavos: baseCentavos,
      taxaComissao: taxa, comissaoCentavos: percentualEmCentavos(baseCentavos, taxa),
    };
  }).filter(g => g.vendasCentavos > 0).sort((a, b) => b.vendasCentavos - a.vendasCentavos);
  // v3: série diária dos últimos 7 dias (hoje incluso) p/ o gráfico.
  const vendasUltimos7Dias = [];
  {
    const porDia = new Map(db.prepare(`SELECT substr(datetime(fechamento, ?),1,10) AS dia,
        COALESCE(SUM(totalFinalCentavos),0) AS totalCentavos
      FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
        AND formaPagamento NOT LIKE 'JUNTADA%' AND substr(datetime(fechamento, ?),1,10)>=?
      GROUP BY dia`).all(FUSO_SQL, estabAtual(), FUSO_SQL,
        new Date(dHoje.getTime() - 6 * 86400000).toISOString().slice(0, 10))
      .map(r => [r.dia, r.totalCentavos]));
    for (let i = 6; i >= 0; i--) {
      const dia = new Date(dHoje.getTime() - i * 86400000).toISOString().slice(0, 10);
      vendasUltimos7Dias.push({ dia, totalCentavos: porDia.get(dia) || 0 });
    }
  }
  const estoqueBaixo = db.prepare('SELECT * FROM produtos WHERE ativo=1 AND estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .filter(pr => controlaEstoque(pr) && pr.estoque <= pr.estoqueMinimo)
    .map(pr => ({ id: pr.id, nome: pr.nome, categoria: pr.categoria, estoque: pr.estoque, estoqueMinimo: pr.estoqueMinimo }));
  const fiadoClientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=?').all(estabAtual())
    .map(cl => saldoFiadoCentavos(cl.id)).filter(v => v > 0);
  res.json({
    hoje: { data: hoje, comandas: vHoje.comandas, totalCentavos: vHoje.totalCentavos, ticketMedioCentavos: vHoje.ticketMedioCentavos },
    semana: { de: segunda, ate: domingo, comandas: vSemana.comandas, totalCentavos: vSemana.totalCentavos, ticketMedioCentavos: vSemana.ticketMedioCentavos },
    mes: { mes, comandas: vMes.comandas, totalCentavos: vMes.totalCentavos, ticketMedioCentavos: vMes.ticketMedioCentavos },
    abertas: {
      qtd: abertas.length,
      valorParcialCentavos: abertas.reduce((s2, c) => s2 + c.subtotalRestanteCentavos, 0),
    },
    topProdutos, porFormaCentavos, porGarcom, vendasUltimos7Dias,
    estoqueBaixo: { qtd: estoqueBaixo.length, produtos: estoqueBaixo },
    fiado: {
      abertoCentavos: fiadoClientes.reduce((s2, v) => s2 + v, 0),
      clientesDevendo: fiadoClientes.length,
      vendidoNoMesCentavos: porFormaCentavos.FIADO || 0,
    },
    caixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0,
  });
});

// Relatório de margem (só ADMIN — envolve custo): produtos vendidos
// no período, receita, custo estimado pelo custo atual e margem.
app.get('/api/relatorios/margem', auth, exigir('ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const linhas = db.prepare(`
    SELECT p.id, p.nome, p.categoria, p.precoCentavos, p.precoCustoCentavos,
           SUM(i.qtd) AS qtd, SUM(i.qtd * i.precoUnitCentavos) AS receitaCentavos, c.fechamento
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
    GROUP BY p.id, c.numero`).all(estabAtual())
    .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
  const porProduto = new Map();
  for (const l of linhas) {
    const atual = porProduto.get(l.id) || {
      produtoId: l.id, nome: l.nome, categoria: l.categoria,
      precoCentavos: l.precoCentavos, precoCustoCentavos: l.precoCustoCentavos,
      qtd: 0, receitaCentavos: 0,
    };
    atual.qtd += l.qtd; atual.receitaCentavos += l.receitaCentavos;
    porProduto.set(l.id, atual);
  }
  const produtos = [...porProduto.values()].map(pr => {
    const custoCentavos = pr.precoCustoCentavos === null ? null : pr.qtd * pr.precoCustoCentavos;
    const margemCentavos = custoCentavos === null ? null : pr.receitaCentavos - custoCentavos;
    return {
      ...pr, custoCentavos, margemCentavos,
      margemPercentual: margemCentavos === null || !pr.receitaCentavos ? null
        : Math.round((margemCentavos / pr.receitaCentavos) * 10000) / 100,
      semCusto: custoCentavos === null,
    };
  }).sort((a, b) => b.receitaCentavos - a.receitaCentavos);
  const comCusto = produtos.filter(pr => !pr.semCusto);
  res.json({
    periodo, produtos,
    totais: {
      receitaCentavos: produtos.reduce((s2, pr) => s2 + pr.receitaCentavos, 0),
      custoCentavos: comCusto.reduce((s2, pr) => s2 + pr.custoCentavos, 0),
      margemCentavos: comCusto.reduce((s2, pr) => s2 + pr.margemCentavos, 0),
      produtosSemCusto: produtos.filter(pr => pr.semCusto).length,
    },
  });
});

// ---------------- Exportação CSV (ADMIN/CAIXA) ----------------
// Separador ; e BOM UTF-8 para abrir certo no Excel pt-BR. Valores
// em reais com vírgula decimal + coluna em centavos para conferência.
const csvCelula = (v) => {
  let t = String(v ?? '');
  // Nome começando com = + - @ viraria fórmula no Excel/LibreOffice.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
const csvReais = (centavos) => (Number(centavos || 0) / 100).toFixed(2).replace('.', ',');
function enviarCsv(res, nomeArquivo, cabecalho, linhas) {
  const conteudo = '\ufeff' + [cabecalho, ...linhas].map(l => l.map(csvCelula).join(';')).join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
  res.send(conteudo);
}
function periodoQuery(req, res) {
  try { return validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { res.status(e.status).json({ erro: e.message }); return null; }
}
app.get('/api/export/comandas.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const fechadas = db.prepare(`SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' ORDER BY fechamento`).all(estabAtual())
    .filter(c => noPeriodo(c.fechamento, periodo.de, periodo.ate));
  enviarCsv(res, 'nox-aurea-comandas-fechadas.csv',
    ['numero', 'tipo', 'cliente', 'responsavel', 'abertura', 'fechamento', 'forma_pagamento',
     'taxa_servico_reais', 'desconto_reais', 'total_reais', 'total_centavos', 'parcelas'],
    fechadas.map(c => [c.numero, c.tipo, c.cliente, c.responsavel, c.abertura, c.fechamento,
      c.formaPagamento, csvReais(c.taxaServicoCentavos), csvReais(c.descontoCentavos),
      csvReais(c.totalFinalCentavos), c.totalFinalCentavos,
      pagamentosDaComanda(c.numero).map(pg => `${pg.forma} ${csvReais(pg.valorCentavos)}`).join(' + ')]));
});
// Por funcionário usa a mesma base da comissão (sem juntada/fiado).
app.get('/api/export/funcionarios.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const usuarios = db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY login').all(estabAtual());
  const linhas = usuarios.map(u => {
    const itens = db.prepare(`
      SELECT i.qtd, i.precoUnitCentavos, c.fechamento, c.formaPagamento, c.numero
      FROM itens i JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
      WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND i.lancadoPor=?
        AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
        AND c.formaPagamento <> 'FIADO'
        AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=c.numero
          AND pg.estabelecimento_id=c.estabelecimento_id AND pg.forma='FIADO')`).all(estabAtual(), u.login)
      .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
    const vendasCentavos = itens.reduce((s2, l) => s2 + l.qtd * l.precoUnitCentavos, 0);
    const taxa = taxaDoUsuario(u);
    return [u.login, u.nome, u.perfil, new Set(itens.map(l => l.numero)).size,
      csvReais(vendasCentavos), vendasCentavos, taxa,
      csvReais(percentualEmCentavos(vendasCentavos, taxa))];
  }).filter(l => l[5] > 0);
  enviarCsv(res, 'nox-aurea-funcionarios.csv',
    ['login', 'nome', 'perfil', 'comandas_com_itens', 'vendas_reais', 'vendas_centavos', 'taxa_comissao_percentual', 'comissao_reais'],
    linhas);
});
app.get('/api/export/produtos.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const linhas = db.prepare(`
    SELECT p.nome, p.categoria, i.qtd, i.precoUnitCentavos, c.fechamento
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'`).all(estabAtual())
    .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
  const mapa = new Map();
  for (const l of linhas) {
    const chave = l.nome + '|' + l.categoria;
    const atual = mapa.get(chave) || { nome: l.nome, categoria: l.categoria, qtd: 0, receitaCentavos: 0 };
    atual.qtd += l.qtd; atual.receitaCentavos += l.qtd * l.precoUnitCentavos;
    mapa.set(chave, atual);
  }
  enviarCsv(res, 'nox-aurea-produtos-vendidos.csv',
    ['produto', 'categoria', 'quantidade', 'receita_reais', 'receita_centavos'],
    [...mapa.values()].sort((a, b) => b.receitaCentavos - a.receitaCentavos)
      .map(pr => [pr.nome, pr.categoria, pr.qtd, csvReais(pr.receitaCentavos), pr.receitaCentavos]));
});
app.get('/api/export/fiado.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const clientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .map(clientePublico).filter(cl => cl.saldoFiadoCentavos > 0);
  enviarCsv(res, 'nox-aurea-fiado-em-aberto.csv',
    ['cliente', 'telefone', 'limite_reais', 'em_aberto_reais', 'em_aberto_centavos'],
    clientes.map(cl => [cl.nome, cl.telefone, csvReais(cl.limiteFiadoCentavos),
      csvReais(cl.saldoFiadoCentavos), cl.saldoFiadoCentavos]));
});

// ---------------- Auditoria (só ADMIN) ----------------
app.get('/api/auditoria', auth, exigir('ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const porPagina = Math.min(100, Math.max(1, parseInt(req.query.porPagina, 10) || 50));
  let eventos = db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id DESC').all(estabAtual());
  if (periodo.de || periodo.ate) eventos = eventos.filter(e => noPeriodo(e.data, periodo.de, periodo.ate));
  if (req.query.usuario) {
    const u = String(req.query.usuario).toLowerCase();
    eventos = eventos.filter(e => e.texto.toLowerCase().includes(u));
  }
  if (req.query.texto) {
    const t = String(req.query.texto).toLowerCase();
    eventos = eventos.filter(e => e.texto.toLowerCase().includes(t));
  }
  const total = eventos.length;
  res.json({
    total, pagina, porPagina,
    totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
    itens: eventos.slice((pagina - 1) * porPagina, pagina * porPagina),
  });
});

// ---------------- Recibo e ticket (impressão 80mm) ----------------
// Dados para a impressão pelo navegador (@media print no frontend).
// Impressora térmica de rede/USB direta fica para a implantação com
// hardware — ver README.
function podeVerComanda(usuario, c) {
  if (usuario.perfil === 'PORTARIA') return c.status === 'ABERTA';
  if (!(ehGarcom(usuario) && c.status === 'FECHADA')) return true;
  const lancei = db.prepare('SELECT count(*) n FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND lancadoPor=?')
    .get(c.numero, estabAtual(), usuario.login).n > 0;
  return c.responsavel === usuario.login || lancei;
}
app.get('/api/comandas/:numero/recibo', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (!podeVerComanda(req.usuario, c))
    return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  const cfg = configCasa();
  const clienteFiado = c.clienteId
    ? db.prepare('SELECT nome FROM clientes WHERE id=? AND estabelecimento_id=?').get(c.clienteId, estabAtual()) : null;
  res.json({
    nomeBar: cfg.nomeBar, textoRecibo: cfg.textoRecibo,
    numero: c.numero, tipo: c.tipo, cliente: c.cliente, responsavel: c.responsavel,
    responsavelNome: c.responsavelNome || nomeDoLogin(c.responsavel),
    clienteFiado: clienteFiado ? clienteFiado.nome : null,
    abertura: c.abertura, fechamento: c.fechamento, status: c.status,
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      qtd: i.qtd, produtoNome: i.produtoNome, obs: i.obs, lancadoPor: i.lancadoPor,
      lancadoPorNome: i.lancadoPorNome || nomeDoLogin(i.lancadoPor),
      precoUnitCentavos: i.precoUnitCentavos, subtotalCentavos: i.subtotalCentavos, pago: i.pago,
    })),
    subtotalCentavos: c.subtotalCentavos,
    taxaServicoCentavos: c.taxaServicoCentavos,
    taxaServicoPercentual: c.taxaServicoPercentual,
    descontoCentavos: c.descontoCentavos,
    totalFinalCentavos: c.status === 'FECHADA' ? c.totalFinalCentavos : null,
    valorPagoParcialCentavos: c.valorPagoParcialCentavos,
    formaPagamento: c.formaPagamento, parcelas: c.pagamentos,
    nfce: {
      status: c.nfce_status, chave: c.nfce_chave, protocolo: c.nfce_protocolo,
      url: c.nfce_url, erro: c.nfce_erro, emitidaEm: c.nfce_emitida_em,
    },
    emitidoEm: agora(), emitidoPor: req.usuario.login, emitidoPorNome: req.usuario.nome,
  });
});
// Ticket de pedido p/ cozinha-bar: itens ativos, SEM preços.
app.get('/api/comandas/:numero/ticket-pedido', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (!podeVerComanda(req.usuario, c))
    return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  res.json({
    nomeBar: configCasa().nomeBar, numero: c.numero, tipo: c.tipo, cliente: c.cliente,
    responsavel: c.responsavel, responsavelNome: c.responsavelNome || nomeDoLogin(c.responsavel),
    abertura: c.abertura, emitidoEm: agora(),
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      qtd: i.qtd, produtoNome: i.produtoNome, obs: i.obs, lancadoPor: i.lancadoPor,
      lancadoPorNome: i.lancadoPorNome || nomeDoLogin(i.lancadoPor), hora: i.hora,
    })),
  });
});

// ---------------- NFC-e (estrutura pronta, desativada sem credenciais) ----------------
// Configuração POR ESTABELECIMENTO (só ADMIN), guardada na config da
// casa. Token e CSC nunca voltam inteiros na leitura (mascarados).
// Sem configuração ativa, o fechamento é normal, sem nota. Com
// configuração, a emissão é tentada DEPOIS do fechamento gravado:
// sucesso grava chave/protocolo/URL na comanda; falha/timeout marca
// nfce_status='erro' com o motivo e NUNCA impede o fechamento —
// caixa/admin pode tentar de novo pelo botão/endpoint de retry.
// O emissor fala JSON com o provedor (POST {urlBase}/nfce, Bearer
// token) — adaptador genérico p/ Focus NFe/PlugNotas/outro; o payload
// e o que o dono precisa contratar estão no VENDA.md.
function configNfce(estabelecimentoId = estabAtual()) {
  const get = (chave) => getConfig(chave, estabelecimentoId);
  return {
    ativo: get('nfceAtivo') === '1',
    provedor: get('nfceProvedor') || '',
    urlBase: get('nfceUrlBase') || '',
    token: get('nfceToken') || '',
    csc: get('nfceCsc') || '',
    idCsc: get('nfceIdCsc') || '',
    serie: parseInt(get('nfceSerie') || '1', 10) || 1,
    ambiente: get('nfceAmbiente') === 'producao' ? 'producao' : 'homologacao',
    emitirAutomaticoAoFechar: get('nfceEmitirAutomatico') === '1',
  };
}
const mascararSegredo = (v) => v ? '••••' + String(v).slice(-4) : '';
function configNfcePublica(estabelecimentoId = estabAtual()) {
  const c = configNfce(estabelecimentoId);
  return {
    ativo: c.ativo, provedor: c.provedor, urlBase: c.urlBase,
    tokenConfigurado: !!c.token, tokenMascarado: mascararSegredo(c.token),
    cscConfigurado: !!c.csc, cscMascarado: mascararSegredo(c.csc),
    idCsc: c.idCsc, serie: c.serie, ambiente: c.ambiente,
    emitirAutomaticoAoFechar: c.emitirAutomaticoAoFechar,
    configurada: !!(c.ativo && c.urlBase && c.token),
  };
}
app.get('/api/configuracoes/nfce', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json(configNfcePublica());
});
function urlNfceSegura(u) {
  // Sem SSRF: só https e host público. http/endereço interno só com
  // NOX_NFCE_URL_LOCAL=1 (testes com provedor fake local).
  if (process.env.NOX_NFCE_URL_LOCAL === '1') return ['http:', 'https:'].includes(u.protocol);
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127))
      return false;
  }
  return true;
}
app.put('/api/configuracoes/nfce', auth, exigir('ADMINISTRADOR'), (req, res) => {
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não configura NFC-e.' });
  const b = req.body || {};
  if (b.provedor !== undefined && !['', 'focusnfe', 'plugnotas', 'outro'].includes(String(b.provedor).toLowerCase()))
    return res.status(400).json({ erro: 'Provedor de NFC-e inválido: use focusnfe, plugnotas ou outro.' });
  if (b.urlBase !== undefined && b.urlBase !== '') {
    let u; try { u = new URL(String(b.urlBase)); } catch { u = null; }
    if (!u || !urlNfceSegura(u))
      return res.status(400).json({ erro: 'URL base do provedor de NFC-e inválida: use https:// público do provedor.' });
  }
  if (b.ambiente !== undefined && !['homologacao', 'producao'].includes(b.ambiente))
    return res.status(400).json({ erro: 'Ambiente de NFC-e inválido: homologacao ou producao.' });
  if (b.serie !== undefined && (!Number.isInteger(b.serie) || b.serie < 1 || b.serie > 999))
    return res.status(400).json({ erro: 'Série da NFC-e inválida: inteiro de 1 a 999.' });
  for (const campo of ['ativo', 'emitirAutomaticoAoFechar'])
    if (b[campo] !== undefined && typeof b[campo] !== 'boolean')
      return res.status(400).json({ erro: `${campo} deve ser true ou false.` });
  db.transaction(() => {
    if (b.ativo !== undefined) setConfig('nfceAtivo', b.ativo ? '1' : '0');
    if (b.provedor !== undefined) setConfig('nfceProvedor', String(b.provedor).toLowerCase());
    if (b.urlBase !== undefined) setConfig('nfceUrlBase', String(b.urlBase).replace(/\/+$/, ''));
    // Token/CSC: texto novo substitui; null limpa; vazio/ausente mantém
    // (a tela só mostra o mascarado, não pode apagar sem querer).
    if (b.token === null) setConfig('nfceToken', '');
    else if (typeof b.token === 'string' && b.token.trim()) setConfig('nfceToken', b.token.trim());
    if (b.csc === null) setConfig('nfceCsc', '');
    else if (typeof b.csc === 'string' && b.csc.trim()) setConfig('nfceCsc', b.csc.trim());
    if (b.idCsc !== undefined) setConfig('nfceIdCsc', String(b.idCsc || ''));
    if (b.serie !== undefined) setConfig('nfceSerie', String(b.serie));
    if (b.ambiente !== undefined) setConfig('nfceAmbiente', b.ambiente);
    if (b.emitirAutomaticoAoFechar !== undefined)
      setConfig('nfceEmitirAutomatico', b.emitirAutomaticoAoFechar ? '1' : '0');
    registrar(`Configuração de NFC-e atualizada por ${req.usuario.login} (token/CSC não registrados)`);
  })();
  res.json(configNfcePublica());
});
// Tenta emitir a NFC-e de uma comanda fechada. Nunca lança exceção:
// devolve {tentou, status, chave, protocolo, url, erro}.
async function tentarEmitirNfce(numero, estabelecimentoId, login) {
  const cfg = configNfce(estabelecimentoId);
  if (!cfg.ativo || !cfg.urlBase || !cfg.token)
    return { tentou: false, status: null, erro: 'NFC-e não configurada.' };
  const c = comandaComItens(numero, estabelecimentoId);
  if (!c || c.status !== 'FECHADA' || String(c.formaPagamento || '').startsWith('JUNTADA'))
    return { tentou: false, status: c ? c.nfce_status : null, erro: 'Comanda não fechada.' };
  if (c.nfce_status === 'emitida')
    return { tentou: false, status: 'emitida', chave: c.nfce_chave, protocolo: c.nfce_protocolo, url: c.nfce_url };
  const estab = estabelecimentoPorId(estabelecimentoId);
  const cliente = c.clienteId
    ? db.prepare('SELECT nome, telefone, cpf FROM clientes WHERE id=? AND estabelecimento_id=?')
        .get(c.clienteId, estabelecimentoId) : null;
  const reais = (centavos) => Math.round(Number(centavos || 0)) / 100;
  const payload = {
    referencia: `nox-aurea-${estabelecimentoId}-${c.numero}`,
    ambiente: cfg.ambiente, serie: cfg.serie,
    id_csc: cfg.idCsc || null, csc: cfg.csc || null,
    estabelecimento: { nome: estab ? estab.nome : configCasa(estabelecimentoId).nomeBar, slug: estab ? estab.slug : null },
    comanda: {
      numero: c.numero, abertura: c.abertura, fechamento: c.fechamento,
      subtotal: reais(c.subtotalCentavos), subtotalCentavos: c.subtotalCentavos,
      taxaServico: reais(c.taxaServicoCentavos), taxaServicoCentavos: c.taxaServicoCentavos,
      desconto: reais(c.descontoCentavos), descontoCentavos: c.descontoCentavos,
      total: reais(c.totalFinalCentavos), totalCentavos: c.totalFinalCentavos,
    },
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      nome: i.produtoNome, categoria: i.categoria, quantidade: i.qtd,
      valorUnitario: reais(i.precoUnitCentavos), valorUnitarioCentavos: i.precoUnitCentavos,
      subtotal: reais(i.subtotalCentavos), subtotalCentavos: i.subtotalCentavos, obs: i.obs,
    })),
    pagamentos: c.pagamentos.map(pg => ({
      forma: pg.forma, valor: reais(pg.valorCentavos), valorCentavos: pg.valorCentavos,
    })),
    cliente: cliente ? { nome: cliente.nome, telefone: cliente.telefone, cpf: cliente.cpf || null } : null,
  };
  // Trava atômica anti dupla emissão: só quem muda o status para
  // 'pendente' chama o provedor. 'pendente' velho (>60s, processo
  // morreu no meio) pode ser retomado.
  const limitePendente = new Date(Date.now() - 60000).toISOString().slice(0, 19).replace('T', ' ');
  const trava = db.prepare(`UPDATE comandas SET nfce_status='pendente', nfce_erro=NULL, nfce_tentativa_em=?
    WHERE numero=? AND estabelecimento_id=?
      AND (nfce_status IS NULL OR nfce_status='erro'
        OR (nfce_status='pendente' AND (nfce_tentativa_em IS NULL OR nfce_tentativa_em<?)))`)
    .run(agora(), numero, estabelecimentoId, limitePendente);
  if (trava.changes === 0) {
    const atual = db.prepare('SELECT nfce_status, nfce_chave, nfce_protocolo, nfce_url FROM comandas WHERE numero=? AND estabelecimento_id=?')
      .get(numero, estabelecimentoId);
    return { tentou: false, status: atual ? atual.nfce_status : null,
      chave: atual?.nfce_chave || null, protocolo: atual?.nfce_protocolo || null, url: atual?.nfce_url || null,
      erro: 'Emissão de NFC-e já em andamento ou concluída.' };
  }
  try {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), 8000);
    let resposta;
    try {
      resposta = await fetch(cfg.urlBase.replace(/\/+$/, '') + '/nfce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.token },
        body: JSON.stringify(payload), signal: controle.signal,
      });
    } finally { clearTimeout(timer); }
    const corpo = await resposta.json().catch(() => ({}));
    if (resposta.ok && (corpo.chave || corpo.protocolo || corpo.url)) {
      db.prepare(`UPDATE comandas SET nfce_status='emitida', nfce_chave=?, nfce_protocolo=?,
        nfce_url=?, nfce_erro=NULL, nfce_emitida_em=? WHERE numero=? AND estabelecimento_id=?`)
        .run(corpo.chave || null, corpo.protocolo || null, corpo.url || null, agora(), numero, estabelecimentoId);
      registrar(`NFC-e emitida da comanda #${numero} (chave ${corpo.chave || '-'}) por ${login}`, estabelecimentoId);
      return { tentou: true, status: 'emitida', chave: corpo.chave || null, protocolo: corpo.protocolo || null, url: corpo.url || null };
    }
    const motivo = String(corpo.erro || corpo.mensagem || `Provedor de NFC-e respondeu HTTP ${resposta.status}.`).slice(0, 300);
    throw new Error(motivo);
  } catch (e) {
    const motivo = (e.name === 'AbortError' ? 'Tempo esgotado falando com o provedor de NFC-e.' : e.message || 'Falha ao emitir NFC-e.').slice(0, 300);
    db.prepare("UPDATE comandas SET nfce_status='erro', nfce_erro=? WHERE numero=? AND estabelecimento_id=?")
      .run(motivo, numero, estabelecimentoId);
    registrar(`NFC-e da comanda #${numero} NÃO emitida: ${motivo} (fechamento mantido; tentar de novo depois)`, estabelecimentoId);
    return { tentou: true, status: 'erro', erro: motivo };
  }
}
// Botão "tentar emitir de novo" (CAIXA/ADMIN). Erro do provedor volta
// 200 com status 'erro' e o motivo — a comanda continua fechada.
app.post('/api/comandas/:numero/nfce/emitir', auth, exigir('CAIXA', 'ADMINISTRADOR'), async (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (c.status !== 'FECHADA' || String(c.formaPagamento || '').startsWith('JUNTADA'))
    return res.status(400).json({ erro: 'NFC-e só pode ser emitida de comanda fechada.' });
  const cfg = configNfcePublica();
  if (!cfg.configurada)
    return res.status(400).json({ erro: 'NFC-e não configurada ou desativada neste estabelecimento.' });
  const nfce = await tentarEmitirNfce(c.numero, estabAtual(), req.usuario.login);
  res.json({ ok: nfce.status === 'emitida', nfce, comanda: comandaComItens(c.numero) });
});

// ---------------- Cardápio público por estabelecimento (sem login) ----------------
// /cardapio/:slug (link/QR do bar) e /api/cardapio/:slug. A rota antiga
// /cardapio aponta para o estabelecimento 1 (ou o primeiro que existir).
// Bar vencido/desativado: cardápio sai do ar (404). Só produtos ativos,
// nome/categoria/preço — SEM estoque, SEM custo, sem dado interno.
const ABAS_CARDAPIO = [
  ['COQUETEL TROPICAL', 'Coquetel Tropical'], ['COQUETEL BRASIL', 'Coquetel Brasil'],
  ['COQUETEL SUNSET', 'Coquetel Sunset'], ['CERVEJA', 'Cervejas'], ['DOSE', 'Doses'],
  ['SEM ALCOOL', 'Não Alcoólico'], ['OUTROS', 'Outros'],
];
function cardapioPublico(estab) {
  const produtos = db.prepare(
    'SELECT nome, categoria, precoCentavos FROM produtos WHERE ativo=1 AND estabelecimento_id=? ORDER BY id')
    .all(estab.id);
  const abaDe = (categoria) => ABAS_CARDAPIO.some(([id]) => id === categoria) ? categoria : 'OUTROS';
  return {
    nomeBar: configCasa(estab.id).nomeBar, slug: estab.slug,
    abas: ABAS_CARDAPIO.map(([id, rotulo]) => ({
      id, rotulo,
      produtos: produtos.filter(pr => abaDe(pr.categoria) === id)
        .map(pr => ({ nome: pr.nome, categoria: pr.categoria, precoCentavos: pr.precoCentavos })),
    })).filter(aba => aba.produtos.length > 0),
  };
}
function resolverCardapio(slug) {
  const estab = slug
    ? db.prepare('SELECT * FROM estabelecimentos WHERE slug=?').get(String(slug).toLowerCase())
    : db.prepare('SELECT * FROM estabelecimentos WHERE COALESCE(demo,0)=0 ORDER BY id LIMIT 1').get();
  if (!estab || estab.demo || estadoEstabelecimento(estab) !== 'ativo') return null;
  return estab;
}
const escHtml = (t) => String(t ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
app.get('/api/cardapio/:slug', (req, res) => {
  const estab = resolverCardapio(req.params.slug);
  if (!estab) return res.status(404).json({ erro: 'Cardápio indisponível.' });
  res.json(cardapioPublico(estab));
});
app.get('/api/cardapio', (req, res) => {
  const estab = resolverCardapio(req.query.e);
  if (!estab) return res.status(404).json({ erro: 'Cardápio indisponível.' });
  res.json(cardapioPublico(estab));
});
function paginaCardapio(req, res) {
  const estab = resolverCardapio(req.params.slug || req.query.e);
  if (!estab)
    return res.status(404).type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cardápio indisponível</title>
<style>*{box-sizing:border-box}html,body{overflow-x:clip}body{font-family:system-ui,sans-serif;background:#070812;color:#f2ecd9;margin:0;padding:40px max(20px,env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));text-align:center;overflow-wrap:anywhere}h1{font-size:clamp(24px,7vw,36px);overflow-wrap:anywhere}</style>
</head><body><h1>Cardápio indisponível</h1><p>Este cardápio não está disponível no momento.</p></body></html>`);
  const cardapio = cardapioPublico(estab);
  const secoes = cardapio.abas.map(aba => `
    <h2>${escHtml(aba.rotulo)}</h2>
    ${aba.produtos.map(pr => `<div class="item"><span>${escHtml(pr.nome)}</span><b>${fmtCentavos(pr.precoCentavos)}</b></div>`).join('')}`).join('');
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cardápio — ${escHtml(cardapio.nomeBar)}</title>
<style>*{box-sizing:border-box}html,body{overflow-x:clip}body{font-family:system-ui,sans-serif;background:#070812;color:#f2ecd9;margin:0 auto;padding:20px max(20px,env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));max-width:640px;width:100%}
h1{font-family:Georgia,'Times New Roman',serif;color:#c9a227;letter-spacing:2px;text-align:center;font-size:clamp(22px,6vw,32px);overflow-wrap:anywhere}h2{font-family:Georgia,'Times New Roman',serif;color:#e8c95a;margin:26px 0 8px;font-size:18px;overflow-wrap:anywhere;border-bottom:1px solid rgba(201,162,39,.38);padding-bottom:4px}
.item{display:flex;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid #2e2f55}
.item span{min-width:0;overflow-wrap:anywhere}
.item b{color:#e8c95a;flex-shrink:0;white-space:nowrap;font-variant-numeric:tabular-nums}footer{text-align:center;color:#a7a8c8;margin-top:30px;font-size:13px}</style>
</head><body><h1>${escHtml(cardapio.nomeBar)}</h1>${secoes}
<footer>Preços sujeitos a alteração.<br><span style="color:#c9a227;letter-spacing:2px">NOX AUREA — noite dourada</span></footer></body></html>`);
}
app.get('/cardapio/:slug', paginaCardapio);
app.get('/cardapio', paginaCardapio);

// ---------------- Termos e Privacidade (LGPD) ----------------
// Texto claro e honesto; os campos entre colchetes são do OPERADOR do
// sistema (quem vende/hospeda) e precisam ser preenchidos antes de
// vender — ver checklist no VENDA.md.
function paginaLegal(titulo, corpoHtml) {
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escHtml(titulo)} — NOX AUREA</title>
<style>*{box-sizing:border-box}html,body{overflow-x:clip}body{font-family:system-ui,sans-serif;background:#070812;color:#f2ecd9;margin:0 auto;padding:24px max(24px,env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));max-width:760px;width:100%;line-height:1.55;overflow-wrap:break-word}
h1{font-family:Georgia,'Times New Roman',serif;color:#c9a227;font-size:clamp(24px,7vw,36px);overflow-wrap:anywhere}h2{font-family:Georgia,'Times New Roman',serif;color:#e8c95a;margin-top:26px;font-size:18px;overflow-wrap:anywhere;border-bottom:1px solid rgba(201,162,39,.38);padding-bottom:4px}a{color:#e8c95a;overflow-wrap:anywhere}
.preencher{background:#2a2008;border:1px dashed #c9a227;padding:2px 6px;border-radius:6px;overflow-wrap:anywhere}</style>
</head><body><h1>${escHtml(titulo)}</h1>
<p><small>Versão ${TERMOS_VERSAO} — NOX AUREA, sistema de comandas para bares e casas noturnas.</small></p>
${corpoHtml}
<p style="margin-top:30px"><a href="/">Voltar ao sistema</a> • <a href="/termos">Termos de Uso</a> • <a href="/privacidade">Política de Privacidade</a></p>
</body></html>`;
}
const OPERADOR_HTML = `<span class="preencher">[PREENCHER: razão social do operador]</span>,
CNPJ <span class="preencher">[PREENCHER: CNPJ]</span>,
e-mail de contato <span class="preencher">[PREENCHER: e-mail do operador/encarregado LGPD]</span>`;
app.get('/termos', (req, res) => {
  res.type('html').send(paginaLegal('Termos de Uso', `
<p>O NOX AUREA é um sistema de gestão de comandas para bares e casas noturnas,
operado por ${OPERADOR_HTML} ("operador"). Ao criar a conta do estabelecimento
e marcar o aceite, o responsável pelo bar concorda com estes termos.</p>
<h2>1. O serviço</h2>
<p>O sistema registra comandas, itens, pagamentos, estoque, clientes e fiado do
estabelecimento. Cada estabelecimento enxerga apenas os próprios dados. O acesso
depende de plano ativo ou período de teste vigente; vencido o período, o acesso
é bloqueado sem apagar os dados, e volta ao ser reativado pelo operador.</p>
<h2>2. Responsabilidades do estabelecimento</h2>
<p>Manter as senhas da equipe em segredo, conferir valores e estoque, emitir os
documentos fiscais exigidos por lei (a estrutura de NFC-e do sistema depende de
credenciamento, certificado e provedor contratados pelo estabelecimento) e
guardar cópias dos backups exportados.</p>
<h2>3. Responsabilidades do operador</h2>
<p>Manter o sistema disponível com diligência razoável, proteger os dados com
medidas técnicas adequadas (senhas com hash, isolamento por estabelecimento) e
não usar os dados do bar para outra finalidade que não operar o serviço.</p>
<h2>4. Pagamento e cancelamento</h2>
<p>Valores, forma de pagamento e condições comerciais são combinados com o
operador fora do sistema. O estabelecimento pode pedir a exportação completa dos
seus dados e a exclusão do estabelecimento a qualquer momento pelo contato acima.</p>
<h2>5. Limitações</h2>
<p>O sistema é uma ferramenta de apoio à operação; conferências de caixa, estoque
e obrigações fiscais continuam sendo do estabelecimento. Falhas de internet ou do
provedor de NFC-e não impedem o fechamento das comandas, mas a emissão da nota
pode precisar ser refeita.</p>`));
});
app.get('/privacidade', (req, res) => {
  res.type('html').send(paginaLegal('Política de Privacidade', `
<p>Esta política explica, em linguagem simples, quais dados o NOX AUREA guarda e
para quê. Operador/controlador: ${OPERADOR_HTML}.</p>
<h2>Dados coletados</h2>
<p>Do estabelecimento e da equipe: nome do bar, nomes e logins dos usuários e
senhas apenas em formato embaralhado (hash — ninguém lê a senha original).
Da operação: comandas, itens, pagamentos, estoque, histórico de ações e backups.
De clientes do bar, quando o bar cadastra: nome, telefone, CPF (opcional, para
NFC-e) e saldo de fiado. O cardápio público mostra só nome e preço dos produtos.</p>
<h2>Finalidade</h2>
<p>Operar o sistema de comandas do próprio estabelecimento: registrar vendas,
controlar estoque e fiado, gerar relatórios, backups e, quando configurado,
emitir NFC-e pelo provedor escolhido pelo bar. Os dados de um bar nunca são
mostrados a outro bar nem vendidos a terceiros.</p>
<h2>Retenção</h2>
<p>Os dados ficam guardados enquanto o estabelecimento usar o sistema. Ao pedir a
exclusão, o operador apaga os dados do estabelecimento do servidor. Backups que o
próprio bar baixou ficam sob guarda do bar.</p>
<h2>Direitos (LGPD)</h2>
<p>O responsável pelo estabelecimento pode, pelo contato do operador: pedir a
exportação completa dos dados (também disponível no sistema, para o admin),
corrigir dados, pedir a exclusão do estabelecimento e tirar dúvidas sobre esta
política. Clientes do bar devem procurar primeiro o próprio bar, que cadastrou
os dados deles.</p>
<h2>Segurança</h2>
<p>Senhas com hash PBKDF2 e salt, sessões que expiram, bloqueio após tentativas
erradas, código de recuperação do admin guardado só como hash e isolamento de
dados por estabelecimento em todas as consultas.</p>`));
});

// ---------------- v3: demonstração um-clique (tenant isolado, 2h) ----------------
// POST /api/demo cria um estabelecimento demo COMPLETO e isolado
// (catálogo padrão de 52, usuários dos 4 perfis com logins únicos e
// senhas aleatórias nunca expostas, dados de exemplo marcados) e já
// devolve sessão de GARCOM. Expira em 2h: depois disso o tenant é
// apagado (limpeza preguiçosa no criar/entrar/login/auth). Demo não
// é caminho p/ super-admin (token continua exigido) nem p/ recuperação
// de admin (rotas de recuperação ignoram tenant demo). Anti-abuso:
// limite por IP em memória + teto de demos ativas, 429 claro.
const demoTentativasPorIp = new Map(); // "criar|ip"/"entrar|ip" -> [instantes]
function demoRateLimit(chave, maximo) {
  const corte = Date.now() - DEMO_JANELA_IP_MS;
  const lista = (demoTentativasPorIp.get(chave) || []).filter(t => t > corte);
  if (lista.length >= maximo) { demoTentativasPorIp.set(chave, lista); return false; }
  lista.push(Date.now());
  demoTentativasPorIp.set(chave, lista);
  return true;
}
const PERFIS_DEMO = [
  ['GARCOM', 'Garçom (demonstração)'],
  ['CAIXA', 'Caixa (demonstração)'],
  ['PORTARIA', 'Portaria (demonstração)'],
  ['ADMINISTRADOR', 'Administrador (demonstração)'],
];
function sessaoDemo(usuario, estab) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessoes (token, usuario_id, criado_em, estabelecimento_id) VALUES (?,?,?,?)')
    .run(token, usuario.id, agora(), estab.id);
  return {
    ok: true, token, usuario: publico(usuario),
    demo: { slug: estab.slug, expiraEm: estab.demo_expira_em },
    estabelecimento: estabelecimentoPublico(estab),
  };
}
app.post('/api/demo', (req, res) => {
  limparDemosExpiradas();
  if (!demoRateLimit('criar|' + (req.ip || 'desconhecido'), DEMO_MAX_POR_IP))
    return res.status(429).json({ erro: 'Muitas demonstrações criadas a partir deste endereço. Aguarde um pouco e tente de novo.' });
  const ativas = db.prepare('SELECT count(*) c FROM estabelecimentos WHERE demo=1').get().c;
  if (ativas >= DEMO_MAX_ATIVAS)
    return res.status(429).json({ erro: 'Muitas demonstrações ativas no momento. Tente de novo em alguns minutos.' });
  try {
    const resultado = db.transaction(() => {
      let sufixo = crypto.randomBytes(4).toString('hex');
      while (db.prepare('SELECT id FROM estabelecimentos WHERE slug=?').get('demo-' + sufixo))
        sufixo = crypto.randomBytes(4).toString('hex');
      const expiraEm = new Date(Date.now() + DEMO_HORAS * 60 * 60 * 1000).toISOString();
      const estab = criarEstabelecimento({
        nome: 'Bar Demonstração NOX AUREA', plano: 'demo',
        slug: 'demo-' + sufixo, demo: true, demoExpiraEm: expiraEm,
      });
      const taxa = configCasa(estab.id).comissaoPadraoPercentual;
      const usuarios = {};
      for (const [perfil, nome] of PERFIS_DEMO) {
        const login = `demo.${perfil.toLowerCase()}.${sufixo}`;
        const { salt, hash } = criarHash(crypto.randomBytes(24).toString('hex'));
        const r = db.prepare(`INSERT INTO usuarios
          (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
          VALUES (?,?,?,?,?,1,?,?)`).run(nome, login, hash, salt, perfil, taxa, estab.id);
        usuarios[perfil] = db.prepare('SELECT * FROM usuarios WHERE id=?').get(Number(r.lastInsertRowid));
      }
      criarDadosDemonstracao(estab.id, usuarios.GARCOM.login);
      registrar(`Demonstração criada (expira em ${expiraEm}).`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), garcom: usuarios.GARCOM };
    })();
    res.status(201).json(sessaoDemo(resultado.garcom, resultado.estab));
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao criar demonstração (transação revertida):`, e);
    res.status(500).json({ erro: 'Falha ao criar a demonstração. Tente de novo.' });
  }
});
app.post('/api/demo/entrar', (req, res) => {
  if (!demoRateLimit('entrar|' + (req.ip || 'desconhecido'), DEMO_ENTRAR_MAX_POR_IP))
    return res.status(429).json({ erro: 'Muitas tentativas de entrar na demonstração. Aguarde um pouco e tente de novo.' });
  const slug = String(req.body?.slug || '').trim().toLowerCase();
  const perfil = String(req.body?.perfil || '').toUpperCase();
  if (!PERFIS_DEMO.some(([p]) => p === perfil))
    return res.status(400).json({ erro: 'Perfil inválido: use GARCOM, CAIXA, PORTARIA ou ADMINISTRADOR.' });
  const estab = db.prepare('SELECT * FROM estabelecimentos WHERE slug=? AND demo=1').get(slug);
  if (!estab) {
    limparDemosExpiradas();
    return res.status(404).json({ erro: 'Demonstração não encontrada. Crie uma nova demonstração.' });
  }
  if (demoExpirada(estab)) {
    apagarEstabelecimentoCompleto(estab.id);
    limparDemosExpiradas();
    return res.status(410).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
  }
  limparDemosExpiradas(slug);
  const usuario = db.prepare(
    'SELECT * FROM usuarios WHERE estabelecimento_id=? AND perfil=? AND ativo=1 ORDER BY id LIMIT 1')
    .get(estab.id, perfil);
  if (!usuario) return res.status(404).json({ erro: 'Usuário de demonstração não encontrado.' });
  res.json(sessaoDemo(usuario, estab));
});

// ---------------- v3: ajuda por perfil ----------------
const AJUDA = {
  GARCOM: {
    passos: [
      'Toque numa comanda aberta para lançar itens.',
      'Use as abas de categoria ou a busca; produtos com mistura pedem a opção (a última escolhida já vem marcada).',
      'Favoritos e recentes ficam no topo do lançador para lançar em um toque.',
      'Errou? Desfaça em até 30 segundos pelo botão Desfazer.',
      'Repita a última rodada da comanda com um toque quando o cliente pedir "mais uma igual".',
      'Sem internet, o lançamento fica na fila do aparelho e é enviado ao reconectar, sem duplicar.',
      'Em Minhas Vendas você confere suas vendas e a comissão do mês.',
    ],
    atalhos: ['Favoritos no topo do lançador', 'Recentes com a última mistura', 'Desfazer (30s)', 'Repetir rodada'],
  },
  CAIXA: {
    passos: [
      'Abra comandas quando a portaria estiver ocupada.',
      'Feche a comanda escolhendo a forma de pagamento (dá para dividir e misturar formas).',
      'Pagamento parcial por itens libera quem vai embora antes.',
      'Cancele ou transfira itens com motivo registrado.',
      'Confira o caixa e os relatórios do turno.',
      'Cliente no fiado: vincule o cliente e respeite o limite dele.',
    ],
    atalhos: ['Divisão por pessoa', 'Pagamento parcial por itens', 'Relatórios e caixa'],
  },
  PORTARIA: {
    passos: [
      'Abra a comanda de cada cliente que entra.',
      'Confira o número da comanda com o cliente antes de liberar.',
      'Consulte comandas abertas para localizar um cliente.',
    ],
    atalhos: ['Abrir comanda', 'Consultar comandas abertas'],
  },
  ADMINISTRADOR: {
    passos: [
      'Cadastre a equipe em Usuários e defina o perfil de cada um.',
      'Mantenha produtos, preços e estoque atualizados; faça a contagem do bar.',
      'Acompanhe dashboard, margem, comissão e fiado.',
      'Baixe o backup com frequência e guarde o código de recuperação.',
      'Compartilhe o cardápio público pelo link/QR das configurações.',
      'Exporte os dados do estabelecimento quando precisar (LGPD).',
    ],
    atalhos: ['Dashboard de 7 dias', 'Backup e restauração', 'Cardápio público com QR'],
  },
};
app.get('/api/ajuda', auth, (req, res) => {
  const ajuda = AJUDA[req.usuario.perfil] || AJUDA.GARCOM;
  res.json({ perfil: req.usuario.perfil, passos: ajuda.passos, atalhos: ajuda.atalhos });
});
app.get('/ajuda', (req, res) => {
  const rotulos = { GARCOM: 'Garçom', CAIXA: 'Caixa', PORTARIA: 'Portaria', ADMINISTRADOR: 'Administrador (dono)' };
  const secoes = Object.entries(AJUDA).map(([perfil, ajuda]) => `
    <h2>${escHtml(rotulos[perfil] || perfil)}</h2>
    <ol>${ajuda.passos.map(passo => `<li>${escHtml(passo)}</li>`).join('')}</ol>
    <p><b>Atalhos:</b> ${ajuda.atalhos.map(a => escHtml(a)).join(' • ')}</p>`).join('');
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Ajuda — NOX AUREA</title>
<style>*{box-sizing:border-box}html,body{overflow-x:clip}body{font-family:system-ui,sans-serif;background:#070812;color:#f2ecd9;margin:0 auto;padding:24px max(24px,env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));max-width:760px;width:100%;line-height:1.55;overflow-wrap:break-word}
h1{font-family:Georgia,'Times New Roman',serif;color:#c9a227;font-size:clamp(24px,7vw,36px);overflow-wrap:anywhere}h2{font-family:Georgia,'Times New Roman',serif;color:#e8c95a;margin-top:26px;font-size:18px;overflow-wrap:anywhere;border-bottom:1px solid rgba(201,162,39,.38);padding-bottom:4px}a{color:#e8c95a;overflow-wrap:anywhere}ol{padding-left:22px}li{margin:6px 0;overflow-wrap:anywhere}</style>
</head><body><h1>Ajuda — NOX AUREA</h1>
<p>Guia rápido por perfil. Dentro do sistema, a ajuda mostra só o seu perfil.</p>
${secoes}
<p style="margin-top:30px"><a href="/">Voltar ao sistema</a> • <a href="/conheca">Conheça o NOX AUREA</a></p>
</body></html>`);
});

// ---------------- v3: página pública de vendas /conheca ----------------
// HTML/CSS sem assets externos, identidade dourado/escuro, mockup do
// lançador em CSS puro e CTA que cria a demonstração um-clique.
app.get('/conheca', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>NOX AUREA — sistema de comandas para bares e casas noturnas</title>
<meta name="description" content="Comandas, lançamento rápido do garçom, caixa, fiado, estoque e relatórios. Teste a demonstração em um clique.">
<style>
*{box-sizing:border-box}html,body{overflow-x:clip}body{font-family:system-ui,-apple-system,sans-serif;background:radial-gradient(900px 480px at 85% -10%,rgba(201,162,39,.16),transparent 60%),radial-gradient(800px 500px at -10% 30%,rgba(64,72,180,.18),transparent 60%),#070812;background-attachment:fixed;color:#f2ecd9;margin:0;line-height:1.55;overflow-wrap:break-word}img,svg{max-width:100%;height:auto}
a{color:#e8c95a;overflow-wrap:anywhere}.wrap{max-width:1080px;margin:0 auto;padding:0 max(20px,env(safe-area-inset-right)) 0 max(20px,env(safe-area-inset-left));width:100%}
header{padding:22px 0;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.logo{font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:4px;color:#c9a227;font-weight:800;min-width:0;overflow-wrap:anywhere}
nav{display:flex;flex-wrap:wrap;gap:12px;align-items:center;min-width:0}
.logo small{display:block;letter-spacing:2px;font-size:11px;color:#a7a8c8;font-weight:400}
.btn{display:inline-block;background:linear-gradient(180deg,#e8c95a,#c9a227);color:#1a1607;font-weight:800;
 border:0;border-radius:12px;padding:14px 22px;font-size:16px;cursor:pointer;text-decoration:none;max-width:100%;white-space:normal;text-align:center;overflow-wrap:anywhere}
.btn.secundario{background:transparent;color:#e8c95a;border:1px solid #c9a227}
.hero{display:grid;grid-template-columns:minmax(0,1fr);gap:36px;padding:36px 0 56px;align-items:center}
.hero>*{min-width:0}
@media(min-width:860px){.hero{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr)}}
h1{font-family:Georgia,'Times New Roman',serif;font-size:clamp(30px,8vw,52px);line-height:1.08;margin:0 0 16px;overflow-wrap:anywhere}
.assinatura{color:#c9a227;letter-spacing:3px;font-size:13px;text-transform:uppercase;margin:0 0 14px}
h1 em{color:#e8c95a;font-style:normal}
.sub{color:#cfc9b8;font-size:18px;margin:0 0 26px}
.ctas{display:flex;gap:12px;flex-wrap:wrap}.ctas>*{min-width:0}
.nota{color:#a7a8c8;font-size:14px;margin-top:12px}
.fone{background:linear-gradient(180deg,#171836,#0b0c1d);border:1px solid rgba(201,162,39,.45);border-radius:28px;padding:16px;max-width:360px;margin:0 auto;width:100%;
 box-shadow:0 24px 60px rgba(0,0,0,.55)}
.fone .topo{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#a7a8c8;font-size:12px;margin-bottom:12px}
.fone .comanda{background:#171836;border:1px solid #2e2f55;border-radius:14px;padding:12px;margin-bottom:12px}
.fone .comanda b{color:#e8c95a}
.abas{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.aba{font-size:12px;padding:7px 10px;border-radius:999px;border:1px solid #2e2f55;color:#cfc9b8}
.aba.ativa{background:#c9a227;color:#1a1607;font-weight:700;border-color:#c9a227}
.grade{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-bottom:12px}
.prod{background:#171836;border:1px solid #2e2f55;border-radius:12px;padding:10px;font-size:13px;min-width:0;overflow-wrap:anywhere}
.prod b{display:block;color:#e8c95a;margin-top:2px}
.barra-fixa{background:linear-gradient(180deg,#e8c95a,#c9a227);color:#1a1607;font-weight:800;border-radius:12px;
 padding:13px;text-align:center}
section{padding:44px 0}
h2{font-family:Georgia,'Times New Roman',serif;font-size:clamp(24px,6vw,34px);margin:0 0 10px;color:#f2ecd9;overflow-wrap:anywhere}
h2 em{color:#e8c95a;font-style:normal}
.lead{color:#cfc9b8;margin:0 0 26px;max-width:720px}
.cartoes{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
@media(min-width:700px){.cartoes{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
@media(min-width:1000px){.cartoes.quatro{grid-template-columns:repeat(4,minmax(0,1fr))}}
.cartao{background:linear-gradient(180deg,#171836,#11122a);border:1px solid #2e2f55;border-top:2px solid rgba(201,162,39,.55);border-radius:16px;padding:20px;min-width:0;overflow-wrap:anywhere}
.cartao h3{margin:0 0 8px;color:#e8c95a;font-size:18px}
.cartao p{margin:0;color:#cfc9b8}
ul.recursos{columns:1;list-style:none;padding:0;margin:0}
@media(min-width:700px){ul.recursos{columns:2}}
ul.recursos li{padding:8px 0 8px 26px;position:relative;color:#cfc9b8;break-inside:avoid}
ul.recursos li:before{content:"✓";position:absolute;left:0;color:#c9a227;font-weight:800}
.preco{background:#11122a;border:1px solid #c9a227;border-radius:20px;padding:30px 16px;text-align:center;min-width:0}
.preco .valor{font-size:clamp(24px,7.5vw,44px);font-weight:800;color:#e8c95a;overflow-wrap:anywhere}
details{background:#11122a;border:1px solid #2e2f55;border-radius:14px;padding:16px 20px;margin-bottom:10px}
summary{cursor:pointer;font-weight:700;color:#f2ecd9}
details p{color:#cfc9b8;margin:10px 0 0}
footer{border-top:1px solid #2e2f55;padding:28px 0 calc(40px + env(safe-area-inset-bottom));color:#a7a8c8;font-size:14px;overflow-wrap:anywhere}
#erro-demo{color:#ff9d9d;min-height:20px;margin-top:10px}
</style></head><body>
<div class="wrap">
<header>
  <div class="logo">NOX AUREA<small>SISTEMA DE COMANDAS</small></div>
  <nav><a href="/ajuda">Ajuda</a> &nbsp; <a class="btn secundario" href="/">Entrar</a></nav>
</header>
<div class="hero">
  <div>
    <p class="assinatura">— noite dourada —</p>
    <h1>A comanda da noite, <em>sem fila e sem papel perdido.</em></h1>
    <p class="sub">Lançamento do garçom em segundos, caixa que fecha sem confusão, fiado sob controle e o dono enxergando a noite inteira — no celular da equipe, mesmo quando a internet cai.</p>
    <div class="ctas">
      <button class="btn" id="btn-demo" type="button">Testar demonstração</button>
      <a class="btn secundario" href="/">Entrar no sistema</a>
    </div>
    <p class="nota">Demonstração gratuita em um clique, com dados de exemplo, válida por 2 horas. Sem cadastro.</p>
    <p id="erro-demo" role="alert"></p>
  </div>
  <div class="fone" aria-hidden="true">
    <div class="topo"><span>NOX AUREA</span><span>Garçom</span></div>
    <div class="comanda"><b>Comanda #12</b> · Mesa exemplo<br><span style="color:#a7a8c8">Subtotal R$ 160,00</span></div>
    <div class="abas"><span class="aba ativa">Coquetel Tropical</span><span class="aba">Brasil</span><span class="aba">Sunset</span><span class="aba">Cervejas</span><span class="aba">Doses</span></div>
    <div class="grade">
      <div class="prod">Gin<b>R$ 80,00</b></div><div class="prod">Whisky<b>R$ 80,00</b></div>
      <div class="prod">Caipira<b>R$ 60,00</b></div><div class="prod">Tequila<b>R$ 60,00</b></div>
    </div>
    <div class="barra-fixa">Confirmar lançamento</div>
  </div>
</div>
<section>
  <h2>Feito para <em>cada função da casa</em></h2>
  <p class="lead">Cada perfil enxerga só o que precisa — e o servidor confere a permissão em cada ação.</p>
  <div class="cartoes quatro">
    <div class="cartao"><h3>Garçom</h3><p>Abas por categoria, favoritos, recentes e última mistura lembrada. Desfaz em 30s, repete a rodada num toque e lança até sem internet (a fila envia depois, sem duplicar). Comissão transparente em Minhas Vendas.</p></div>
    <div class="cartao"><h3>Caixa</h3><p>Fecha com pagamento misto, divisão por pessoa e parcial por itens. Cancela e transfere com registro, controla fiado com limite e confere o caixa do turno.</p></div>
    <div class="cartao"><h3>Portaria</h3><p>Abre a comanda de quem entra em segundos e consulta as abertas. Nada além disso — sem acesso a valores e relatórios.</p></div>
    <div class="cartao"><h3>Dono</h3><p>Dashboard da noite e da semana, margem por produto, estoque baixo, comissão da equipe, backup, cardápio público com QR e exportação dos dados.</p></div>
  </div>
</section>
<section>
  <h2>Recursos</h2>
  <ul class="recursos">
    <li>Lançador rápido com favoritos, recentes e repetição de rodada</li>
    <li>Funciona offline: fila no aparelho com envio sem duplicar</li>
    <li>Comissão do garçom calculada sobre o que ele lançou</li>
    <li>Pagamento misto, divisão e parcial por itens</li>
    <li>Clientes e fiado com limite e baixas</li>
    <li>Estoque com entrada, contagem e alerta de mínimo</li>
    <li>Relatórios, margem, CSV e auditoria de ações</li>
    <li>Impressão de recibo e ticket em 80mm</li>
    <li>Cardápio público por link/QR, sem dados internos</li>
    <li>Backup e restauração do próprio bar</li>
    <li>Cada bar isolado: ninguém vê os dados do outro</li>
    <li>Estrutura de NFC-e pronta para credenciar</li>
  </ul>
</section>
<section>
  <div class="preco">
    <h2>Preço de piloto</h2>
    <p class="valor">R$ 79,90–99,90/mês</p>
    <p class="lead" style="margin:0 auto 22px">Por estabelecimento, para os primeiros bares do piloto. Sem taxa de implantação no piloto e sem fidelidade: exporte seus dados e saia quando quiser.</p>
    <button class="btn" id="btn-demo-2" type="button">Testar demonstração</button>
  </div>
</section>
<section>
  <h2>Perguntas frequentes</h2>
  <details><summary>Preciso instalar alguma coisa?</summary><p>Não. O NOX AUREA roda no navegador do celular da equipe e pode ser adicionado à tela inicial como aplicativo.</p></details>
  <details><summary>E se a internet cair no meio da noite?</summary><p>O garçom continua lançando: os lançamentos ficam numa fila no aparelho e são enviados ao reconectar, sem duplicar item nem baixar estoque duas vezes.</p></details>
  <details><summary>A demonstração mistura com dados reais?</summary><p>Não. A demonstração é um bar separado, com dados de exemplo marcados, que expira em 2 horas e é apagado. Nenhum bar real enxerga a demonstração, e vice-versa.</p></details>
  <details><summary>Como a comissão do garçom é calculada?</summary><p>Sobre os itens que o próprio garçom lançou nas comandas fechadas do mês, sem taxa de serviço e sem desconto — a regra fica visível em Minhas Vendas.</p></details>
  <details><summary>Meus dados ficam presos no sistema?</summary><p>Não. O administrador baixa backup completo e a exportação dos dados do estabelecimento a qualquer momento.</p></details>
</section>
<footer>
  NOX AUREA — sistema de comandas para bares e casas noturnas. ·
  <a href="/ajuda">Ajuda</a> · <a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a> · <a href="/">Entrar</a>
</footer>
</div>
<script>
(function () {
  var erro = document.getElementById('erro-demo');
  function testar(botao) {
    botao.disabled = true;
    var texto = botao.textContent;
    botao.textContent = 'Criando demonstração...';
    erro.textContent = '';
    fetch('/api/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok || !r.j.token) throw new Error(r.j.erro || 'Não foi possível criar a demonstração.');
        localStorage.setItem('nox-token', r.j.token);
        localStorage.setItem('nox-demo', JSON.stringify({ slug: r.j.demo.slug, expiraEm: r.j.demo.expiraEm }));
        try {
          var estado = JSON.parse(localStorage.getItem('nox-estado') || '{}');
          estado.eu = r.j.usuario;
          localStorage.setItem('nox-estado', JSON.stringify(estado));
        } catch (e) { /* estado local é só cache; o token basta */ }
        window.location.href = '/';
      })
      .catch(function (e) {
        botao.disabled = false;
        botao.textContent = texto;
        erro.textContent = e.message || 'Não foi possível criar a demonstração. Tente de novo.';
      });
  }
  ['btn-demo', 'btn-demo-2'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.addEventListener('click', function () { testar(b); });
  });
})();
</script>
</body></html>`);
});

// ---------------- Estabelecimento: info, QR, exportação, demonstração ----------------
app.get('/api/estabelecimento', auth, (req, res) => {
  res.json({ estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});
// Link + QR do cardápio público do bar (p/ imprimir e colar na mesa).
app.get('/api/estabelecimento/cardapio-qr', auth, exigir('ADMINISTRADOR'), async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/cardapio/${req.estabelecimento.slug}`;
  try {
    const QRCode = require('qrcode');
    const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 320 });
    res.json({ url, qrSvg });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao gerar QR do cardápio:`, e.message);
    res.json({ url, qrSvg: null });
  }
});
// Exportação completa dos dados do estabelecimento (LGPD): é o backup
// + metadados. Só ADMIN, só o próprio bar. Guarde o arquivo: contém
// hashes de senha e segredos de configuração (ex.: token de NFC-e).
app.get('/api/estabelecimento/exportacao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const dados = montarBackup(estabAtual());
  registrar(`Exportação completa dos dados gerada por ${req.usuario.login} (LGPD)`);
  res.setHeader('Content-Disposition', 'attachment; filename="nox-aurea-exportacao.json"');
  res.json({
    ...dados,
    exportacao: {
      geradoEm: agora(), geradoPor: req.usuario.login,
      estabelecimento: estabelecimentoPublico(req.estabelecimento),
      termosVersao: TERMOS_VERSAO,
    },
  });
});
app.post('/api/demonstracao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const r = db.transaction(() => criarDadosDemonstracao(estabAtual(), req.usuario.login))();
  res.status(201).json({ ok: true, ...r });
});
app.delete('/api/demonstracao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const r = apagarDadosDemonstracao(estabAtual());
  res.json({ ok: true, apagados: r });
});

// ---------------- Super-admin (dono do sistema) ----------------
// Sem SUPER_ADMIN_TOKEN válido no ambiente, estas rotas respondem 404
// como se não existissem. Com token (header X-Super-Admin-Token,
// comparação em tempo constante): provisionar/listar/ativar/desativar/
// estender trial/excluir estabelecimentos. O token nunca é registrado.
const falhasSuperPorIp = new Map(); // ip -> [instantes]
function superAuth(req, res, next) {
  if (!SUPER_ADMIN_ATIVO) return res.status(404).json({ erro: 'Rota não encontrada.' });
  const ip = req.ip || 'desconhecido';
  const corte = Date.now() - 10 * 60 * 1000;
  const falhas = (falhasSuperPorIp.get(ip) || []).filter(t => t > corte);
  if (falhas.length >= 20)
    return res.status(429).json({ erro: 'Muitas tentativas de super-admin. Aguarde alguns minutos.' });
  const enviado = String(req.headers['x-super-admin-token'] || '');
  const a = crypto.createHash('sha256').update(enviado).digest();
  const b = crypto.createHash('sha256').update(SUPER_ADMIN_TOKEN).digest();
  if (!enviado || !crypto.timingSafeEqual(a, b)) {
    falhas.push(Date.now());
    falhasSuperPorIp.set(ip, falhas);
    return res.status(401).json({ erro: 'Token de super-admin inválido.' });
  }
  next();
}
app.post('/api/super/estabelecimentos', superAuth, (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 80);
  const adminLogin = normalizarLogin(req.body?.adminLogin);
  const adminSenha = req.body?.adminSenha;
  const trialDias = req.body?.trialDias === undefined ? TRIAL_DIAS_PADRAO : req.body.trialDias;
  const cardapioInicial = req.body?.cardapioInicial === 'vazio' ? 'vazio' : 'padrao';
  if (!nome) return res.status(400).json({ erro: 'Nome do estabelecimento é obrigatório.' });
  if (!loginValido(adminLogin))
    return res.status(400).json({ erro: 'Login do admin inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!senhaValida(adminSenha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  if (!Number.isInteger(trialDias) || trialDias < 0 || trialDias > 365)
    return res.status(400).json({ erro: 'trialDias inválido: inteiro de 0 (sem vencimento) a 365.' });
  if (req.body?.aceiteTermos !== true)
    return res.status(400).json({ erro: 'Confirme o aceite dos Termos/Privacidade pelo estabelecimento (aceiteTermos: true).' });
  if (db.prepare('SELECT id FROM usuarios WHERE login=?').get(adminLogin))
    return res.status(409).json({ erro: 'Login já existe (login é único entre todos os estabelecimentos).' });
  let resultado;
  try {
    resultado = db.transaction(() => {
      const estab = criarEstabelecimento({
        nome, trialDias: trialDias === 0 ? null : trialDias,
        plano: typeof req.body?.plano === 'string' && req.body.plano.trim()
          ? req.body.plano.trim().slice(0, 40) : undefined,
        cardapioInicial,
      });
      db.prepare('UPDATE estabelecimentos SET termos_aceito_em=?, termos_versao=? WHERE id=?')
        .run(agora(), TERMOS_VERSAO, estab.id);
      const { salt, hash } = criarHash(adminSenha);
      const r = db.prepare(`INSERT INTO usuarios
        (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
        VALUES (?,?,?,?,?,1,?,?)`)
        .run(req.body?.adminNome || 'Administrador', adminLogin, hash, salt,
          'ADMINISTRADOR', configCasa(estab.id).comissaoPadraoPercentual, estab.id);
      const codigoRecuperacao = salvarCodigoRecuperacao(estab.id);
      if (req.body?.dadosDemonstracao === true) criarDadosDemonstracao(estab.id, adminLogin);
      registrar(`Estabelecimento provisionado pelo suporte (admin ${adminLogin}, trial ${trialDias} dia(s))`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), adminId: Number(r.lastInsertRowid), codigoRecuperacao };
    })();
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao provisionar estabelecimento (transação revertida):`, e);
    return res.status(500).json({ erro: 'Falha ao provisionar o estabelecimento.' });
  }
  console.log(`[NOX AUREA] Super-admin provisionou o estabelecimento ${resultado.estab.id} (${resultado.estab.nome}).`);
  res.status(201).json({
    ok: true,
    estabelecimento: estabelecimentoPublico(resultado.estab),
    admin: publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(resultado.adminId)),
    codigoRecuperacao: resultado.codigoRecuperacao,
  });
});
app.get('/api/super/estabelecimentos', superAuth, (req, res) => {
  const lista = db.prepare('SELECT * FROM estabelecimentos ORDER BY id').all().map(e => ({
    ...estabelecimentoPublico(e),
    contagens: {
      usuarios: db.prepare('SELECT count(*) c FROM usuarios WHERE estabelecimento_id=?').get(e.id).c,
      produtos: db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(e.id).c,
      comandas: db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(e.id).c,
      clientes: db.prepare('SELECT count(*) c FROM clientes WHERE estabelecimento_id=?').get(e.id).c,
    },
  }));
  res.json(lista);
});
function superEstabelecimento(req, res) {
  const e = estabelecimentoPorId(Number(req.params.id));
  if (!e) { res.status(404).json({ erro: 'Estabelecimento não encontrado.' }); return null; }
  return e;
}
app.post('/api/super/estabelecimentos/:id/ativar', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  db.prepare('UPDATE estabelecimentos SET ativo=1 WHERE id=?').run(e.id);
  registrar('Estabelecimento ativado pelo suporte.', e.id);
  console.log(`[NOX AUREA] Super-admin ativou o estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
app.post('/api/super/estabelecimentos/:id/desativar', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  db.prepare('UPDATE estabelecimentos SET ativo=0 WHERE id=?').run(e.id);
  registrar('Estabelecimento desativado pelo suporte (dados preservados).', e.id);
  console.log(`[NOX AUREA] Super-admin desativou o estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
app.post('/api/super/estabelecimentos/:id/trial', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  let trialAte;
  if (req.body?.trialAte === null) trialAte = null; // sem vencimento
  else if (typeof req.body?.trialAte === 'string' && !Number.isNaN(Date.parse(req.body.trialAte)))
    trialAte = new Date(req.body.trialAte).toISOString();
  else if (Number.isInteger(req.body?.dias) && req.body.dias > 0 && req.body.dias <= 365) {
    const base = Math.max(Date.now(), e.trial_ate ? new Date(e.trial_ate).getTime() : 0);
    trialAte = new Date(base + req.body.dias * 86400000).toISOString();
  } else return res.status(400).json({ erro: 'Informe dias (1 a 365) para estender, trialAte (data ISO) ou trialAte: null (sem vencimento).' });
  db.prepare('UPDATE estabelecimentos SET trial_ate=? WHERE id=?').run(trialAte, e.id);
  registrar(`Trial ajustado pelo suporte: ${trialAte ? 'até ' + trialAte : 'sem vencimento'}.`, e.id);
  console.log(`[NOX AUREA] Super-admin ajustou o trial do estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
// Exclusão definitiva do estabelecimento (LGPD): apaga TODOS os dados
// dele e só dele. Exige confirmação explícita no corpo e registra no
// log do servidor. Sem volta — exporte antes se precisar.
app.delete('/api/super/estabelecimentos/:id', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  if (req.body?.confirmar !== true)
    return res.status(400).json({ erro: 'Exclusão exige confirmação explícita: envie {"confirmar": true}.' });
  apagarEstabelecimentoCompleto(e.id);
  console.log(`[NOX AUREA] Super-admin EXCLUIU o estabelecimento ${e.id} (${e.nome}) e todos os dados dele.`);
  res.json({ ok: true, excluido: { id: e.id, nome: e.nome } });
});

// ---------------- Backup / restauração POR ESTABELECIMENTO (só ADMIN) ----------------
// Formato v3 = centavos + estabelecimento. O backup exporta SÓ o bar
// do admin; a restauração sobrescreve SÓ o próprio bar (nunca apaga
// outro). Backup antigo v1 (reais) e v2 (centavos, pré-multi) também
// restaura, sempre DENTRO do estabelecimento atual. IDs são
// preservados quando livres; se um ID do arquivo já pertence a outro
// bar, ele é remapeado (relações acompanham). Usuário do arquivo cujo
// login já existe em OUTRO bar é ignorado (login é único global) e
// listado na resposta. Se o arquivo não tiver o login do admin atual,
// a conta dele é mantida para ninguém ficar trancado para fora.
// Cada backup gerado fica REGISTRADO e o app avisa se passar de 7 dias.
function montarBackup(estabelecimentoId = estabAtual()) {
  const estab = estabelecimentoPorId(estabelecimentoId);
  return {
    app: 'NOX AUREA', versao: 3, formato: 'centavos', data: agora(),
    estabelecimento: estab ? { id: estab.id, nome: estab.nome, slug: estab.slug } : null,
    produtos: db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    comandas: db.prepare('SELECT * FROM comandas WHERE estabelecimento_id=? ORDER BY numero').all(estabelecimentoId),
    itens: db.prepare('SELECT * FROM itens WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    historico: db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    config: db.prepare('SELECT chave, valor FROM config WHERE estabelecimento_id=?').all(estabelecimentoId),
    usuarios: db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    clientes: db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    pagamentos: db.prepare('SELECT * FROM pagamentos WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    fiadoBaixas: db.prepare('SELECT * FROM fiado_baixas WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    backups: db.prepare('SELECT * FROM backups WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    // Chaves de idempotência vão no backup para um reenvio da fila
    // offline continuar deduplicado depois de restaurar.
    lancamentosIdempotentes: db.prepare(
      'SELECT * FROM lancamentos_idempotentes WHERE estabelecimento_id=? ORDER BY criado_em, chave').all(estabelecimentoId),
    // v3: favoritos/última mistura por usuário (login acompanha p/ o
    // restore remapear; backup antigo sem o campo restaura igual).
    preferenciasGarcom: db.prepare(`SELECT pp.usuario_id, u.login AS usuario_login,
        pp.produto_id, pp.favorito, pp.ultima_opcao, pp.atualizado_em
      FROM preferencias_produto pp JOIN usuarios u ON u.id=pp.usuario_id
      WHERE pp.estabelecimento_id=? ORDER BY pp.usuario_id, pp.produto_id`).all(estabelecimentoId),
  };
}
// ---------------- v3.1.1: backup automático + persistência ----------------
// Backup automático NO PRÓPRIO APP (além do manual e do timer da
// Oracle): ligue com NOX_BACKUP_DIR=/caminho (pasta gravável; na
// Oracle, /var/backups/nox-aurea). A cada NOX_BACKUP_INTERVALO_HORAS
// (padrão 24) gera cópia consistente via db.backup() (segura com o
// app escrevendo), confere integrity_check, rotaciona mantendo
// NOX_BACKUP_MANTER arquivos (padrão 14) e, se NOX_BACKUP_COPIA_DIR
// estiver definido (ex.: pasta montada do Object Storage/rclone),
// copia o arquivo p/ lá — é a cópia FORA da máquina. Sem variável,
// fica desligado e nada muda. Envio HTTP genérico (PUT pré-assinado)
// foi avaliado e REJEITADO nesta rodada: criaria superfície SSRF/
// vazamento nova; o caminho suportado é pasta local + cópia externa
// por rclone/Object Storage (docs/BACKUP-RESPONSABILIDADES.md).
const BACKUP_DIR = process.env.NOX_BACKUP_DIR || '';
const BACKUP_COPIA_DIR = process.env.NOX_BACKUP_COPIA_DIR || '';
const BACKUP_INTERVALO_HORAS = Math.max(1, parseInt(process.env.NOX_BACKUP_INTERVALO_HORAS || '24', 10) || 24);
const BACKUP_MANTER = Math.max(1, parseInt(process.env.NOX_BACKUP_MANTER || '14', 10) || 14);
const backupAutomatico = { ativo: !!BACKUP_DIR, ultimoEm: null, ultimoArquivo: null, ultimoErro: null, ultimaCopiaExternaEm: null };
async function executarBackupAutomatico() {
  if (!BACKUP_DIR) return;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const carimbo = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const destino = path.join(BACKUP_DIR, `nox-aurea-auto-${carimbo}.db`);
    await db.backup(destino);
    const copia = new Database(destino, { readonly: true });
    const integridade = copia.pragma('integrity_check', { simple: true });
    copia.close();
    if (integridade !== 'ok') {
      fs.rmSync(destino, { force: true });
      throw new Error(`integrity_check reprovou: ${integridade}`);
    }
    try { fs.chmodSync(destino, 0o600); } catch { /* sistema sem chmod */ }
    if (BACKUP_COPIA_DIR) {
      fs.mkdirSync(BACKUP_COPIA_DIR, { recursive: true });
      fs.copyFileSync(destino, path.join(BACKUP_COPIA_DIR, path.basename(destino)));
      backupAutomatico.ultimaCopiaExternaEm = new Date().toISOString();
    }
    // Rotação: mantém os BACKUP_MANTER mais novos desta pasta.
    const arquivos = fs.readdirSync(BACKUP_DIR)
      .filter(n => n.startsWith('nox-aurea-auto-') && n.endsWith('.db')).sort();
    for (const velho of arquivos.slice(0, Math.max(0, arquivos.length - BACKUP_MANTER)))
      fs.rmSync(path.join(BACKUP_DIR, velho), { force: true });
    backupAutomatico.ultimoEm = new Date().toISOString();
    backupAutomatico.ultimoArquivo = path.basename(destino);
    backupAutomatico.ultimoErro = null;
    console.log(`[NOX AUREA] Backup automático ok: ${destino}`);
  } catch (e) {
    backupAutomatico.ultimoErro = String(e.message || e);
    console.error(`[${new Date().toISOString()}] Backup automático falhou:`, e.message);
  }
}
if (BACKUP_DIR) {
  // Primeiro backup logo após subir (não espera 24h p/ provar que
  // funciona) e depois no intervalo. unref: não segura o processo.
  setTimeout(() => { executarBackupAutomatico(); }, 15000).unref();
  setInterval(() => { executarBackupAutomatico(); }, BACKUP_INTERVALO_HORAS * 3600000).unref();
}

// Persistência observável (só ADMIN; o /api/health público continua
// sem caminho nenhum): onde o banco está, se a pasta é gravável,
// modo do journal, tamanho e avisos honestos de ambiente efêmero.
app.get('/api/admin/persistencia', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const dir = path.dirname(DB_PATH);
  let diretorioGravavel = false;
  try { fs.accessSync(dir, fs.constants.W_OK); diretorioGravavel = true; } catch { /* sem escrita */ }
  let tamanhoBytes = null;
  try { tamanhoBytes = fs.statSync(DB_PATH).size; } catch { /* arquivo ainda não criado */ }
  const naRender = process.env.RENDER === 'true';
  const avisos = [];
  if (naRender && !DB_PATH.startsWith('/var/data'))
    avisos.push('Render sem disco persistente montado em /var/data: os dados somem em restart/redeploy. Use disco pago ou a hospedagem Oracle.');
  if (!diretorioGravavel) avisos.push('Pasta do banco NÃO é gravável pelo processo.');
  if (!BACKUP_DIR) avisos.push('Backup automático desligado (defina NOX_BACKUP_DIR). Resta o backup manual do admin.');
  if (BACKUP_DIR && !BACKUP_COPIA_DIR) avisos.push('Backup automático só local (defina NOX_BACKUP_COPIA_DIR p/ cópia fora da máquina).');
  res.json({
    versao: VERSAO,
    banco: { caminho: DB_PATH, diretorio: dir, diretorioGravavel, tamanhoBytes, journalMode: JOURNAL_MODE },
    ambiente: naRender ? 'render' : (process.env.NOX_AMBIENTE || 'local-ou-vm'),
    backupAutomatico: {
      ativo: backupAutomatico.ativo,
      intervaloHoras: BACKUP_DIR ? BACKUP_INTERVALO_HORAS : null,
      manter: BACKUP_DIR ? BACKUP_MANTER : null,
      copiaExternaConfigurada: !!BACKUP_COPIA_DIR,
      ultimoEm: backupAutomatico.ultimoEm,
      ultimoArquivo: backupAutomatico.ultimoArquivo,
      ultimaCopiaExternaEm: backupAutomatico.ultimaCopiaExternaEm,
      ultimoErro: backupAutomatico.ultimoErro,
    },
    avisos,
  });
});

app.get('/api/backup', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const backup = montarBackup();
  const tamanhoBytes = Buffer.byteLength(JSON.stringify(backup), 'utf8');
  const r = db.prepare('INSERT INTO backups (data, quem, tamanhoBytes, versao, estabelecimento_id) VALUES (?,?,?,3,?)')
    .run(agora(), req.usuario.login, tamanhoBytes, estabAtual());
  registrar(`Backup gerado por ${req.usuario.login} (${tamanhoBytes} bytes)`);
  res.json({ ...backup, backupRegistro: { id: Number(r.lastInsertRowid), tamanhoBytes } });
});
// Status p/ o banner do ADMIN: último backup e se está vencido (>7d).
app.get('/api/backup/status', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const ultimo = db.prepare('SELECT * FROM backups WHERE estabelecimento_id=? ORDER BY id DESC LIMIT 1')
    .get(estabAtual()) || null;
  let diasDesdeUltimo = null;
  if (ultimo) {
    const quando = new Date(String(ultimo.data).replace(' ', 'T') + 'Z').getTime();
    diasDesdeUltimo = Math.floor((Date.now() - quando) / 86400000);
  }
  res.json({
    ultimo, diasDesdeUltimo,
    alerta: !ultimo || diasDesdeUltimo > 7,
    totalBackups: db.prepare('SELECT count(*) c FROM backups WHERE estabelecimento_id=?').get(estabAtual()).c,
  });
});
// Comportamento definido (RC1): restaurar é uma transação atômica
// que SUBSTITUI os dados atuais do bar pelos do arquivo (rollback
// p/ o ponto do backup). Requisições que chegam durante esperam a
// transação e depois recebem erro claro (401: sessões dos outros
// usuários são derrubadas; só a do admin que restaurou sobrevive) —
// nunca 500 nem escrita parcial. Venda feita DEPOIS do backup e
// antes da restauração sai dos dados restaurados: por isso, com
// NOX_BACKUP_DIR ligado, um snapshot pré-restore é gravado antes
// (recuperável), e a resposta avisa. Sem backup automático, baixe
// um backup manual antes de restaurar (MANUAL.md).
app.post('/api/restore', auth, exigir('ADMINISTRADOR'), async (req, res) => {
  const b = req.body || {};
  if (b.app !== 'NOX AUREA' || !Array.isArray(b.produtos) || !Array.isArray(b.comandas) || !Array.isArray(b.itens) || !Array.isArray(b.usuarios))
    return res.status(400).json({ erro: 'Arquivo de backup inválido.' });
  for (const campo of ['clientes', 'pagamentos', 'fiadoBaixas', 'historico', 'config',
      'backups', 'lancamentosIdempotentes', 'preferenciasGarcom'])
    if (b[campo] !== undefined && b[campo] !== null && !Array.isArray(b[campo]))
      return res.status(400).json({ erro: `Arquivo de backup inválido: ${campo} precisa ser uma lista.` });
  if (Array.isArray(b.config)) {
    const chaves = new Set();
    for (const cf of b.config) {
      if (!cf || typeof cf.chave !== 'string' || chaves.has(cf.chave))
        return res.status(400).json({ erro: 'Arquivo de backup inválido: config com chave repetida ou inválida.' });
      chaves.add(cf.chave);
    }
  }
  const estabId = estabAtual();
  const tokenAtual = (req.headers.authorization || '').replace(/^Bearer /, '');
  const emCentavos = (obj, campoCentavos, campoReais) =>
    obj[campoCentavos] !== undefined && obj[campoCentavos] !== null
      ? Math.round(obj[campoCentavos]) : centavosDeReais(obj[campoReais]);
  let backupPrevio = null;
  if (BACKUP_DIR) {
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const destinoPrevio = path.join(BACKUP_DIR,
        `nox-aurea-pre-restore-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
      await db.backup(destinoPrevio);
      try { fs.chmodSync(destinoPrevio, 0o600); } catch { /* sem chmod */ }
      backupPrevio = path.basename(destinoPrevio);
    } catch (e) {
      return res.status(500).json({ erro: 'Não foi possível gravar o snapshot pré-restauração; restauração cancelada sem alterar nada.' });
    }
  }
  const usuariosIgnorados = [];
  try {
    db.transaction(() => {
      // Apaga SÓ os dados do próprio estabelecimento.
      const manterAdminAtual = !b.usuarios.some(u => normalizarLogin(u.login) === req.usuario.login);
      db.prepare('DELETE FROM sessoes WHERE estabelecimento_id=? AND token<>?').run(estabId, tokenAtual);
      for (const tabela of ['preferencias_produto', 'lancamentos_idempotentes', 'operacoes_idempotentes', 'fiado_baixas', 'pagamentos', 'itens',
        'comandas', 'clientes', 'produtos', 'historico', 'backups'])
        db.prepare(`DELETE FROM ${tabela} WHERE estabelecimento_id=?`).run(estabId);
      db.prepare('DELETE FROM config WHERE estabelecimento_id=?').run(estabId);
      if (manterAdminAtual)
        db.prepare('DELETE FROM usuarios WHERE estabelecimento_id=? AND id<>?').run(estabId, req.usuario.id);
      else
        db.prepare('DELETE FROM usuarios WHERE estabelecimento_id=?').run(estabId);
      // ID do arquivo é preservado se estiver livre; senão remapeia.
      const livre = (tabela, coluna, valor) => valor !== null && valor !== undefined
        && !db.prepare(`SELECT 1 FROM ${tabela} WHERE ${coluna}=?`).get(valor);
      const mapaProdutos = new Map(), mapaClientes = new Map(), mapaComandas = new Map(),
        mapaPagamentos = new Map(), mapaItens = new Map();
      const insProduto = db.prepare(`INSERT INTO produtos
        (id, nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, ativo, opcoes, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const pr of b.produtos) {
        const r = insProduto.run(livre('produtos', 'id', pr.id) ? pr.id : null, pr.nome, pr.categoria,
          emCentavos(pr, 'precoCentavos', 'preco'), pr.precoCustoCentavos ?? null,
          pr.estoque, pr.estoqueMinimo, pr.ativo ?? 1, pr.opcoes ?? null, estabId);
        mapaProdutos.set(pr.id, Number(r.lastInsertRowid));
      }
      const insCliente = db.prepare(`INSERT INTO clientes
        (id, nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, demonstracao, cpf)
        VALUES (?,?,?,?,?,?,?,?,?)`);
      for (const cl of (b.clientes || [])) {
        const r = insCliente.run(livre('clientes', 'id', cl.id) ? cl.id : null, cl.nome, cl.telefone ?? '',
          cl.limiteFiadoCentavos ?? centavosDeReais(cl.limiteFiado), cl.ativo ?? 1, cl.criado_em ?? null,
          estabId, cl.demonstracao ? 1 : 0, cl.cpf ?? null);
        mapaClientes.set(cl.id, Number(r.lastInsertRowid));
      }
      const insComanda = db.prepare(`INSERT INTO comandas
        (numero, tipo, cliente, responsavel, obs, abertura, fechamento, status,
         descontoCentavos, formaPagamento, totalFinalCentavos, taxaServicoCentavos,
         taxaServicoPercentual, clienteId, estabelecimento_id, demonstracao,
         nfce_status, nfce_chave, nfce_protocolo, nfce_url, nfce_erro, nfce_emitida_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const c of b.comandas) {
        const r = insComanda.run(livre('comandas', 'numero', c.numero) ? c.numero : null,
          c.tipo, c.cliente, c.responsavel, c.obs, c.abertura, c.fechamento, c.status,
          emCentavos(c, 'descontoCentavos', 'desconto'), c.formaPagamento,
          emCentavos(c, 'totalFinalCentavos', 'totalFinal'),
          c.taxaServicoCentavos ?? 0, c.taxaServicoPercentual ?? null,
          c.clienteId != null ? (mapaClientes.get(c.clienteId) ?? null) : null, estabId,
          c.demonstracao ? 1 : 0, c.nfce_status ?? null, c.nfce_chave ?? null,
          c.nfce_protocolo ?? null, c.nfce_url ?? null, c.nfce_erro ?? null, c.nfce_emitida_em ?? null);
        mapaComandas.set(c.numero, Number(r.lastInsertRowid));
      }
      const insPagamento = db.prepare(`INSERT INTO pagamentos
        (id, comanda_numero, cliente_id, forma, valorCentavos, recebidoCentavos, trocoCentavos,
         tipo, subtotalCentavos, taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id, grupo_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const pg of (b.pagamentos || [])) {
        if (!mapaComandas.has(pg.comanda_numero)) continue;
        const r = insPagamento.run(livre('pagamentos', 'id', pg.id) ? pg.id : null,
          mapaComandas.get(pg.comanda_numero),
          pg.cliente_id != null ? (mapaClientes.get(pg.cliente_id) ?? null) : null, pg.forma,
          pg.valorCentavos, pg.recebidoCentavos ?? null, pg.trocoCentavos ?? 0, pg.tipo || 'FECHAMENTO',
          pg.subtotalCentavos ?? null, pg.taxaServicoCentavos ?? null, pg.descontoCentavos ?? null,
          pg.registradoPor ?? null, pg.data ?? null, estabId,
          typeof pg.grupo_id === 'string' ? pg.grupo_id : null);
        mapaPagamentos.set(pg.id, Number(r.lastInsertRowid));
      }
      const insItem = db.prepare(`INSERT INTO itens
        (id, comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, pago, pagamentoId, estabelecimento_id, rodada_id, baixou_estoque, cancelado_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const i of b.itens) {
        if (!mapaComandas.has(i.comanda_numero) || !mapaProdutos.has(i.produto_id)) continue;
        const r = insItem.run(livre('itens', 'id', i.id) ? i.id : null,
          mapaComandas.get(i.comanda_numero), mapaProdutos.get(i.produto_id), i.qtd,
          emCentavos(i, 'precoUnitCentavos', 'precoUnit'), i.obs, i.status, i.lancadoPor, i.hora,
          i.pago ? 1 : 0, i.pagamentoId != null ? (mapaPagamentos.get(i.pagamentoId) ?? null) : null, estabId,
          typeof i.rodada_id === 'string' ? i.rodada_id : null,
          i.baixou_estoque === 0 || i.baixou_estoque === 1 ? i.baixou_estoque : null,
          typeof i.cancelado_em === 'string' ? i.cancelado_em : null);
        mapaItens.set(i.id, Number(r.lastInsertRowid));
      }
      const insBaixa = db.prepare(`INSERT INTO fiado_baixas
        (id, cliente_id, comanda_numero, forma, valorCentavos, registradoPor, data, obs, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?)`);
      for (const bx of (b.fiadoBaixas || [])) {
        if (!mapaClientes.has(bx.cliente_id)) continue;
        insBaixa.run(livre('fiado_baixas', 'id', bx.id) ? bx.id : null, mapaClientes.get(bx.cliente_id),
          bx.comanda_numero != null ? (mapaComandas.get(bx.comanda_numero) ?? null) : null, bx.forma,
          bx.valorCentavos, bx.registradoPor ?? null, bx.data ?? null, bx.obs ?? '', estabId);
      }
      const insHistorico = db.prepare('INSERT INTO historico (id, data, texto, estabelecimento_id) VALUES (?,?,?,?)');
      for (const h of (b.historico || []))
        insHistorico.run(livre('historico', 'id', h.id) ? h.id : null, h.data, h.texto, estabId);
      const insConfig = db.prepare('INSERT INTO config (estabelecimento_id, chave, valor) VALUES (?,?,?)');
      for (const cf of (b.config || [])) {
        if (cf.chave === 'totalCaixa') // backup v1: reais -> centavos
          insConfig.run(estabId, 'totalCaixaCentavos', String(centavosDeReais(parseFloat(cf.valor) || 0)));
        else insConfig.run(estabId, cf.chave, cf.valor);
      }
      garantirConfigPadrao(estabId, req.estabelecimento.nome);
      if (getConfig('catalogoVersao', estabId) === null) setConfig('catalogoVersao', '2', estabId);
      const insUsuario = db.prepare(`INSERT INTO usuarios
        (id, nome, login, senhaHash, salt, perfil, ativo, taxaComissao, tentativas, bloqueado,
         trocarSenha, bloqueado_ate, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      const loginsRestaurados = new Set();
      for (const u of b.usuarios) {
        const login = normalizarLogin(u.login);
        // Login que já existe em outro bar (ou repetido no arquivo):
        // ignora e avisa — nunca rouba a conta de outro estabelecimento.
        if (!loginValido(login) || loginsRestaurados.has(login)
            || db.prepare('SELECT id FROM usuarios WHERE login=?').get(login)) {
          usuariosIgnorados.push(u.login);
          continue;
        }
        insUsuario.run(livre('usuarios', 'id', u.id) ? u.id : null, u.nome, login, u.senhaHash, u.salt,
          u.perfil, u.ativo ?? 1, u.taxaComissao, u.tentativas || 0, u.bloqueado || 0,
          u.trocarSenha || 0, u.bloqueado_ate ?? null, estabId);
        loginsRestaurados.add(login);
      }
      const insBackup = db.prepare(
        'INSERT INTO backups (id, data, quem, tamanhoBytes, versao, estabelecimento_id) VALUES (?,?,?,?,?,?)');
      for (const bk of (b.backups || []))
        insBackup.run(livre('backups', 'id', bk.id) ? bk.id : null, bk.data, bk.quem,
          bk.tamanhoBytes, bk.versao ?? 2, estabId);
      const insIdempotente = db.prepare(`INSERT OR IGNORE INTO lancamentos_idempotentes
        (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?)`);
      for (const l of (b.lancamentosIdempotentes || [])) {
        const login = normalizarLogin(l.usuario_login);
        if (!loginsRestaurados.has(login) && login !== req.usuario.login) continue;
        if (l.usuario_login && chaveIdempotenciaValida(l.chave))
          insIdempotente.run(login, l.chave,
            l.item_id != null ? (mapaItens.get(l.item_id) ?? null) : null,
            l.comanda_numero != null ? (mapaComandas.get(l.comanda_numero) ?? null) : null,
            l.produto_id != null ? (mapaProdutos.get(l.produto_id) ?? null) : null,
            l.criado_em ?? null, estabId);
      }
      // v3: preferências do garçom — remapeia usuário (pelo login,
      // só quem foi restaurado ou é o admin atual) e produto; login
      // que existe em outro bar nunca recebe preferência aqui.
      const insPreferencia = db.prepare(`INSERT OR REPLACE INTO preferencias_produto
        (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
        VALUES (?,?,?,?,?,?)`);
      for (const pf of (b.preferenciasGarcom || b.preferencias || [])) {
        const loginPf = normalizarLogin(pf.usuario_login || pf.login);
        if (!loginsRestaurados.has(loginPf) && loginPf !== req.usuario.login) continue;
        const dono = db.prepare('SELECT id FROM usuarios WHERE login=? AND estabelecimento_id=?')
          .get(loginPf, estabId);
        const produtoId = mapaProdutos.get(pf.produto_id ?? pf.produtoId);
        if (!dono || !produtoId) continue;
        insPreferencia.run(dono.id, estabId, produtoId, pf.favorito ? 1 : 0,
          pf.ultima_opcao ?? pf.ultimaOpcao ?? null, pf.atualizado_em ?? null);
      }
      // A sessão atual continua válida, apontando p/ o admin restaurado
      // (ou mantido, se o arquivo não tinha o login dele).
      const adminAgora = db.prepare('SELECT id FROM usuarios WHERE login=? AND estabelecimento_id=?')
        .get(req.usuario.login, estabId);
      if (adminAgora)
        db.prepare('UPDATE sessoes SET usuario_id=?, estabelecimento_id=? WHERE token=?')
          .run(adminAgora.id, estabId, tokenAtual);
      registrar('Backup restaurado por ' + req.usuario.login
        + (usuariosIgnorados.length ? ` (usuários ignorados por login já existente: ${usuariosIgnorados.join(', ')})` : ''), estabId);
    })();
    res.json({ ok: true, usuariosIgnorados, backupPrevio, aviso: 'Dados substituídos pelos do arquivo; sessões dos outros usuários foram encerradas.' });
  } catch (e) {
    console.error(`[${new Date().toISOString()}] Falha ao restaurar backup:`, e);
    res.status(500).json({ erro: 'Falha ao restaurar backup. Confira se o arquivo é um backup válido do NOX AUREA.' });
  }
});

// Rota de API que não existe: 404 em JSON (nunca HTML de erro).
app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

// Frontend: qualquer rota não-API serve o index.
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Handler global de erros: o cliente recebe sempre JSON {erro}, sem
// stack trace; o erro completo vai pro log do servidor com timestamp.
// (JSON malformado no corpo cai aqui também — vira 400 amigável.)
app.use((err, req, res, next) => {
  console.error(`[${new Date().toISOString()}] Erro em ${req.method} ${req.originalUrl}:`, err);
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400))
    return res.status(400).json({ erro: 'Dados inválidos enviados ao servidor.' });
  if (err.type === 'entity.too.large')
    return res.status(413).json({ erro: 'Arquivo ou dados grandes demais.' });
  res.status(500).json({ erro: 'Erro interno do servidor. Tente de novo.' });
});

app.listen(PORT, () => {
  console.log(`NOX AUREA v${VERSAO} standalone rodando em http://localhost:${PORT}`);
  console.log(`Banco: ${DB_PATH} (journal=${JOURNAL_MODE}) | Backup automático: ${BACKUP_DIR ? BACKUP_DIR + ' a cada ' + BACKUP_INTERVALO_HORAS + 'h' : 'desligado'} | Estabelecimentos: ${db.prepare('SELECT count(*) c FROM estabelecimentos').get().c} | Produtos: ${db.prepare('SELECT count(*) c FROM produtos').get().c} | Usuários: ${db.prepare('SELECT count(*) c FROM usuarios').get().c} | Super-admin: ${SUPER_ADMIN_ATIVO ? 'ativo' : 'desativado'}`);
});
