# NOX AUREA standalone — sistema de comandas multi-bar (v3.3.0)

Sistema de comandas para bar / casa noturna, fora do Muse: Node 24 +
Express + SQLite, frontend mobile-first/PWA sem CDN. Desde a FASE 4
(v2.0.0) é **multi-estabelecimento**: um servidor atende vários bares
com isolamento total de dados, trial/bloqueio, onboarding, LGPD e
estrutura de NFC-e. A **v3.0.0** foi a versão final de mercado: design
de casa noturna, lançador do garçom ultra-rápido, página de vendas
`/conheca`, demonstração um-clique isolada e ajuda/tour no app. A
**v3.0.1** corrige o layout no celular após teste real do dono: painel
de confirmação inteiro na tela, sem overflow horizontal, nomes de
pessoas no lugar de logins longos e valores monetários sem quebra. A
**v3.1.0** é o refinamento "noite dourada": identidade tinta/dourado/
serifa no app, páginas públicas e PWA (ícones PNG p/ iOS), tema claro
quente, e auditoria completa de bugs (frontend + backend) com
correções e regressões — ver seção própria abaixo. A **v3.1.1** foi a
rodada de confiabilidade (RC1). A **v3.2.0** é a elevação sênior de
engenharia, sem mudar comportamento nem regras: backend modularizado
(`server.js` só compõe; fundação em `src/`, rotas em `src/rotas/`),
frontend sem código inline com CSP fechada (sem `'unsafe-inline'`),
migrações de schema versionadas, observabilidade (log JSON +
request-id + health/readiness), ESLint/Prettier seletivo/tipos via
JSDoc no CI e documentação de arquitetura. Ver
`docs/ARQUITETURA.md` e os ADRs em `docs/adr/`.
Manual da equipe: `MANUAL.md`. Como vender e implantar num bar novo:
`VENDA.md`.

## O que tem (mesmas regras do Java, Etapa 1 corrigida)

- Login com 4 perfis: GARCOM, CAIXA, ADMINISTRADOR, PORTARIA. Senha com hash
  PBKDF2 (120.000 iterações, salt 16 bytes) — nada em texto puro.
- **Portaria e caixa abrem comandas** (regra de 07/12/2026; admin mantém em emergência).
  Garçom não abre mais: lança, consulta e vê as próprias Minhas Vendas.
- Permissão verificada **no servidor** em cada endpoint: garçom não abre,
  não cancela, não fecha, não vê relatórios nem produtos; caixa abre,
  fecha, cancela e transfere, mas não lança, não vê produtos nem usuários;
  portaria só abre e consulta comandas; admin vê tudo.
- Comandas (Mesa/Quarto/Balcão/Cliente), lançar com baixa de estoque,
  cancelar com motivo obrigatório (devolve estoque), transferir total
  ou parcial **preservando o preço original**, juntar comandas, fechar
  com taxa 10%, desconto, divisão e Pix/Dinheiro/Débito/Crédito/Fiado.
- MINHAS VENDAS: só as vendas do garçom logado no mês atual, com
  comissão de 6% — base mostrada na tela: soma dos **subtotais dos itens
  ATIVOS lançados pelo garçom** nas comandas fechadas no mês, sem juntadas
  e sem fiado, sem taxa de serviço e sem desconto (sem rateio do
  `totalFinal`). **Mudou em 07/12/2026 com a regra da portaria:** antes a
  base era o `totalFinal` das comandas cujo responsável era o garçom;
  como agora quem abre é a portaria, a base passou a ser por item lançado.
  Item transferido sai da base do garçom (fica com `lancadoPor` de quem
  transferiu); na junção o autor original é preservado.
- Relatórios separados em abertas / fechadas / canceladas, com filtro
  por período e por funcionário.
- Operações críticas (lançar, cancelar, transferir, juntar, fechar)
  dentro de transação no SQLite: ou tudo é salvo, ou nada é.
- Frontend mobile-first, botões grandes para uso no bar, PWA com
  manifest (dá para instalar na tela inicial do Android quando
  estiver publicado em HTTPS).


## FASE 2 — operação de bar (v1.2.0, 11/12/2026)

- **Dinheiro em centavos inteiros ponta a ponta** (banco, API e tela):
  campos com sufixo `Centavos` (`precoCentavos`, `subtotalCentavos`,
  `totalFinalCentavos`, `descontoCentavos`, `recebidoCentavos`,
  `trocoCentavos`...). Bancos antigos em reais migram sozinhos na
  subida (`ROUND(valor*100)`, totais preservados, colunas antigas
  removidas). A tela formata `R$` a partir dos centavos e envia
  centavos. O fechamento simples antigo (uma forma) continua
  funcionando, agora com `recebidoCentavos`.
- **Configurações da casa** (aba Config, só ADMIN lê/edita): nome do
  bar, taxa de serviço padrão % (default 10), comissão padrão %
  (default 6, usada ao criar usuário sem taxa), texto do recibo e
  "imprimir automaticamente ao fechar". Reflete no fechamento e na
  impressão/cardápio.
- **Fechamento profissional**: divisão igual por pessoa (resto em
  centavos exibido), divisão por itens marcados (cálculo **e**
  registro de pagamento parcial — os itens ficam marcados como pagos
  e o fechamento cobra só o restante; item pago não transfere, não
  junta e não cancela), pagamento misto em parcelas
  `[{forma, valorCentavos}]` com soma exata (dinheiro pode exceder
  para troco), cada parcela registrada na tabela `pagamentos`, e taxa
  de serviço ajustável no fechamento (% ou valor em centavos),
  registrada na comanda e no histórico.
- **Clientes e fiado** (ADMIN/CAIXA; garçom/portaria não acessam):
  cadastro com limite de fiado em centavos, fechamento com parcela
  FIADO exige cliente vinculado e respeita o limite (em aberto + novo
  ≤ limite), extrato (débitos e baixas), baixa parcial/total com
  forma e quem registrou (entra no caixa), relatório de fiado em
  aberto. **Comissão**: comanda com qualquer parcela FIADO — mesmo
  mista — sai inteira da base do garçom.
- **Estoque profissional**: `precoCustoCentavos` opcional por produto
  (só ADMIN vê custo/margem), margem R$ e % na tela de produtos,
  relatório de margem dos vendidos no período (receita, custo
  estimado pelo custo atual, margem), destaque de estoque mínimo
  (tela + contador no dashboard) e inventário rápido em lote
  (contagem de tudo de uma vez, transação, diferenças no histórico).
- **Dashboard** (ADMIN/CAIXA): vendas hoje/semana/mês, ticket médio,
  comandas abertas + valor parcial, top 5 produtos do mês, vendas por
  forma (das parcelas) e vendas/comissão por garçom no mês, com
  gráficos de barras CSS. **Fiado conta como venda** pelo total
  fechado e é mostrado separado (vendido no mês e em aberto).
  **Exportação CSV** (separador `;`, BOM p/ Excel pt-BR): comandas
  fechadas por período, por funcionário (mesma base da comissão),
  produtos vendidos e fiado em aberto.
- **Mapa de comandas**: grade de comandas abertas com cor por tempo
  (verde <1h, amarelo 1–3h, vermelho >3h), tempo aberta e valor
  parcial; toque abre o detalhe.
- **Impressão térmica 80mm pelo navegador** (`@media print`, fonte
  mono): recibo da comanda (nome do bar, itens com mistura, subtotal,
  taxa, desconto, total, parcelas, texto do recibo, data/hora,
  atendente) e ticket de pedido p/ cozinha/bar (sem preços). Botões
  no detalhe e após fechar; opção de imprimir automaticamente nas
  configurações. **Impressora de rede/USB direta** (ESC/POS sem passar
  pelo navegador) fica para a implantação com o hardware na mão.
- **Backup profissional**: cada backup gerado fica registrado (data,
  quem, tamanho), banner para o ADMIN se o último tiver mais de 7
  dias ou nunca houve, download em um clique e restauração mantida.
  Formato novo v2 (centavos); **backup antigo v1 (reais) também
  restaura**, convertendo os valores para centavos.
- **Auditoria** (só ADMIN): histórico com filtros por período,
  usuário e texto do evento, com paginação.
- **Cardápio público** sem login: `GET /cardapio` (HTML) e
  `GET /api/cardapio` (JSON) só com produtos ativos
  (nome/categoria/preço), agrupado pelas abas do lançador, com o nome
  do bar das configurações — sem estoque, sem custo, sem dado interno.
- Testes: `node test-fase2.js` (82 checks: migração em cópia do banco
  real e em banco antigo sintético, totais/comissão em centavos,
  config, misto, divisões, fiado, margem, inventário, dashboard, CSV,
  cardápio, auditoria, backup/restore v1 e v2, impressão via HTTP),
  além de `test-api.js` (55) e `test-profissional.js` (40).

## FASE 3 — resiliência/offline (v1.3.0, 11/12/2026)

- **Lançar item sem rede não perde a venda.** Todo lançamento nasce com
  uma **chave de idempotência** (UUID gerado no aparelho) — online ou
  offline é o mesmo caminho. Sem rede (ou se a rede cair no meio do
  envio), o lançamento entra numa **fila persistente no aparelho**
  (IndexedDB; localStorage só se o navegador não tiver IndexedDB) com
  comanda, produto, quantidade, mistura/observação, horário e o login
  de quem lançou. A tela mostra o contador e a lista de pendências.
- **Sincronização automática**: ao voltar a rede (evento `online`), ao
  abrir o app/entrar e no botão "Tentar enviar agora", a fila é
  enviada **em ordem, um a um**. Sucesso remove da fila. O servidor
  registra cada chave por usuário na mesma transação do item+estoque
  (tabela `lancamentos_idempotentes`): reenvio da mesma chave devolve
  o resultado original **sem duplicar item nem baixar estoque de
  novo** — mesmo se a comanda já fechou depois ou se houve
  backup/restauração no meio (as chaves vão no backup; backup antigo
  sem elas restaura limpando a tabela).
- **Falha de negócio nunca some em silêncio**: comanda
  fechada/juntada/cancelada (409 com o status), produto inativo, sem
  estoque ou sem permissão marcam o lançamento como **FALHA visível**
  na lista, com o motivo do servidor. O usuário pode "Tentar de novo"
  ou "Descartar" (com confirmação). Erro de negócio **não grava a
  chave**: corrigida a causa (estoque reposto, produto reativado), a
  mesma chave entra. Falha de rede/sessão expirada/erro do servidor
  mantém o item aguardando.
- **Abrir o app offline**: o service worker (`nox-aurea-v5`) guarda a
  casca (`/`, `/fila-offline.js`, manifest, ícone) com **rede
  primeiro** — online sempre vem a versão nova; offline abre a última
  cópia. API nunca vai para o cache do SW. Com sessão já feita neste
  aparelho, o app abre no **último estado conhecido** (produtos e
  comandas abertas guardados localmente, sem custo/margem) com banner
  "Sem conexão — lançamentos serão enviados ao reconectar"; dá para
  lançar nas comandas já conhecidas. Estoque exibido offline é o
  último conhecido — a conferência final é do servidor na
  sincronização.
- **Segurança da fila**: cada lançamento guarda o login de quem
  lançou e **só sincroniza com esse mesmo login** logado. Outro
  usuário no mesmo aparelho vê apenas que há pendências de outra
  pessoa (sem detalhes) e nunca as envia como se fossem dele. Sair da
  conta **não apaga** a fila. A lógica pura da fila (ordem, dedupe
  local, classificação de erro) vive em `public/fila-offline.js` e é
  testada em Node; IndexedDB/SW em si só rodam no navegador.
- **O que NÃO funciona offline** (precisa de rede, como antes): login
  novo, abrir/fechar/juntar/transferir/cancelar comanda, pagamentos,
  relatórios e qualquer tela que não seja o último estado conhecido.
  Offline é para **lançar item em comanda já conhecida** e não perder
  a venda quando a internet do bar cai no meio do turno.
- **Novo código de recuperação pelo admin logado** (aba Config,
  botão "Gerar novo código de recuperação", `POST
  /api/me/codigo-recuperacao`): exige a senha atual, invalida o código
  anterior na hora e mostra o novo uma única vez. Fecha a lacuna de
  quem perdeu o papel — e de admin criado antes da Fase 1, que nunca
  teve código. Garçom/caixa recebem 403.
- Testes: `node test-fase3.js` (40 checks: lógica da fila em Node,
  idempotência de ponta a ponta, backup/restauração com chaves, novo
  código de recuperação incluindo admin pré-Fase 1, peças do offline
  via HTTP, banco real intocado), além de `test-fase2.js` (82),
  `test-api.js` (55) e `test-profissional.js` (40).

## FASE 4 — vendável / multi-estabelecimento (v2.0.0, 11/12/2026)

- **Isolamento total:** tabela `estabelecimentos` e coluna
  `estabelecimento_id` em TODAS as tabelas de dados (usuários, produtos,
  comandas, itens, histórico, config com chave composta, clientes,
  pagamentos, baixas de fiado, backups, chaves de idempotência, sessões).
  Toda consulta filtra pelo estabelecimento do usuário autenticado; ID de
  outro bar responde **404** (não vaza existência). IDs são únicos
  globais — a numeração de comanda não reinicia por bar.
- **Login único global:** o login resolve o estabelecimento. Código de
  recuperação é por bar (a recuperação pede o login do admin; código de
  um bar nunca redefine o admin de outro).
- **Migração:** banco pré-multi vira o estabelecimento 1 (nome do
  `nomeBar` configurado, **sem trial** — o dono atual nunca é trancado)
  com todos os dados atribuídos, sem perder nada. Banco novo e vazio só
  ganha estabelecimento no setup ou pelo super-admin.
- **Super-admin** por `SUPER_ADMIN_TOKEN` (segredo longo; sem a variável
  as rotas `/api/super/*` respondem 404): provisionar bar com trial,
  listar com contagens, ativar/desativar, estender trial, excluir com
  confirmação explícita. Header `x-super-admin-token`, comparação em
  tempo constante, token nunca em log/resposta. Comandos no `VENDA.md`.
- **Trial/expiração:** bar vencido ou desativado bloqueia o login (e
  sessões abertas) com "Período de teste encerrado — fale com o suporte",
  sem apagar dados; o cardápio público dele sai do ar (404). Reativar
  pelo super-admin devolve tudo.
- **Cardápio público por bar:** `/cardapio/<slug>` (e `/api/cardapio/<slug>`);
  a rota antiga `/cardapio` aponta para o estabelecimento 1. Link + QR
  (gerado no servidor, lib `qrcode`, sem CDN) na tela de Configurações.
- **Backup/restore por bar** (formato v3): exporta só o próprio bar;
  restaurar sobrescreve só o próprio bar (IDs preservados quando livres,
  remapeados quando pertencem a outro bar; usuário cujo login já existe
  em outro bar é ignorado e listado). Backup v1/v2 antigo restaura
  dentro do estabelecimento atual.
- **Onboarding** na primeira abertura: nome do bar → admin (mostra o
  código de recuperação) → usuários padrão opcionais (troca de senha no
  1º acesso) → cardápio padrão ou vazio → dados de demonstração
  opcionais, marcados `[DEMONSTRAÇÃO]` e apagáveis em Config.
- **LGPD:** páginas `/termos` e `/privacidade` (campos do operador
  marcados `[PREENCHER: ...]`), aceite obrigatório registrado com
  data/versão, exportação completa dos dados do bar (só admin) e
  exclusão do estabelecimento pelo super-admin.
- **NFC-e estruturada e desativada sem credenciais:** config por bar
  (provedor, URL base, token/CSC mascarados na leitura, série, ambiente,
  emissão automática). Ao fechar, tenta emitir via provedor
  (`POST {urlBase}/nfce`, Bearer); sucesso grava chave/protocolo/URL,
  falha marca `nfce_status='erro'` com motivo e **nunca impede o
  fechamento** (botão de tentar de novo p/ caixa/admin). O que o bar
  precisa para emitir de verdade está no `VENDA.md`.
- Testes: `test-fase4.js` (50 checks — isolamento A/B, trial,
  super-admin, LGPD/exclusão, NFC-e com provedor fake local, migração
  sintética e cópia do banco real).

## VERSÃO FINAL — v3.0.0 (12/12/2026)

Design, velocidade de lançamento e funil de venda sobre a base
multi-estabelecimento da v2.0.0. Sem CDN nem assets externos.

### Interface / design system

- Tema **escuro de casa noturna** (identidade dourada) + **tema claro**
  persistido no aparelho; tamanho de fonte **A- / A / A+** persistido.
- Header com estado de **conexão e pendências** offline; skeletons de
  carregamento, toasts e modais próprios.
- PWA: manifest com ícones 192/512/maskable (SVG), prompt de
  instalação quando o navegador oferece, service worker
  `nox-aurea-v8` (rede primeiro; API fora do cache).

### Lançador do garçom (ultra-rápido)

- Abas exatas: **Coquetel Tropical / Coquetel Brasil / Coquetel Sunset /
  Cervejas / Doses / Não Alcoólico / Outros**; entra direto na
  categoria e volta às abas; barra fixa **item → mistura → Confirmar**
  (sem rolar até o fim no meio do atendimento).
- **Favoritos e recentes por garçom** (guardados no servidor, tabela
  `preferencias_produto` — seguem o garçom em qualquer aparelho) e
  **última mistura pré-selecionada** por produto.
- Presets de quantidade **1–4 + stepper**; **toque longo** soma
  quantidade; **repetir última rodada** com resumo antes de confirmar
  (idempotente: confirmar duas vezes não duplica); **desfazer em até
  30s**, só o autor e só online.
- Busca com debounce + **voz pt-BR** quando o navegador suporta; UI
  **otimista** (item aparece como enviando/pendente), vibração ao
  confirmar, toast com o total da comanda, **troca rápida de comanda**
  sem voltar à lista, aviso de estoque baixo/esgotado no produto.

### Portaria, caixa e admin

- **Abertura rápida:** grade de mesas/quartos 1–20 com os ocupados
  marcados, tipos grandes e último tipo lembrado.
- **Caixa guiado:** resumo da conta, **troco ao vivo** ao digitar o
  recebido, presets de valor, divisão, pagamento misto e imprimir.
- **Dashboard** com gráfico SVG das vendas dos **últimos 7 dias**
  (`vendasUltimos7Dias`); busca/ordenação em produtos, usuários e
  clientes.

### Mercado: /conheca, demo, ajuda e tour

- **`/conheca`** — página pública de vendas (mockup em CSS, sem assets
  externos): benefícios por perfil, recursos, preço piloto
  **R$ 79,90–99,90/mês**, FAQ e CTA para a demo.
- **Demo um-clique** (`POST /api/demo`, `POST /api/demo/entrar`): cria
  tenant isolado marcado como demo (`demo`, `demo_expira_em`), com os
  4 perfis e dados de exemplo; **expira em 2h e é apagada**; rate
  limit/teto por IP e de demos ativas; banner permite trocar de perfil.
- **Ajuda no app** por perfil + página `/ajuda` + `GET /api/ajuda`;
  **tour do garçom** na primeira entrada (pulável).

### Backend v3

- Tabela `preferencias_produto` (favorito, última opção/mistura, uso);
  `itens.rodada_id` agrupa a rodada de cada confirmação.
- Endpoints novos: `GET /api/garcom/atalhos`,
  `POST /api/garcom/favoritos/:produtoId`,
  `GET /api/comandas/:numero/ultima-rodada`,
  `POST /api/comandas/:numero/repetir-rodada` (idempotente),
  `POST /api/itens/:id/desfazer` (janela de 30s, só o autor),
  `POST /api/demo`, `POST /api/demo/entrar`, `GET /api/ajuda`,
  `GET /ajuda`, `GET /conheca`. Dashboard ganha `vendasUltimos7Dias`;
  `/api/health` respondeu versão `3.0.0` nessa entrega.
- Backup inclui `preferenciasGarcom`; backup antigo (sem o campo)
  continua restaurando (compatível).
- Testes: `test-final.js` (80 checks) fecha a suíte em **347 checks**
  no total (55 + 40 + 82 + 40 + 50 + 80).

## Correção de layout — v3.0.1 (12/12/2026)

Correção a partir de print real do dono no celular (modo demonstração,
garçom lançando): o painel de confirmação ficava cortado à direita.
Causa-raiz: a animação de entrada com preenchimento final apagava a
centralização horizontal da barra fixa. A barra agora é contida por
`left:0/right:0` com margem automática e animação só no eixo Y.

- Auditoria anti-overflow em telas, modais, toast, tour, dashboard,
  cardápio público, `/conheca`, `/ajuda`, termos e privacidade:
  grids `minmax(0,1fr)`, `min-width:0`, quebra de nomes longos,
  safe-area, altura dinâmica da barra fixa e conteúdo sem ficar atrás
  da navegação inferior.
- Cabeçalhos mostram **nome da pessoa**, não login longo; recibo,
  ticket e extrato de fiado também recebem nomes de exibição.
- Dinheiro usa espaço inquebrável e separador de milhar
  (`R$ 12.345,67`), sem separar `R$` do valor.
- Limites generosos para textos que viram tela (cliente/produto/
  usuário até 80 caracteres, observação/motivo até 200, categoria até
  40, opção de mistura até 60), mantendo defesa visual para dados
  legados maiores.
- Nova suíte `test-layout.js` com 40 checks: auditoria estática,
  modelo aritmético de 320/360/390/430px e API/páginas em servidor
  temporário. Total da suíte: **387 checks**.

## Refinamento "noite dourada" — v3.1.0 (12/12/2026)

Identidade: fundo tinta profundo com brilhos radiais dourado/azul,
dourado como ação/destaque, títulos em serifa, assinatura "— noite
dourada —", tema claro quente (marfim + dourado), `/conheca`, cardápio,
ajuda e termos/privacidade na mesma paleta, ícones PWA em PNG
(192/512/maskable) e cache do service worker `nox-aurea-v9`.

Auditoria de bugs com reprodução (29 no frontend, 24 no backend) —
correções principais, sem mudar regra de negócio:

- **Dinheiro/comissão:** cancelar item de comanda já fechada bloqueado
  (quebrava caixa/comissão/estoque/fiado); comissão casa só pelo login
  (nome igual ao login de outro não credita); `taxaComissao` validada
  0–100 (0% agora vale); quantidade inteira 1–1000; relatórios,
  dashboard e comissão no **fuso do bar** (`NOX_FUSO_HORAS`, padrão -3)
  — venda das 21h–23h59 não cai mais no dia/mês seguinte; relatório
  por período conta fechada só pelo fechamento e cancelado pela data
  do cancelamento; CSV neutraliza fórmula (`=`, `+`, `-`, `@`).
- **Segurança:** `trust proxy` só com `NOX_TRUST_PROXY=1` (Render e
  Oracle/Caddy já configurados) — X-Forwarded-For forjado não fura
  mais throttle/limite da demo; admin da demonstração não cria
  usuários (não reserva login global nem trava o setup) nem configura
  NFC-e; NFC-e só aceita URL https pública (anti-SSRF; exceção local
  só com `NOX_NFCE_URL_LOCAL=1` p/ testes) e tem trava anti dupla
  emissão; redefinir/trocar senha encerra as outras sessões; login com
  mensagem genérica; throttle por IP na recuperação e no super-admin;
  portaria não vê valores de comandas fechadas.
- **Operação:** opção da mistura preservada em transferência/junção
  (repetir rodada volta a funcionar); estoque devolvido pela flag do
  item (trocar categoria não cria/some estoque); idempotência confere
  comanda/produto e item desfeito (reuso = 409, não "sucesso" vazio);
  comanda vazia/zero fecha como `SEM_PAGAMENTO`; tetos de parcelas
  (20), textos e valores; tipos errados viram 400 (não 500); PUT de
  produto aceita `opcoes`; restore malformado = 400.
- **Frontend:** corrida ao trocar de comanda, estado offline chaveado
  por login (não vaza entre usuários/bares), guard anti duplo-toque,
  `parseReais` brasileiro (`2.000` = R$ 2.000,00), fila offline com
  retry automático/backoff e merge entre abas, toast acima do modal
  sem apagar o Desfazer, modal obrigatório não fecha tocando fora,
  XSS por nome de mistura fechado, busca sem acento, quantidade
  limitada ao estoque, Confirmar fixo dentro da barra, rótulos
  associados e alvos de toque ≥44px.
- Nova suíte `test-refino.js` (73 checks). Total: **460 checks**.

## Catálogo v2 (07/12/2026) — preços novos do dono, 52 produtos

- **COQUETEL** = preço que o cliente paga para as garotas beberem.
  Preços de cliente são os de CERVEJA, DOSE e SEM ALCOOL.
- COQUETEL BRASIL: Heinikita 50,00; Heiniken 0 50,00.
- COQUETEL TROPICAL: Gin 80,00 (opções: Energético melancia, Energético
  tropical, Energético, Tônica, Água de côco); Aperol 80,00; Whisky 80,00
  (opções: Energético, Água de côco, Tônica, Coca, Suco); Vodka 80,00
  (mesmas opções do Whisky); Lagoa azul 80,00; Sex on the bitch 80,00;
  Cabaré 80,00; Dama da noite 80,00; Coquetel 60,00; Tequila 60,00;
  Caipira 60,00 (opções: Morango, Vodka); Campari 60,00.
- COQUETEL SUNSET (sem álcool): Energético 80,00; Coca 80,00; Água de
  côco 80,00; Suco 80,00; Tônica 80,00.
- CERVEJA (cliente): Heiniken 23,50; Budweiser 22,00; Corona 23,50;
  Stella 23,00; Stella gold 23,00.
- DOSE (cliente): Jack Daniels 42,00; Old par 42,00; Red label 37,00;
  Black label 42,00; Chivas 42,00; Buchanas 42,00; Smirnoff 32,00;
  Absolut 42,00; Belvedere 42,00; 43 42,00; Jagamaster 42,00;
  Gin tropical 55,00; Gin tônica 55,00; Negroni 55,00.
- SEM ALCOOL (cliente): Coca 10,00; Citrus 10,00; Tônica 15,00;
  Água de côco 15,00; Suco - pêssego/uva 15,00.
- Mantidos do catálogo antigo (mesmos preços): Quarto - 1 hora 80,00;
  Quarto - Pernoite 200,00; Servico - 30 min 150,00; Servico - 1 hora
  250,00; Porção Batata Frita 28,00; Porção Frango a Passarinho 35,00;
  Porção Calabresa 32,00; Cigarro - Maço 15,00; Couvert Artistico 15,00.
- **PENDENTE (sem preço, NÃO criado):** Coquetel Crystal — champanhe e
  vinho periquita 375ml. O dono precisa informar os preços.
- **Nomes repetidos em duas categorias:** Coca, Tônica e Água de côco
  existem como COQUETEL SUNSET (R$ 80,00) e como SEM ALCOOL (R$ 10,00 /
  R$ 15,00). Na tela eles aparecem com categoria e preço, e o lançamento
  usa o ID do produto — mas o garçom precisa prestar atenção na hora de
  escolher. Se o dono quiser, dá para renomear (ex.: "Coca coquetel").
- **Estoque inicial dos itens novos NÃO foi informado pelo dono:**
  50 (mín. 10) para drinks/doses/coquetéis, 96 (mín. 24) para cervejas,
  80 (mín. 20) para não alcoólicos. É só um ponto de partida — o admin
  deve conferir e ajustar pela contagem do bar (aba Produtos).
- **Opções ao lançar:** Gin, Whisky, Vodka e Caipira abrem a escolha de
  opção antes de lançar (botões/select na tela). Sem opção, não lança.
  A opção fica no obs do item ("Opção: ...") e aparece na comanda, no
  fechamento e no histórico; item transferido mantém preço original E a
  opção. Opções ficam na coluna `produtos.opcoes` (JSON).
- **Migração (idempotente, `config.catalogoVersao`=2):** banco vazio
  semeia o catálogo v2; banco antigo SEM NENHUMA comanda tem o catálogo
  substituído automaticamente; banco COM comandas NÃO é tocado — o admin
  migra manualmente.

## Como rodar localmente

```bash
cd ~/workspace/nox-aurea-web
npm install
npm start
```

Abra http://localhost:3000 (ou a porta da variável `PORT`).
O banco é criado em `data/nox-aurea.db`; banco novo e vazio abre no
onboarding (nome do bar, admin, equipe, cardápio padrão de 52 produtos
ou vazio). Para usar outro banco: `DB_PATH=/tmp/teste.db npm start`.

### Variáveis de ambiente

| Variável | Para quê |
|---|---|
| `PORT` | Porta HTTP (padrão 3000; o Render define a dele). |
| `DB_PATH` | Caminho do SQLite (padrão `data/nox-aurea.db`; no Render pago, o disco em `/var/data/...`). |
| `SUPER_ADMIN_TOKEN` | Segredo longo (mín. 16 caracteres) que ativa as rotas `/api/super/*`. Sem ela, super-admin desativado (404). Gerar: `openssl rand -hex 32`. Nunca commitar nem mandar em mensagem/URL. |
| `NOX_DEMO_MAX_ATIVAS` | (opcional, v3) Teto de demonstrações ativas ao mesmo tempo. Padrão 30. |
| `NOX_DEMO_MAX_POR_IP` | (opcional, v3) Teto de demos criadas por IP. Padrão 5. |
| `NOX_DEMO_ENTRAR_MAX_POR_IP` | (opcional, v3) Teto de entradas na demo por IP. Padrão 30. |
| `NOX_FUSO_HORAS` | (opcional) Fuso do relógio do bar p/ dia/mês de relatório e comissão. Padrão −3. |
| `NOX_TRUST_PROXY` | `1` só atrás de UM proxy conhecido (Render/Caddy): IP real p/ throttles. Sem isso, X-Forwarded-For é ignorado. |
| `NOX_BACKUP_DIR` | (opcional) Liga o backup automático do banco nessa pasta (rotação `NOX_BACKUP_MANTER`=14, intervalo `NOX_BACKUP_INTERVALO_HORAS`=24, cópia externa `NOX_BACKUP_COPIA_DIR`). |

## Primeiro acesso — criar o admin (sem senha padrão)

Na primeira abertura não há nenhum usuário. O onboarding pede o nome
do bar, cria o administrador **com a sua própria senha** (não existe
senha padrão), mostra o código de recuperação uma única vez e oferece
criar portaria/caixa/garçom, escolher o cardápio inicial e dados de
demonstração — com aceite dos Termos/Privacidade. Usuário criado pelo
admin troca a senha no primeiro acesso (tela própria, forçada).

3 senhas erradas bloqueiam a conta por 15 minutos (desbloqueia sozinha;
o admin também desbloqueia em Usuários). Usuário inativo não entra.
Bar com trial vencido/desativado bloqueia o login sem apagar dados.

## Confiabilidade — v3.1.1 RC1 (12/12/2026)

Rodada de confiabilidade a partir de revisão externa, sem mudar
visual nem regras comerciais:

- **Comando único + CI**: `npm run test:all` e GitHub Actions em
  push/PR na `main` (na v3.3.0: 584 checks, 13 suítes, com lint,
  formatação e tipos antes dos testes — ver "Testar" abaixo).
- **Concorrência provada** (`test-concorrencia.js`): lançamentos e
  fechamentos simultâneos, mesma chave de idempotência em paralelo,
  estoque escasso sem ficar negativo, transferência/junção
  concorrentes, cancelamento repetido devolvendo estoque uma vez.
- **Pagamento idempotente**: fechar e pagamento parcial aceitam
  `chaveIdempotencia` (o app gera por confirmação). Internet caiu
  depois de confirmar? Repetir devolve o resultado original com
  `duplicado: true`, sem cobrar de novo; o estado final é sempre
  consultável na comanda.
- **Restauração definida**: transação atômica que substitui os
  dados do bar; quem estava operando recebe erro claro (sessões
  derrubadas, exceto a do admin que restaurou), nunca escrita
  parcial. Com backup automático ligado, um snapshot pré-restore é
  gravado antes.
- **Segurança**: CSP em todas as páginas/API (tudo `'self'`; na
  v3.2.0 o `'unsafe-inline'` de script/estilo foi removido — ver
  `docs/FRONTEND.md`), senha mínima de **8** para todos
  os perfis (senhas antigas continuam valendo), throttle de login
  por IP **persistido no banco** (restart não zera), isolamento
  multiempresa com sondas ampliadas (IDs, listas, CSV, backup,
  exportação, demo).
- **Backup automático no app**: `NOX_BACKUP_DIR` liga (diário,
  `integrity_check`, rotação `NOX_BACKUP_MANTER`=14);
  `NOX_BACKUP_COPIA_DIR` copia p/ fora da máquina (pasta montada do
  Object Storage/rclone). Sem as variáveis, desligado.
- **Persistência observável**: log de subida com o `DB_PATH`
  efetivo e `GET /api/admin/persistencia` (só admin) com caminho,
  pasta gravável, journal WAL, status do backup e avisos — ex.:
  Render sem disco em `/var/data` avisa que os dados somem em
  restart/redeploy. Render free continua sendo só p/ teste/demo;
  produção é Oracle Always Free (pendente do CNPJ do MEI) ou Render
  pago com disco.
- **Documentos comerciais** em `docs/` (rascunhos p/ revisão
  jurídica) e plano de modularização gradual do `server.js`.

## Testar (sempre banco temporário, nunca o banco entregue)

```bash
npm run test:all          # TUDO de uma vez (584 checks, 13 suítes) — mesmo comando do CI
npm run lint              # ESLint: server.js, src/**, public/*.js, testes
npm run format:check      # Prettier no escopo seletivo (módulos puros; ver docs/ARQUITETURA.md)
npm run typecheck         # tsc --checkJs strict nos módulos puros com JSDoc
npm run test:coverage     # test:all sob c8 (cobertura de server.js + src/**)
npm run test:observabilidade # log JSON, request-id, health/ready, shutdown (16 checks)
npm run test:migracoes    # migrações versionadas com banco antigo (14 checks)
npm run test:seguranca    # segurança/confiabilidade (33 checks: CSP sem inline, abuso de login, isolamento, backup)
npm run test:concorrencia # concorrência (24 checks: simultâneos, idempotência, restore)
npm run test:refino       # refinamento noite dourada (73 checks: frontend + backend)
npm run test:layout       # layout celular (44 checks: CSS, larguras, nomes, frontend externo/delegação)
npm run test:final        # v3.0.0 final (80 checks: atalhos, rodada, desfazer, demo, ajuda, /conheca)
npm run test:fase4        # FASE 4 multi-estabelecimento (50 checks, servidores próprios)
npm run test:fase3        # FASE 3 offline (40 checks)
npm run test:fase2        # FASE 2 operação (82 checks)
npm run test:profissional # FASE 1 segurança (41 checks)
DB_PATH=/tmp/nox-test.db PORT=3001 npm start &
BASE=http://localhost:3001 npm test   # API base (55 checks)
```

Total: **584 checks** (55 + 41 + 82 + 40 + 50 + 80 + 44 + 73 + 24 + 33
+ 14 + 16 + 32), todos em bancos temporários — nunca no banco entregue/real.
`npm run test:all` sobe o servidor temporário, roda as 13 suítes,
encerra tudo e sai com erro se algo falhar. O GitHub Actions
(`.github/workflows/test.yml`, Node 24 + `npm ci`) roda, nesta ordem,
`lint` → `format:check` → `typecheck` → `test:all` em push/PR na
`main`.

O teste cria admin, garçom, caixa e portaria, verifica o catálogo v2
(52 produtos, todos os preços, opções e o Coquetel Crystal ausente),
abre/lança/transfere/cancela/fecha, verifica os 403 de garçom, caixa e
portaria, o preço original e a opção preservados na transferência, a
comissão de 6% em MINHAS VENDAS (nova base por item lançado), as
validações de desconto/dinheiro/estoque e o bloqueio por 3 tentativas.
Testes do catálogo v2 + caixa abrindo (07/12/2026): caixa abre comanda
(responsável = `caixa`); garçom abrir → 403; portaria abre; admin abre
→ 201; Gin sem opção → 400; Gin com opção "Energético melancia" lança e
baixa o estoque de 50 para 49; Caipira com "Morango" e Heiniken R$ 23,50
lançam; subtotal R$ 163,50; transferência mantém R$ 80,00 e a opção;
fechamento no Pix R$ 91,85; Minhas Vendas do garçom: base R$ 83,50,
1 comanda, comissão R$ 5,01; Whisky com opção "Coca", Gin tônica R$ 55,00
e Energético sunset R$ 80,00 lançam (subtotal R$ 215,00, total R$ 236,50,
troco R$ 63,50). Todos os testes passaram (banco de teste, não o entregue).

## Arquivos principais

Estrutura completa e responsabilidades em `docs/ARQUITETURA.md`;
decisões em `docs/adr/`; migrações em `docs/MIGRACOES.md`; frontend em
`docs/FRONTEND.md`.

- `server.js` — só composição (~260 linhas): monta `deps`, registra as
  rotas na ordem histórica, CSP/headers, fallback SPA, shutdown gracioso
- `src/*.js` — fundação: `config`, `contexto` (AsyncLocalStorage),
  `tempo`, `dinheiro` (centavos), `validacao`, `log`, `erros`, `banco`
  (conexão SQLite única), `schema` (migrações versionadas),
  `config-casa`, `estabelecimentos`, `catalogo`, `seguranca` (PBKDF2),
  `auth`, `backup`, `nfce`, `paginas` (HTML público)
- `src/rotas/*.js` — rotas por domínio: `auth-rotas`, `produtos`,
  `comandas`, `garcom`, `fechamento`, `clientes`, `gestao`, `publico`,
  `admin-sistema`
- `public/index.html` — casca do app (~10 KB, só referências externas);
  `public/app.js` + `public/app.css` — frontend "noite dourada"
  (delegação `data-acao`, sem inline); `public/tema.js` (tema/fonte sem
  flash), `public/fila-offline.js` (fila offline pura),
  `public/paginas.css`, `public/conheca.css`/`conheca.js`
- `public/manifest.json` + `public/sw.js` (cache `nox-aurea-v12`) — PWA
  com casca offline (rede primeiro com timeout, API fora do cache)
- `public/icon.svg`, `public/icon-192.svg`, `public/icon-512.svg` +
  `public/icon-192.png`, `public/icon-512.png`,
  `public/icon-maskable-512.png` — ícones do PWA (PNG p/ iOS)
- `test-*.js` — 13 suítes (584 checks); `test-all.js` é o comando único
  (`npm run test:all`)
- `eslint.config.js`, `.prettierrc.json`, `tsconfig.json` — qualidade:
  lint, formatação seletiva e tipos via JSDoc (ver `docs/ARQUITETURA.md`)
- `.github/workflows/test.yml` — CI: Node 24, `npm ci`, lint →
  format:check → typecheck → test:all
- `docs/` — arquitetura, ADRs, migrações, frontend + rascunhos
  comerciais (contrato SaaS, suporte, backup, LGPD, encerramento) p/
  revisão jurídica
- `deploy/oracle/` — implantação na Oracle Always Free (systemd, Caddy,
  backup diário, update com rollback); `render.yaml` — Blueprint Render
- `estudo/` — código comentado p/ estudo (`[ESTUDO]`), guia de leitura
  no `estudo/README.md`
- `MANUAL.md` — manual da equipe do bar (portaria/garçom/caixa/admin)
- `VENDA.md` — implantação em bar novo, super-admin, custos, preço,
  piloto, NFC-e e checklist do dono
- `data/nox-aurea.db` — banco entregue limpo: 52 produtos (catálogo v2), 0 comandas

## Publicar no Render (plano gratuito, para começar)

O projeto já está pronto para publicar: tem `render.yaml`
(Blueprint), `.node-version` (Node 24) e repositório git local
com o código. Não foi criado nada no Render nem no GitHub —
isso só o dono faz, nos passos abaixo. Nenhuma senha ou cartão
foi pedida aqui.

### Passo a passo

1. **Criar a conta no Render.** Abrir
   https://render.com, clicar em "Get Started" e criar a conta
   (pode ser com o e-mail ou com a conta do GitHub). O plano
   gratuito não pede cartão.
2. **Criar o repositório no GitHub e subir o código.** No GitHub
   (https://github.com), criar um repositório novo chamado
   `nox-aurea-web` (pode ser privado). Depois, no computador onde
   está o código, rodar dentro da pasta do projeto:
   ```
   git remote add origin https://github.com/SEU-USUARIO/nox-aurea-web.git
   git push -u origin main
   ```
   Vai pedir o login do GitHub na hora. O banco de dados
   (`data/*.db`) e o `node_modules/` NÃO sobem — já estão no
   `.gitignore`.
3. **Criar o serviço no Render.** No painel do Render:
   Dashboard > New > Blueprint, escolher o repositório
   `nox-aurea-web` e confirmar. O arquivo `render.yaml` já diz
   ao Render: serviço Node, plano gratuito, `npm install` para
   montar e `npm start` para rodar. (Também dá para criar à mão:
   New > Web Service, ligar o repositório, Build Command
   `npm install`, Start Command `npm start`.)
4. **Confirmar as variáveis de ambiente.** Na página do serviço,
   em Environment, tem que ter: `NODE_ENV=production` e
   `DB_PATH=/var/data/nox-aurea.db`. A `PORT` o Render define
   sozinho, não precisa mexer. Aguardar o deploy terminar
   (o status fica "Live").
5. **Abrir a URL e testar.** O Render mostra uma URL do tipo
   `https://nox-aurea.onrender.com`. Abrir no celular, criar a
   conta de admin com a sua senha (não tem senha padrão), criar
   os usuários de teste (portaria, garçom e caixa) e fazer o
   teste de 5 minutos antes de usar no bar.

### Aviso honesto sobre o plano gratuito

- **O serviço dorme.** Depois de 15 minutos sem ninguém acessar,
  o Render desliga o serviço; no próximo acesso ele demora cerca
  de 1 minuto para acordar. No bar, isso significa: o primeiro
  acesso depois de um tempo parado vai demorar.
- **Os dados se perdem.** No plano gratuito NÃO há disco
  persistente (a documentação do Render só permite disco em
  instância paga). O banco SQLite fica num disco temporário: a
  cada novo deploy ou reinício do serviço, comandas, produtos
  alterados e usuários somem e o sistema volta limpo. **Não use
  o plano gratuito para operar o bar de verdade.**
- **Para manter os dados:** mudar o plano para Starter
  (US$ 7,00/mês, verificado em 07/12/2026 — confirmar o preço
  no site do Render) e ativar o disco persistente de 1 GB
  (US$ 0,25/mês), total cerca de US$ 7,25/mês. No `render.yaml`
  basta trocar `plan: free` por `plan: starter` e descomentar o
  bloco `disk:`. Outra opção no futuro é migrar o banco para
  Postgres (o gratuito do Render expira em 30 dias; o pago
  começa em US$ 6,00/mês).
- O Render dá o endereço HTTPS automaticamente — é ele que permite
  instalar o app na tela inicial do celular (PWA).

## Limites conhecidos / pendências

1. **Deploy pago:** bar de verdade precisa de Render Starter + disco
   persistente (~US$ 7,25/mês, confirmar preço atual — ver `VENDA.md`).
   No plano gratuito o banco se perde a cada restart/redeploy.
2. **Dados legais LGPD:** preencher razão social/CNPJ/e-mail do operador
   em `/termos` e `/privacidade` (marcados `[PREENCHER: ...]`).
3. **NFC-e de verdade:** exige contador, certificado A1, credenciamento
   SEFAZ, CSC e conta no provedor por bar; o adaptador genérico precisa
   de validação contra a API real do provedor escolhido (ver `VENDA.md`).
4. Numeração de comanda é sequencial global (não reinicia por bar).
5. Impressão pelo navegador (80mm); sem impressora de rede/USB direta,
   sem TEF/maquininha, sem delivery/iFood.
6. SQLite de um arquivo atende bares pequenos; crescimento grande
   (dezenas de bares simultâneos) pede revisar banco/hospedagem.
7. Backup automático agendado ainda não existe (hoje manual, com
   registro e alerta de 7 dias).
8. **Só validável no celular real:** busca por voz, vibração, prompt
   de instalação do PWA, modo avião (fila offline), toque longo e
   teclado — conferir no aparelho da equipe antes de vender/operar.
9. A demo um-clique expira em 2h e é apagada (não é trial nem turno
   de teste); champanhe/Periquita seguem fora do catálogo sem preço.

## O que NÃO fazer ainda

- Não usar no turno real antes de testar em casa (o teste de 5 min
  está em `~/workspace/goals/nox-aurea-bar-orders-system/files/uso-hoje-no-crystal.md`).
- Não expor o servidor local na internet sem HTTPS e sem trocar
  senhas.
- Não considerar pronto: status/categoria ainda são `String` (não
  enum) e o motivo do cancelamento só existe no texto do histórico.
  (Dinheiro em centavos foi resolvido na FASE 2, v1.2.0.)
- Decisão pendente: o admin mantém a abertura de comandas em emergência;
  se o dono decidir que nem o admin deve abrir, muda uma linha no
  endpoint `POST /api/comandas` (e em `Sessao.podeAbrirComanda()` no Java).
- Não vender bar pagante rodando no plano gratuito do Render (sem
  disco, os dados somem no restart) nem ligar NFC-e em produção sem
  passar pela homologação com o contador do bar.
