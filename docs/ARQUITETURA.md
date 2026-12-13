# Arquitetura — NOX AUREA v3.2.0

Documento de engenharia: como o sistema é montado, onde mora cada
responsabilidade e como rodar/testar. Regras de negócio e uso estão no
`README.md`/`MANUAL.md`; venda/implantação, no `VENDA.md`. Decisões
estruturais e seus porquês estão nos ADRs em [`docs/adr/`](adr/).

A v3.2.0 é a **elevação sênior** sobre a v3.1.1: backend modularizado,
frontend sem código inline, CSP fechada, migrações versionadas,
observabilidade, lint/tipos/formatação seletiva e documentação — **sem
mudança de comportamento nem de regras** (mesma API, mesmo banco, mesmo
visual "noite dourada").

## Visão geral

```
Celular do bar (PWA, public/)          Servidor (um processo Node 24)
┌────────────────────────────┐        ┌──────────────────────────────────┐
│ index.html (casca)         │  HTTPS │ server.js — só composição        │
│ tema.js → app.css          │ ─────► │  ├─ middlewareObservabilidade    │
│ fila-offline.js → app.js   │  JSON  │  ├─ headers de segurança + CSP   │
│ sw.js (cache da casca)     │ ◄───── │  ├─ express.json + estáticos     │
└────────────────────────────┘        │  ├─ rotas (src/rotas/*.js)       │
                                      │  ├─ 404 de API em JSON           │
Páginas públicas (/conheca,           │  ├─ fallback SPA (index.html)     │
/cardapio, /ajuda, /termos,           │  └─ middlewareErros (JSON)       │
/privacidade) — src/paginas.js        │ Fundação: src/*.js               │
com CSS/JS externos em public/        │ Banco: SQLite (better-sqlite3),   │
                                      │ uma conexão, WAL, transações     │
                                      └──────────────────────────────────┘
```

- **Um processo, um banco, vários bares.** Multi-estabelecimento com
  isolamento total: toda tabela de dados tem `estabelecimento_id` e toda
  consulta filtra pelo estabelecimento do usuário autenticado (ID de
  outro bar = 404, sem vazar existência). O login é único global — é ele
  que resolve o estabelecimento.
- **Dinheiro em centavos inteiros** ponta a ponta (banco/API/frontend);
  reais só formatados para exibição.
- **Sem bundler, sem framework no frontend, sem CDN**: tudo é arquivo da
  própria origem, o que permite a CSP fechada (ver abaixo).

## Fluxo de uma requisição

1. `middlewareObservabilidade` (`src/log.js`): gera/propaga
   `x-request-id` (validado, anti log-injection) e, ao fim da resposta,
   registra o acesso em JSON (método, rota sem query, status, duração;
   estabelecimento/login quando autenticado). Nunca corpo, senha ou token.
2. Headers de segurança + CSP (em `server.js`, toda resposta).
3. `express.json` (limite 10 MB p/ backup/restore) e arquivos estáticos
   de `public/`.
4. Rota do domínio (`src/rotas/*.js`), registrada **na mesma ordem do
   monolito original** — ordem importa no Express (rota genérica antes
   da específica muda o roteamento em silêncio).
5. `auth` (`src/auth.js`) resolve a sessão, confere bloqueio/trial/demo
   e roda o restante dentro de `comEstabelecimento(...)`
   (AsyncLocalStorage, `src/contexto.js`); `exigir(perfil)` barra perfil
   sem permissão **no servidor**, em cada endpoint.
6. A regra roda em transação na conexão única quando é operação crítica
   (lançar/cancelar/transferir/juntar/fechar/restore): ou grava tudo, ou
   nada.
7. Erro esperado (`erroHttp(status, mensagem)`) e erro inesperado saem
   pelo `middlewareErros` (`src/erros.js`) como JSON `{erro, requestId}`,
   sem stack para o cliente; o stack vai só para o log do servidor.
   Rota `/api/*` inexistente é 404 em JSON; rota não-API serve a casca.

## Módulos e responsabilidades

Composição por **injeção explícita**: `server.js` monta um objeto `deps`
e cada módulo é uma factory `module.exports = function criarX(deps) {...}`
que devolve suas funções. Fundação nunca importa rotas; rotas importam
fundação via `deps`. Uma única conexão SQLite para o app inteiro —
transação é sempre na mesma conexão.

### Fundação (`src/`)

| Módulo | Responsabilidade |
|---|---|
| `config.js` | Constantes e variáveis de ambiente (versão, porta, limites, demo, super-admin). |
| `contexto.js` | AsyncLocalStorage do estabelecimento da requisição (`estabAtual`/`comEstabelecimento`). |
| `tempo.js` | Instantes UTC no banco × dia/mês no relógio do bar (`NOX_FUSO_HORAS`, padrão −3). |
| `dinheiro.js` | Centavos: formatar, validar, percentual, teto anti-overflow. |
| `validacao.js` | Validações puras (login, texto, período, formas de pagamento, `erroHttp`). |
| `log.js` | Log estruturado JSON + request-id (observabilidade). |
| `erros.js` | 404 de API e handler central de erros em JSON. |
| `banco.js` | Abertura da conexão SQLite única (`DB_PATH`, fallback sem disco, WAL). |
| `schema.js` | Schema + migrações versionadas de subida (ver [MIGRACOES.md](MIGRACOES.md)). |
| `config-casa.js` | Config por estabelecimento, defaults, histórico (`registrar`), config vigente. |
| `estabelecimentos.js` | Slug, estado/trial/demo, apagar estabelecimento, limpar demos expiradas. |
| `catalogo.js` | Catálogo padrão v2 (52 produtos), semeadura e criação de estabelecimento. |
| `seguranca.js` | PBKDF2 (120k iterações + salt), código de recuperação, bloqueio, throttles. |
| `auth.js` | Middlewares `auth`, `exigir(perfil)` e `superAuth`. |
| `backup.js` | Backup por estabelecimento + backup automático com rotação/cópia externa. |
| `nfce.js` | Config e emissão NFC-e via provedor (desativada sem credenciais; falha nunca impede o fechamento). |
| `paginas.js` | HTML de `/cardapio`, `/termos`, `/privacidade`, `/ajuda`, `/conheca` (CSS/JS externos). |

### Rotas (`src/rotas/`)

| Módulo | Domínio |
|---|---|
| `auth-rotas.js` | Health/readiness, setup/onboarding, login, recuperação, `me`/senha. |
| `produtos.js` | Produtos, estoque, inventário. |
| `comandas.js` | Abrir, lançar, cancelar, transferir, juntar + helpers compartilhados (idempotência, parcelas, fiado). |
| `garcom.js` | Atalhos, rodada/repetir, desfazer (30s), MINHAS VENDAS/comissão. |
| `fechamento.js` | Divisão, pagamento parcial por itens, fechamento. |
| `clientes.js` | Clientes, fiado, baixas. |
| `gestao.js` | Usuários, config, caixa, dashboard, relatórios, CSV, auditoria, recibo/ticket. |
| `publico.js` | Cardápio público (API), demonstração um-clique, ajuda (API). |
| `admin-sistema.js` | Estabelecimento/exportação/exclusão, super-admin, backup/restore, persistência. |

### Frontend (`public/`)

Casca + arquivos externos, eventos por delegação `data-acao`, utilitários
CSS `u-*`, service worker com cache versionado da casca (API nunca entra
no cache). Detalhes, CSP final e verificação em
[FRONTEND.md](FRONTEND.md) — não duplicados aqui.

## Multi-tenant e AsyncLocalStorage

O isolamento **não** depende do contexto: cada consulta SQL filtra
`estabelecimento_id` explicitamente. O AsyncLocalStorage
(`src/contexto.js`) existe só para os helpers compartilhados
(`getConfig`/`setConfig`/`registrar`/`configCasa` em `config-casa.js`)
saberem "de qual bar é esta requisição" sem receber o id em toda
chamada. O `auth` grava o contexto uma vez (`comEstabelecimento`) e o
`next()` roda dentro dele; fora de requisição autenticada (subida,
backup automático), quem chama passa o id explicitamente.

## Offline e idempotência

- **Lançamento offline**: sem rede, o lançamento do garçom fica na fila
  do aparelho (`public/fila-offline.js`, lógica pura testável em Node;
  persistência em IndexedDB pelo `app.js`) e é enviado ao reconectar,
  na ordem, só pelo mesmo login que o criou. Recusa de negócio fica
  visível como FALHA com o motivo — nunca some sozinha.
- **Idempotência no servidor**: cada lançamento/pagamento carrega
  `chaveIdempotencia` (UUID gerado no aparelho, um por tentativa).
  Reenvio da mesma chave devolve o resultado original (`duplicado:
  true`) sem duplicar item, baixar estoque duas vezes ou cobrar de
  novo; chave reusada para outra comanda/produto é 409. Registro em
  `lancamentos_idempotentes` (por usuário + chave + estabelecimento),
  gravado na mesma transação da operação. Ver
  [ADR 0004](adr/0004-idempotencia-offline-financeira.md).

## Backup e restore

- **Backup por estabelecimento** (JSON, formato v3 em centavos;
  restore aceita v1/v2 e converte): `src/backup.js` monta,
  `src/rotas/admin-sistema.js` expõe baixar/restaurar. Restore é
  transação atômica que substitui os dados do bar e derruba as sessões
  (exceto a do admin que restaurou).
- **Backup automático do arquivo** (opcional): `NOX_BACKUP_DIR` liga a
  cópia periódica do SQLite com `integrity_check`, rotação
  (`NOX_BACKUP_MANTER`, padrão 14), intervalo
  (`NOX_BACKUP_INTERVALO_HORAS`, padrão 24) e cópia externa opcional
  (`NOX_BACKUP_COPIA_DIR`). Na Oracle, o timer do systemd
  (`deploy/oracle/`) faz o backup diário da VM.
- Responsabilidades e limites do backup estão em
  [BACKUP-RESPONSABILIDADES.md](BACKUP-RESPONSABILIDADES.md).

## Migrações

Versionadas em `src/schema.js` (`schema_migracoes`, uma transação por
migração, baseline v1 idempotente sobre bancos antigos). Como adicionar
a próxima e o que **não** é migração: [MIGRACOES.md](MIGRACOES.md).

## Observabilidade

- Log estruturado: uma linha JSON por evento (`ts`, `nivel`, `mensagem`
  + campos), fácil de filtrar no Render/Oracle/journald. Segredo, senha,
  token e corpo de requisição **nunca** entram no log.
- `x-request-id` em toda resposta; erro devolve o mesmo id para cruzar
  com o log.
- `GET /api/health` (liveness: processo de pé + banco responde, sem
  vazar caminho) e `GET /api/health/ready` (readiness: banco responde
  **e** schema migrado até a última versão; senão 503).
- Shutdown gracioso em SIGTERM/SIGINT: para de aceitar, espera as
  conexões, fecha o banco (checkpoint do WAL), sai limpo; timeout de
  segurança de 10s. Ver [ADR 0006](adr/0006-logs-json-request-id.md).

## CSP e frontend

CSP fechada sem `'unsafe-inline'`/`'unsafe-eval'`:
`script-src 'self'; style-src 'self'` e o restante travado na própria
origem (`object-src 'none'`, `frame-ancestors 'none'` etc.). Isso só é
possível porque não há script/estilo/handler inline em nenhuma
superfície — estrutura, delegação de eventos e checks em
[FRONTEND.md](FRONTEND.md) e [ADR 0003](adr/0003-frontend-vanilla-sem-bundler-csp-sem-inline.md).

## Deploy

- **Render** (`render.yaml`, Blueprint): plano free dorme após 15 min e
  **não tem disco persistente** — dados somem em restart/redeploy; serve
  para teste/demo. Produção no Render exige instância paga + disco
  montado em `/var/data` (o `DB_PATH` já aponta para lá; descomentar o
  bloco `disk:` junto com `plan: starter`). `NOX_TRUST_PROXY=1` porque há
  um proxy conhecido na frente (IP real p/ throttles).
- **Oracle Cloud Always Free** (`deploy/oracle/`): VM ARM com systemd +
  Caddy (HTTPS automático), backup diário com rotação, atualização com
  backup prévio e rollback. Guia completo em `deploy/oracle/README.md`.
  É o caminho de produção escolhido (pendente de conta/CNPJ — ver
  `VENDA.md`); sem domínio próprio, endereço `sslip.io` com HTTPS válido.
- Nos dois casos: `SUPER_ADMIN_TOKEN` só em variável de ambiente/arquivo
  fora do git; sem ela (ou curta), `/api/super/*` responde 404.

## Como rodar, testar e checar qualidade

```bash
npm install
npm start                  # http://localhost:3000 (banco em data/nox-aurea.db)
DB_PATH=/tmp/teste.db npm start   # banco descartável p/ experimentar

npm run test:all           # 552 checks, 12 suítes, bancos temporários
npm run lint               # ESLint (flat config) — backend, frontend, testes
npm run format:check       # Prettier no escopo seletivo (abaixo)
npm run typecheck          # tsc --checkJs strict nos módulos puros (JSDoc)
npm run test:coverage      # test:all sob c8 (cobertura de server.js + src/**)
```

- **Testes nunca tocam o banco entregue/real**: cada suíte sobe o
  próprio servidor com `DB_PATH` temporário. `test-all.js` orquestra as
  12 suítes e imprime a contagem por suíte.
- **CI** (`.github/workflows/test.yml`): Node 24, `npm ci`, depois
  `lint` → `format:check` → `typecheck` → `test:all`, em push/PR na
  `main`.
- **Cobertura** (`c8`): o `NODE_V8_COVERAGE` propaga para os servidores
  filhos que as suítes sobem, então o relatório cobre `server.js` +
  `src/**` de verdade (frontend `public/*.js` não é executado pelas
  suítes — é auditado estaticamente em `test-layout.js`/`test-refino.js`
  e só o celular valida o comportamento). Sem meta numérica forçada: o
  número serve para achar módulo sem teste, não para enfeitar.
- **Prettier seletivo (decisão registrada)**: formatar o projeto inteiro
  de uma vez geraria um diff de ~12 mil linhas (medido na v3.2.0),
  incluindo template literals de HTML em `public/app.js` e
  `src/paginas.js` — risco alto, ganho zero de comportamento. Então o
  `format`/`format:check` cobre só os módulos puros/pequenos já
  modularizados (`eslint.config.js`, `tsconfig.json`, `src/config.js`,
  `contexto.js`, `tempo.js`, `dinheiro.js`, `validacao.js`, `log.js`,
  `erros.js`). Para expandir depois, módulo a módulo, com a suíte verde
  antes/depois: `npx prettier --write src/<modulo>.js` e acrescentar o
  arquivo aos scripts `format`/`format:check` no `package.json`.
- **Tipos sem TypeScript**: JSDoc + `@ts-check` nos módulos puros,
  conferidos por `tsc --noEmit --checkJs` (strict) via `npm run
  typecheck`. Ver [ADR 0005](adr/0005-sem-typescript-agora-jsdoc.md).

## Histórico da estrutura

O plano e os princípios da modularização (extração mecânica, um módulo
por commit, suíte verde a cada passo) estão em
[PLANO-MODULARIZACAO.md](PLANO-MODULARIZACAO.md) — documento histórico
da v3.1.0, já executado: `server.js` saiu de 4.005 linhas para só
composição (~260) e o frontend saiu do `index.html` monolito para
arquivos externos.
