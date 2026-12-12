# Plano de modularização gradual do `server.js` — NOX AUREA

> Documento interno de engenharia (não é rascunho comercial). **Nenhuma
> refatoração foi executada** — este é só o plano seguro para quando ela
> for feita. Estado de referência: v3.1.0, `server.js` com 4.005 linhas,
> Express 5 + better-sqlite3, suíte com 460 checks.

## 1. Princípios (o que torna a modularização segura)

1. **Extração mecânica, comportamento idêntico.** Cada passo move código
   como ele está (mesmos nomes, mesmas consultas SQL, mesmas mensagens
   de erro, mesmos status HTTP) e só adiciona `require`/`module.exports`.
   Refatorar lógica, renomear ou "melhorar" fica para depois, em commit
   separado e com teste próprio.
2. **Um módulo por commit.** Commit pequeno, revisável e revertível
   sozinho (`git revert` de um passo não desfaz os outros).
3. **Suíte verde antes e depois de cada passo.** Rodar a suíte completa
   (`npm run test:all`) com a árvore limpa antes de começar (baseline) e
   de novo após cada extração; só commitar com tudo verde. Se algo
   quebrar, o problema está naquele passo — corrigir ou reverter, nunca
   empilhar o próximo módulo por cima de teste vermelho.
4. **Sem mudar o banco nem o contrato da API.** Schema, migrações,
   formato de backup/exportação e respostas JSON não mudam por causa da
   modularização.
5. **CommonJS continua.** O projeto é `require`/`module.exports`; não
   migrar para ESM/TypeScript no meio do caminho — isso é outro projeto.
6. **Banco real intocado.** Testes sempre em bancos temporários, como
   hoje; modularização não roda contra `data/nox-aurea.db` entregue.

> Observação de estado: na v3.1.0 o `package.json` ainda lista as
> suítes separadas (`test`, `test:fase2`, `test:fase3`, `test:fase4`,
> `test:profissional`, `test:final`, `test:layout`, `test:refino`) e a
> `test-api.js` espera um servidor já de pé (`BASE=...`). Se o script
> agregador `test:all` ainda não existir quando a modularização começar,
> o **passo zero** é criá-lo (só orquestra as suítes atuais, incluindo
> subir o servidor temporário para a `test-api.js`, sem alterar nenhum
> check) e confirmar os 460 checks verdes como baseline.

## 2. Mapa atual do monolito (referência p/ os cortes)

Ordem aproximada dentro do `server.js` v3.1.0: cabeçalho/histórico →
constantes e variáveis de ambiente → contexto do estabelecimento
(AsyncLocalStorage) e datas/fuso → abertura do banco → schema e
migrações (centavos, multi-estabelecimento, catálogo) → config/
histórico por estabelecimento → dinheiro em centavos e validações →
segurança PBKDF2/sessões → app Express, middlewares e `auth`/`exigir` →
rotas por domínio (setup/login, produtos, comandas/itens, garçom/
rodada/desfazer, fechamento, minhas vendas, relatórios, usuários,
config, clientes/fiado, dashboard, CSV, auditoria, recibo/ticket,
NFC-e, cardápio público, termos/privacidade, demo, ajuda, `/conheca`,
estabelecimento/exportação, super-admin, backup/restore) → páginas HTML
embutidas (cardápio, termos, privacidade, ajuda, `/conheca`) → fallback
SPA e `listen`.

O acoplamento real está em três pontos que quase tudo usa: o objeto
`db`, o contexto do estabelecimento (`estabAtual()`/`comEstabelecimento`)
e helpers compartilhados (`registrar`, `getConfig`/`setConfig`,
formatação de centavos). O plano trata esses três como fundação e só
depois move rotas.

## 3. Ordem de extração sugerida

Estrutura-alvo enxuta (criar as pastas conforme os passos, sem
antecipar):

```
server.js            (só monta o app e sobe o servidor, no fim do plano)
src/
  config.js          constantes e variáveis de ambiente
  tempo.js           agora/fuso/datas locais
  dinheiro.js        centavos: formatar, validar, percentual
  validacao.js       textos, limites e validações puras
  banco.js           abertura do SQLite (DB_PATH e fallback)
  schema.js          CREATE TABLE + migrações idempotentes
  contexto.js        AsyncLocalStorage do estabelecimento
  config-casa.js     getConfig/setConfig, defaults, registrar (histórico)
  seguranca.js       PBKDF2, código de recuperação, sessões, throttle
  auth.js            middleware auth, exigir(perfil), superAuth
  catalogo.js        catálogo padrão v2 e semeadura
  backup.js          montarBackup + restauração
  nfce.js            config e emissão via provedor
  paginas.js         HTML de /cardapio, /termos, /privacidade, /ajuda, /conheca
  rotas/
    auth-rotas.js    setup, login, recuperação, me/senha
    produtos.js      produtos/estoque/inventário
    comandas.js      abrir, lançar, cancelar, transferir, juntar
    garcom.js        atalhos, rodada, desfazer, minhas vendas
    fechamento.js    divisão, pagamento parcial, fechar
    clientes.js      clientes, fiado, baixas
    gestao.js        usuários, config, dashboard, relatórios, CSV, auditoria
    publico.js       cardápio público, demo, ajuda, conheca
    admin-sistema.js super-admin, estabelecimento/exportação, backup/restore
```

Passos, do menor risco para o maior:

| # | Extrair | Por quê nesta ordem | Risco |
|---|---|---|---|
| 0 | `test:all` (se faltar) + baseline verde | Sem baseline, nenhum passo é verificável | Nulo |
| 1 | `src/config.js` (constantes/env) e `src/tempo.js` | Folhas puras, sem dependência do banco; todo o resto passa a importar | Baixo |
| 2 | `src/dinheiro.js` e validações puras | Funções puras já bem delimitadas; dinheiro é o coração — mover sem tocar na lógica e deixar a suíte provar | Baixo |
| 3 | `src/contexto.js` (AsyncLocalStorage) | Pequeno, mas tudo depende dele: isolar cedo evita import circular depois | Baixo/médio |
| 4 | `src/banco.js` + `src/schema.js` (schema e migrações) | Migrações precisam rodar na mesma ordem e uma única vez na subida; manter a sequência exata dentro de uma função `inicializarBanco(db)` chamada pelo `server.js` | Médio — testar subida em banco novo, banco antigo sintético e cópia do banco real (as suítes já cobrem) |
| 5 | `src/config-casa.js` (`getConfig`/`setConfig`/`registrar`/defaults) | Helpers usados por quase todas as rotas; dependem de `db` + contexto, já extraídos | Médio |
| 6 | `src/seguranca.js` + `src/auth.js` | PBKDF2/sessões/throttle e middlewares `auth`/`exigir`/`superAuth`; fronteira de segurança merece commit próprio e leitura completa do diff | Médio |
| 7 | `src/catalogo.js`, `src/backup.js`, `src/nfce.js` | Blocos coesos e com testes próprios (backup/restore v1–v3, NFC-e com provedor fake) | Médio |
| 8 | `src/paginas.js` (HTML embutido) | Muito volume, pouca lógica; encolhe o monolito sem tocar em regra de negócio. Cuidado: não alterar texto/escape das páginas | Baixo |
| 9 | Rotas por domínio, uma por commit, nesta ordem: `publico` → `auth-rotas` → `produtos` → `clientes` → `gestao` → `garcom` → `fechamento` → `comandas` → `admin-sistema` | Começar pelas rotas menos acopladas e deixar comandas/fechamento (transações, estoque, comissão, idempotência) por último, quando a fundação já estiver provada | Médio/alto nos últimos |
| 10 | `server.js` final só com montagem | Middlewares globais, registro das rotas **na mesma ordem atual** (ordem de rota importa no Express: ex. `/api/comandas/:numero` × rotas específicas, fallback SPA por último) e `listen` | Médio |

Dependências entre módulos: passar `db` explicitamente (parâmetro ou
módulo `banco.js` que exporta a instância única) em vez de cada módulo
abrir a própria conexão — better-sqlite3 é síncrono e o app inteiro
pressupõe **uma** conexão e transações nela. Evitar import circular:
rotas importam fundação; fundação nunca importa rotas.

## 4. Como manter os testes verdes a cada passo

- Antes do passo: `npm run test:all` verde e árvore limpa (`git status`).
- Mover o bloco, ajustar só `require`/`module.exports` e referências.
  Diff ideal do commit: linhas saem de um arquivo e entram iguais no
  outro.
- Depois do passo: `npm run test:all` de novo, completo (460 checks),
  não só a suíte do domínio mexido — isolamento multi-bar, offline,
  backup e layout quebram longe de onde se mexeu.
- Subida manual rápida (`DB_PATH=/tmp/... npm start` + `/api/health`)
  quando o passo tocar banco/schema/auth.
- Commit por módulo com mensagem do tipo
  `refactor: extrai src/dinheiro.js (sem mudança de comportamento)`.
- Se um passo exigir mudar comportamento para "caber" no módulo, parar:
  ou o corte está errado, ou é mudança de comportamento disfarçada —
  nesse caso, separar em commit próprio, com teste novo, fora da
  modularização.

## 5. Riscos conhecidos

- **Ordem de inicialização:** migrações e semeadura de catálogo rodam na
  subida, em sequência e de forma idempotente. Extrair fora de ordem (ou
  rodar duas vezes) pode quebrar banco antigo — as suítes de migração
  são a rede de proteção; não removê-las.
- **Contexto do estabelecimento:** helpers leem `estabAtual()` via
  AsyncLocalStorage; se algum caminho perder o contexto na extração,
  config/histórico vazam entre bares. Testes de isolamento A/B
  (`test-fase4.js`) precisam estar verdes em todo passo a partir do 3.
- **Transações:** lançar/cancelar/transferir/juntar/fechar e restore
  usam transação na conexão única. Módulo que abra outra conexão ou
  quebre a transação em duas chamadas destrói a atomicidade sem o teste
  necessariamente perceber de primeira.
- **Ordem das rotas no Express:** registrar rota genérica antes da
  específica muda o roteamento silenciosamente. Manter a ordem atual ao
  montar os roteadores.
- **Páginas HTML em template literal:** mover sem cuidado pode alterar
  escape/interpolação (risco de XSS já corrigido na v3.1.0) — diff deve
  ser só de localização.
- **Segredos:** `SUPER_ADMIN_TOKEN` e tokens de NFC-e nunca podem ir
  para log/resposta; ao extrair `config.js`/`auth.js`, não adicionar
  log de configuração "para depurar".

## 6. O que NÃO modularizar agora

- **Frontend** (`public/index.html`, ~224 KB): é outro monolito, com
  outro risco (layout no celular, fila offline). Modularizar o backend
  primeiro; frontend só com plano e verificação visual próprios.
- **Trocar de banco/ORM** (Postgres, Prisma etc.), **ESM/TypeScript** ou
  **framework novo**: nada disso é modularização, é reescrita.
- **"Melhorar" regras junto:** comissão, fiado, idempotência offline,
  isolamento e dinheiro em centavos funcionam e têm regressão; não
  aproveitar a extração para ajustar regra.
- **Criar camada de serviços/repositórios genérica** antes de as rotas
  estarem separadas: primeiro separar por domínio como o código já é;
  abstração nova só se um domínio concreto pedir, depois.
- **Mover testes** de lugar ou reescrevê-los durante a modularização:
  eles são a régua; régua não se mexe no meio da medição.

## 7. Critério de pronto

Modularização considerada concluída quando: `server.js` for só montagem
e subida (ordem de grandeza: dezenas/centenas de linhas, não milhares),
cada domínio tiver seu módulo, `npm run test:all` seguir com os mesmos
460+ checks verdes, banco e API sem mudança de comportamento, e um
leitor novo conseguir achar "onde fecha a comanda" pelo nome do arquivo.
