# NOX AUREA — Guia de venda e implantação

Como transformar o NOX AUREA (v3.4.0, multi-estabelecimento) num produto
vendável: implantar num bar novo, custos, preço sugerido, piloto e o
checklist do que só o dono faz. Valores de mercado consultados em
dezembro/2026 — **confirmar preço atual antes de fechar qualquer número**.

## O que já está pronto para vender

- Vários bares no mesmo servidor, com **isolamento total**: cada bar só
  enxerga os próprios produtos, comandas, clientes, usuários, config,
  relatórios e backup (tentar acessar dado de outro bar = "não encontrado").
- Login único por pessoa (o login identifica o bar), perfis
  PORTARIA/GARÇOM/CAIXA/ADMIN, comissão do garçom, fiado com limite,
  divisão de conta, pagamento misto/parcial, estoque/margem/inventário,
  dashboard, CSV, impressão 80mm pelo navegador, cardápio público com
  QR por bar, lançamento offline no celular do garçom (fila que envia
  ao reconectar, sem duplicar), backup/restauração por bar.
- **Trial e bloqueio:** bar em teste com data para vencer; vencido ou
  desativado, o login bloqueia com mensagem clara **sem apagar dados**;
  reativar devolve tudo como estava.
- Termos de Uso e Política de Privacidade no próprio sistema
  (`/termos`, `/privacidade`), aceite registrado na criação do bar,
  exportação completa dos dados e exclusão do estabelecimento.
- Estrutura de **NFC-e pronta e desativada** (ver seção própria — nota
  de verdade exige credenciais do bar).
- **v3.0.0 — versão final de mercado:** design escuro de casa noturna
  (tema claro opcional, fonte A-/A/A+), lançador do garçom ultra-rápido
  (favoritos/recentes por garçom, última mistura lembrada, presets de
  quantidade, repetir rodada, desfazer em 30s, busca por voz pt-BR
  quando o celular suporta, troca rápida de comanda), abertura rápida
  na portaria (grade de mesas/quartos), caixa guiado com troco ao vivo,
  dashboard com gráfico de 7 dias, ajuda dentro do app por perfil e
  tour do garçom na primeira entrada.
- **v3.0.1 — correção de layout no celular:** painel de confirmação
  inteiro na tela, sem corte/overflow em telas estreitas, nomes de
  pessoas em vez de logins longos e valores sem quebra de linha.
- **v3.1.0 — refinamento "noite dourada":** identidade visual premium
  (tinta + dourado + serifa) no app, `/conheca`, cardápio e PWA, tema
  claro quente e auditoria completa de bugs com correções (dinheiro,
  comissão no fuso do bar, segurança da demo/NFC-e, offline mais
  robusto). Suíte com 460 checks verdes.
- **v3.1.1 — confiabilidade (RC1):** comando único de testes +
  CI no GitHub, concorrência e segurança provadas por suítes
  novas (512 checks no total), pagamento idempotente (repetir a
  confirmação não cobra de novo), CSP, senha mínima 8 p/ todos,
  throttle de login persistido, backup automático no app com
  cópia externa configurável, persistência observável p/ o admin
  e rascunhos comerciais em `docs/` (contrato, suporte, backup,
  LGPD, encerramento — revisar com advogado/contador). Produção
  continua dependendo de hospedagem persistente: Oracle Always
  Free (pendente do CNPJ do MEI) ou Render pago com disco; o
  Render free apaga os dados e serve só p/ demonstração.
- **v3.4.0 — leitor de QR premium:** tela de leitura imersiva em
  tela cheia (moldura dourada, varredura suave, ações em pílulas de
  vidro) e glifo de QR desenhado no botão — refinamento visual
  pedido pelo dono em uso real, sem mudar regras nem permissões.
- **v3.3.1 — correção da câmera do QR:** o servidor bloqueava a
  própria câmera (Permissions-Policy); corrigido, com erro explicado
  por causa, botão "Tentar de novo" e fallback "Fotografar o QR".
- **v3.3.0 — busca de comanda por número/nome/QR:** barra fixa no
  mapa de comandas (pedido do garçom em uso real): número abre direto,
  nome filtra a lista, botão QR lê o código da comanda pela câmera
  (leitor nativo do navegador; onde não há, digita-se o número).
  Suíte com **597 checks** verdes em 13 suítes.
- **v3.2.0 — elevação sênior de engenharia (sem mudar regras nem
  visual):** backend modularizado por domínio, frontend sem código
  inline com CSP fechada, migrações de schema versionadas,
  observabilidade (log estruturado, health/readiness), lint/tipos no
  CI e documentação de arquitetura/ADRs. Suíte com **552 checks**
  verdes em 12 suítes. É o que sustenta manutenção e evolução sem
  quebrar o que já vende — não é promessa nova p/ o cliente, e os
  limites abaixo continuam valendo (hospedagem persistente, NFC-e com
  credenciais do bar, validação no celular/turno real).
- **Funil de venda pronto:** página pública **`/conheca`** (sem login,
  sem assets externos: benefícios por perfil, recursos, preço piloto,
  FAQ) com botão para a **demonstração um-clique** — cria um bar de
  demonstração isolado, com os 4 perfis e dados de exemplo, que
  **expira e é apagado em 2 horas**. Quem testa não toca em dado de
  nenhum bar real. Há limite de demos ativas e por IP (variáveis
  `NOX_DEMO_MAX_ATIVAS`, `NOX_DEMO_MAX_POR_IP`,
  `NOX_DEMO_ENTRAR_MAX_POR_IP`).

## Funil: /conheca → demo → trial → mensalidade

1. Mande o link **`/conheca`** para o dono do bar (WhatsApp, Instagram,
   QR impresso). A página vende sozinha: mostra o sistema por perfil
   (garçom, portaria, caixa, dono), os recursos e o preço piloto.
2. O botão de demonstração cria na hora um bar de teste isolado, com
   comandas/produtos de exemplo e os 4 perfis — dá para trocar de
   perfil no banner da demo e ver a tela de cada um. A demo **expira
   em 2 horas e é apagada sozinha**; nada do que for lançado nela é
   real.
3. Gostou → você provisiona o bar de verdade com trial (passo a passo
   abaixo), cardápio do bar e usuários da equipe.
4. Trial vencendo → mensalidade do piloto (abaixo) e tirar o
   vencimento (`trialAte: null`).

A demo é para **conhecer**, não para operar: ela some em 2h. Nunca
peça para um bar "testar o turno" na demo — para isso existe o trial
provisionado, com backup.

## Implantar num bar novo (passo a passo)

Pré-requisito: servidor no ar com disco persistente e `SUPER_ADMIN_TOKEN`
definido (ver checklist). Um servidor atende vários bares.

1. **Combine o trial** com o bar (ex.: 14 dias) e colha o aceite dos
   Termos/Privacidade (mostre `/termos` e `/privacidade`).
2. **Provisione o estabelecimento** com o super-admin (troque os valores;
   o token vai no header, nunca na URL):

   ```bash
   curl -X POST https://SEU-DOMINIO/api/super/estabelecimentos \
     -H "Content-Type: application/json" \
     -H "x-super-admin-token: $SUPER_ADMIN_TOKEN" \
     -d '{
       "nome": "Bar do Exemplo",
       "adminNome": "Dono do Bar",
       "adminLogin": "barexemplo-admin",
       "adminSenha": "senha-inicial-forte",
       "trialDias": 14,
       "cardapioInicial": "padrao",
       "aceiteTermos": true
     }'
   ```

   - `adminLogin` precisa ser **único entre todos os bares** (use um
     prefixo do bar, ex.: `barexemplo-admin`, `barexemplo-caixa`).
   - `trialDias: 0` = sem vencimento (bar pagante). `cardapioInicial`:
     `"padrao"` (52 produtos editáveis) ou `"vazio"`.
   - A resposta traz o **código de recuperação** do admin — entregue ao
     dono em papel e peça para guardar. Ele aparece uma única vez.
3. **Primeiro acesso com o dono:** login do admin → conferir nome do bar,
   taxa de serviço e comissão em **Config** → ajustar produtos/preços/
   estoque em **Produtos** (ou contagem inicial pelo inventário rápido).
4. **Criar a equipe** em **Usuários** (portaria/caixa/garçons, um login
   por pessoa). Cada um troca a senha no primeiro acesso.
5. **Cardápio público:** em Config, copie o link ou imprima o **QR** e
   cole nas mesas (`/cardapio/<slug-do-bar>`).
6. **Treinar a equipe** com o `MANUAL.md` (15 min por perfil): o
   garçom tem tour guiado na primeira entrada e a aba de ajuda por
   perfil dentro do app (`/ajuda`). Rodar um turno de teste com dados
   de demonstração (Config → criar/apagar demonstração) antes do
   primeiro turno de verdade.
7. **Backup:** baixar o primeiro backup (Relatórios) e combinar a
   rotina (ex.: toda segunda). O sistema avisa se passar de 7 dias.
8. **Fim do trial:** bar pagou → estender/remover o vencimento; não
   pagou → deixar vencer (bloqueia sozinho) ou desativar.

### Comandos do super-admin (referência rápida)

Todos exigem o header `x-super-admin-token`. Sem a variável
`SUPER_ADMIN_TOKEN` no servidor, as rotas respondem 404 (desativadas).

```bash
# Listar bares (nome, estado, trial, contagens)
curl https://SEU-DOMINIO/api/super/estabelecimentos -H "x-super-admin-token: $SUPER_ADMIN_TOKEN"

# Estender trial em 30 dias / tirar o vencimento (bar pagante)
curl -X POST https://SEU-DOMINIO/api/super/estabelecimentos/ID/trial \
  -H "Content-Type: application/json" -H "x-super-admin-token: $SUPER_ADMIN_TOKEN" \
  -d '{"dias": 30}'
curl -X POST https://SEU-DOMINIO/api/super/estabelecimentos/ID/trial \
  -H "Content-Type: application/json" -H "x-super-admin-token: $SUPER_ADMIN_TOKEN" \
  -d '{"trialAte": null}'

# Desativar / reativar (dados preservados)
curl -X POST https://SEU-DOMINIO/api/super/estabelecimentos/ID/desativar -H "x-super-admin-token: $SUPER_ADMIN_TOKEN"
curl -X POST https://SEU-DOMINIO/api/super/estabelecimentos/ID/ativar    -H "x-super-admin-token: $SUPER_ADMIN_TOKEN"

# Excluir definitivamente (LGPD) — exige confirmação explícita, sem volta
curl -X DELETE https://SEU-DOMINIO/api/super/estabelecimentos/ID \
  -H "Content-Type: application/json" -H "x-super-admin-token: $SUPER_ADMIN_TOKEN" \
  -d '{"confirmar": true}'
```

**Gerar e definir o token:** gere um segredo longo e aleatório, ex.:
`openssl rand -hex 32`. No Render: serviço → **Environment** → adicionar
`SUPER_ADMIN_TOKEN` com esse valor → salvar (o serviço reinicia). Guarde
o token num gerenciador de senhas; quem tem o token provisiona e exclui
bares. Nunca coloque o token em código, GitHub, mensagem ou URL.

## Custos de hospedagem

- **Render pago (recomendado para vender):** Starter ~US$ 7,00/mês +
  disco persistente ~US$ 0,25/GB/mês ≈ **US$ 7,25/mês** no total
  (valores de referência conhecidos — **confirmar preço atual** no site
  do Render antes de assinar). Um único serviço atende vários bares
  (multi-estabelecimento), então o custo por bar cai a cada cliente.
- **Render gratuito:** só para teste/demonstração — o serviço dorme após
  ~15 min parado e **perde o banco a cada restart/redeploy**. Nunca
  rodar turno de verdade nem bar pagante no plano gratuito.
- Domínio próprio (opcional, recomendado para vender): custo anual do
  registro `.com.br` + apontar para o Render.

## Preço sugerido de mensalidade

Faixas de mercado consultadas em dez/2026 (páginas públicas dos
fornecedores; confirmar antes de usar): sistemas de comanda para bares
pequenos custam de **~R$ 50 a ~R$ 300/mês**. Planos de entrada ficam em
R$ 49,90–99,90/mês; planos com app do garçom, divisão de conta, caixa e
estoque ficam em torno de **R$ 95–180/mês**; planos completos com NFC-e
e extras passam de R$ 240/mês.

Sugestão para o NOX AUREA:

- **Piloto (primeiros bares): R$ 79,90–99,90/mês por bar**, sem taxa de
  implantação, trial de 14 dias. Abaixo dos completos porque NFC-e de
  verdade e suporte estruturado ainda estão amadurecendo; acima da
  entrada porque já entrega garçom offline, comissão, fiado e isolamento.
- **Depois do piloto validado: R$ 119,90–149,90/mês**, e um plano com
  NFC-e ativa somando o custo do provedor (ver abaixo) + margem.
- Conta de padaria: hospedagem ~US$ 7,25/mês atende vários bares; com
  3 bares a R$ 99,90, a receita (~R$ 300/mês) já paga a hospedagem com
  folga. O custo real é o seu tempo de suporte — precifique pensando nele.

## Roteiro de piloto (2–3 bares)

1. **Escolher:** 2–3 bares pequenos conhecidos, com dono acessível e
   movimento real de fim de semana. Um deles pode ser onde você trabalha
   (uso próprio conta como piloto zero, sem trial).
2. **Semana 0 — implantação:** provisionar com trial de 14 dias, ajustar
   cardápio/estoque, criar usuários, imprimir QR, treinar a equipe com
   o MANUAL.md, rodar dados de demonstração e apagar.
3. **Semanas 1–2 — uso de verdade:** acompanhar de perto os primeiros
   turnos (presencial ou WhatsApp), anotar toda fricção: login, lançamento,
   fechamento, impressão, offline. Baixar backup a cada visita.
4. **Critérios de sucesso:** equipe lança sem você do lado; fechamento
   bate com o caixa; nenhum lançamento perdido; dono olha o dashboard
   sozinho. Se algo travar o turno, corrigir antes de vender para o próximo.
5. **Conversão:** apresentar o resultado (vendas, comissão, fiado),
   fechar a mensalidade, tirar o vencimento do trial (`trialAte: null`)
   e combinar a rotina de backup e suporte.
6. **Só depois** abrir para bares desconhecidos, com preço de tabela.

## NFC-e: o que falta para emitir de verdade

A estrutura está pronta e **desativada sem credenciais**: configuração
por bar em Config (provedor, URL base, token mascarado, CSC/ID, série,
ambiente homologação/produção, emissão automática ao fechar), emissão
depois do fechamento gravado (falha nunca impede fechar; fica marcada
com o motivo e tem botão de tentar de novo). O emissor envia JSON
`POST {urlBase}/nfce` com `Authorization: Bearer <token>` (itens,
valores em reais e centavos, pagamentos, cliente com CPF se cadastrado)
e espera `{chave, protocolo, url}` de volta — adaptador genérico que
precisa ser conferido/ajustado contra a API real do provedor escolhido
antes de ligar em produção.

Para um bar emitir NFC-e de verdade, **o bar** (com o contador dele)
precisa de:

1. **Contador** e empresa regular (CNPJ, regime tributário definido).
2. **Certificado digital A1** da empresa (comprado numa certificadora;
   custo anual — confirmar faixa com o contador).
3. **Credenciamento na SEFAZ do estado** para NFC-e (modelo 65), feito
   pelo contador no portal da SEFAZ estadual.
4. **CSC e ID do CSC** (Código de Segurança do Contribuinte), gerados
   no credenciamento — vão na configuração do sistema.
5. **Conta num provedor de emissão** (ex.: Focus NFe, PlugNotas) com
   token de API. Faixa de referência consultada em dez/2026: APIs de
   NFC-e a partir de **~R$ 60–95/mês** por CNPJ com franquia de notas
   (ex.: ~500 NFC-e/mês) e excedente de poucos centavos por nota —
   **confirmar preço e franquia atuais** com o provedor.
6. **Homologação primeiro:** configurar ambiente de homologação, emitir
   notas de teste, conferir com o contador, e só então virar para
   produção. Nunca estrear NFC-e num sábado à noite.

## Checklist — o que só o dono faz

- [ ] **Antes de qualquer deploy no plano gratuito: baixar o backup**
      (Relatórios → backup). No free, deploy/restart **zera o banco** —
      depois é recriar o admin pelo onboarding (senha nova) e anotar o
      **novo código de recuperação**, ou restaurar o backup baixado.
      Com o plano pago + disco, o deploy não apaga nada.
- [ ] **Cartão no Render pago** (Starter + disco) e confirmar o preço atual.
- [ ] **Gerar e guardar o `SUPER_ADMIN_TOKEN`** (Environment do Render +
      gerenciador de senhas). Sem ele, ninguém provisiona bar novo.
- [ ] **Preencher os dados legais** nas páginas `/termos` e
      `/privacidade` (razão social, CNPJ, e-mail do operador/encarregado
      LGPD) — hoje estão marcados `[PREENCHER: ...]` no código.
- [ ] **Domínio** próprio (opcional) apontado para o serviço.
- [ ] **NFC-e:** contador, certificado A1, credenciamento SEFAZ, CSC e
      conta no provedor — por bar que for emitir (ver seção acima).
- [ ] Criar o **admin de cada bar** com senha forte e entregar o código
      de recuperação em papel ao dono do bar.
- [ ] Combinar **preço, trial e suporte** com cada bar (o sistema
      bloqueia no vencimento, mas quem cobra e reativa é você).

## Limites conhecidos (honestidade na venda)

- **Validação no celular real é obrigatória antes de vender:** busca
  por voz, vibração, instalar o PWA (prompt de instalação), modo avião
  (fila offline), toque longo e teclado só se confirmam no aparelho da
  equipe — teste no Android/iPhone que o bar vai usar, num turno de
  teste, antes do primeiro turno de verdade.
- A demo um-clique expira em 2h e é apagada; ela não substitui o trial
  provisionado nem serve para operar turno.
- Champanhe e vinho Periquita 375ml (Coquetel Crystal) continuam fora
  do catálogo padrão — sem preço definido, não foram criados; o admin
  cadastra quando o bar informar os preços.
- Numeração de comanda é sequencial **global** (não reinicia por bar):
  o segundo bar começa com números maiores. Não afeta a operação.
- Impressão é pelo navegador (80mm); impressora térmica de rede/USB
  direta ainda não está integrada.
- Sem integração com maquininha de cartão/TEF, delivery ou iFood.
- NFC-e depende do provedor e das credenciais do bar (seção acima);
  o adaptador genérico precisa de validação contra a API real escolhida.
- Um servidor SQLite atende bem bares pequenos; crescimento grande
  (dezenas de bares simultâneos) pede revisar banco/hospedagem.
