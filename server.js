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
// Modularização (docs/PLANO-MODULARIZACAO.md): este arquivo é só
// composição — fundação em src/*.js, rotas por domínio em src/rotas/*.js,
// dependências explícitas via factory(deps), uma conexão SQLite, ordem
// de registro das rotas idêntica à do monolito original.
// ============================================================================
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { VERSAO, PORT, SUPER_ADMIN_ATIVO } = require('./src/config');
const { registrarLog, middlewareObservabilidade } = require('./src/log');
const { rotaApiNaoEncontrada, middlewareErros } = require('./src/erros');

// Composição (injeção explícita): fundação recebe deps, nunca importa rotas.
const { db, DB_PATH, JOURNAL_MODE } = require('./src/banco')();
const deps = { db, DB_PATH, JOURNAL_MODE, express, crypto, fs, path, Database,
  ...require('./src/config'), ...require('./src/contexto'), ...require('./src/tempo'),
  ...require('./src/dinheiro'), ...require('./src/validacao'), ...require('./src/log') };
Object.assign(deps, require('./src/config-casa')(deps));
Object.assign(deps, require('./src/estabelecimentos')(deps));
Object.assign(deps, require('./src/schema')(deps));
deps.inicializarBanco();
const { garantirConfigPadrao } = deps;

for (const e of db.prepare('SELECT id, nome FROM estabelecimentos').all())
  garantirConfigPadrao(e.id, e.nome);

Object.assign(deps, require('./src/catalogo')(deps));
deps.inicializarCatalogo();
Object.assign(deps, require('./src/seguranca')(deps));
Object.assign(deps, require('./src/auth')(deps));

Object.assign(deps, require('./src/rotas/comandas')(deps));

Object.assign(deps, require('./src/nfce')(deps));
Object.assign(deps, require('./src/paginas')(deps));
Object.assign(deps, require('./src/backup')(deps));
deps.iniciarBackupAutomatico();
const { BACKUP_DIR, BACKUP_INTERVALO_HORAS } = deps;

Object.assign(deps, require('./src/rotas/auth-rotas')(deps));
Object.assign(deps, require('./src/rotas/produtos')(deps));
Object.assign(deps, require('./src/rotas/garcom')(deps));
Object.assign(deps, require('./src/rotas/fechamento')(deps));

Object.assign(deps, require('./src/rotas/clientes')(deps));
Object.assign(deps, require('./src/rotas/gestao')(deps));
Object.assign(deps, require('./src/rotas/publico')(deps));
Object.assign(deps, require('./src/rotas/admin-sistema')(deps));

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
app.use(middlewareObservabilidade); // request-id + log de acesso JSON
// Headers de segurança em toda resposta (API e páginas).
// CSP FECHADA (sem 'unsafe-inline'/'unsafe-eval'): o frontend é só
// arquivos da própria origem (public/app.js, app.css, tema.js,
// fila-offline.js; páginas públicas com paginas.css/conheca.css/
// conheca.js), eventos por delegação data-acao e estilo dinâmico via
// CSSOM — nada de script/estilo/handler inline (docs/FRONTEND.md).
// Nada carrega de fora (sem CDN/fonte/script externo), sem objetos/
// plugins, sem iframe de terceiros, formulário só p/ a própria origem
// e conexão só com a própria origem (um XSS não consegue exfiltrar p/
// servidor do atacante). img data:/blob: = QR do cardápio e prévia de
// impressão.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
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
  // camera=(self): SÓ a própria página pode pedir a câmera (leitor de
  // QR da comanda). camera=() desligava até para nós — getUserMedia
  // rejeitava sem o celular sequer pedir permissão (bug v3.3.0).
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), payment=()');
  next();
});
app.use(express.json({ limit: '10mb' })); // backup/restauração pode passar de 100kb
app.use(express.static(path.join(__dirname, 'public')));

deps.registrarRotasAuth(app);

deps.registrarRotasProdutos(app);
deps.registrarRotasComandas(app);

deps.registrarRotasGarcom(app);
deps.registrarTransferirJuntar(app);

deps.registrarRotasFechamento(app);
deps.registrarMinhasVendas(app);

deps.registrarGestaoBase(app);

deps.registrarRotasClientes(app);

deps.registrarGestaoDashboard(app);
deps.registrarRotasNfce(app);

deps.registrarCardapioApi(app);
deps.registrarPaginaCardapio(app);

deps.registrarPaginasLegais(app);

deps.registrarDemoAjuda(app);
deps.registrarPaginaAjuda(app);

deps.registrarPaginaConheca(app);

deps.registrarAdminSistema(app);

// Rota de API que não existe: 404 em JSON (nunca HTML de erro).
app.use('/api', rotaApiNaoEncontrada);

// Frontend: qualquer rota não-API serve o index.
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Handler global de erros: JSON {erro, requestId} sem stack pro
// cliente; stack só no log estruturado do servidor (src/erros.js).
app.use(middlewareErros);

const servidorHttp = app.listen(PORT, () => {
  registrarLog('info', 'NOX AUREA standalone rodando', {
    versao: VERSAO, porta: Number(PORT), banco: DB_PATH, journal: JOURNAL_MODE,
    backupAutomatico: BACKUP_DIR ? BACKUP_DIR + ' a cada ' + BACKUP_INTERVALO_HORAS + 'h' : 'desligado',
    estabelecimentos: db.prepare('SELECT count(*) c FROM estabelecimentos').get().c,
    produtos: db.prepare('SELECT count(*) c FROM produtos').get().c,
    usuarios: db.prepare('SELECT count(*) c FROM usuarios').get().c,
    superAdmin: SUPER_ADMIN_ATIVO ? 'ativo' : 'desativado',
  });
});

// Shutdown gracioso (SIGTERM do Render/systemd, SIGINT do Ctrl+C):
// para de aceitar conexões, espera as em andamento, fecha o banco
// (checkpoint do WAL) e sai limpo. Timeout de segurança: se alguma
// conexão travar o fechamento, força o encerramento em 10s.
let encerrando = false;
function encerrar(sinal) {
  if (encerrando) return;
  encerrando = true;
  registrarLog('info', 'encerrando (shutdown gracioso)', { sinal });
  const forcar = setTimeout(() => {
    registrarLog('warn', 'shutdown forçado após timeout de segurança');
    try { servidorHttp.closeAllConnections(); } catch { /* Node antigo */ }
    try { db.close(); } catch { /* já fechado */ }
    process.exit(0);
  }, 10000);
  forcar.unref();
  servidorHttp.close(() => {
    clearTimeout(forcar);
    try { db.close(); } catch { /* já fechado */ }
    registrarLog('info', 'encerrado limpo', { sinal });
    process.exit(0);
  });
  // Conexões keep-alive ociosas não podem segurar o shutdown.
  try { servidorHttp.closeIdleConnections(); } catch { /* Node antigo */ }
}
process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
