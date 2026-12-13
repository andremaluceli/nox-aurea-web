# NOX AUREA — Manual de uso (equipe do bar) — v3.4.0

Manual simples, em português, para quem usa o sistema no turno.
O NOX AUREA funciona no navegador do celular e dá para **instalar como
aplicativo** (ver "Instalar no celular"). Cada bar tem os próprios
dados e os próprios usuários — o login é só seu, não compartilhe a
senha.

Novidades da v3: tela escura de casa noturna (com tema claro opcional),
lançador do garçom muito mais rápido (favoritos, recentes, repetir
rodada, desfazer, busca por voz), abertura rápida na portaria, caixa
guiado com troco ao vivo, ajuda dentro do app e tour na primeira
entrada do garçom. A v3.0.1 corrige o painel de confirmação cortado
no celular e deixa nomes, valores e avisos inteiros em telas estreitas.
A v3.3.0 coloca uma barra de busca no mapa de comandas: digitar o
número abre a comanda direto, digitar o nome filtra a lista, e o
botão QR lê o QR code da comanda pela câmera (ver "Buscar comanda
por número, nome ou QR"). A v3.3.1 corrige a câmera do QR, que não
pedia permissão e não abria, e adiciona o botão "Fotografar o QR".
A v3.4.0 refina o visual do leitor: tela cheia imersiva com moldura
dourada e linha de varredura, sem mudar o jeito de usar. A v3.2.0 foi uma atualização de bastidor (organização e segurança do
código): nada muda na tela nem no jeito de usar. A v3.1.1 foi a rodada
de confiabilidade (sem mudança visual): senha
de funcionário agora tem mínimo de 8 caracteres ao criar/trocar
(senhas antigas continuam valendo) e, se a internet cair bem na
hora de fechar a comanda ou registrar pagamento parcial, repetir a
confirmação não cobra duas vezes — o sistema reconhece a mesma
confirmação e mostra o resultado original.
A v3.1.0 trouxe a identidade "noite dourada" (fundo escuro profundo com
dourado), busca sem acento, valores digitados no formato brasileiro
(ex.: 2.000 = dois mil reais) e uma rodada de correções de bastidor:
relatórios e comissão contam pelo relógio do bar, a portaria só vê
comandas abertas e o lançamento offline tenta de novo sozinho quando a
conexão volta.

## Entrar e sair

1. Abra o endereço do sistema no celular (ou o ícone instalado).
2. Digite seu **login** e sua **senha** e toque em **Entrar**.
3. Na primeira vez, o sistema pede para **trocar a senha** (a que o
   admin criou é provisória). Escolha uma senha sua e guarde.
4. **Garçom, primeira entrada:** aparece um **tour rápido** mostrando o
   lançador. Pode seguir passo a passo ou pular — ele não volta a
   atrapalhar depois.
5. Errar a senha 3 vezes bloqueia a conta por **15 minutos** (depois
   desbloqueia sozinha; o admin também pode desbloquear).
6. Para sair, use a aba **Sair**. Lançamentos pendentes offline não são
   apagados ao sair — eles esperam você entrar de novo no mesmo aparelho.

> Se aparecer "Período de teste encerrado — fale com o suporte", o
> período do bar venceu ou foi desativado. Nenhum dado foi apagado:
> fale com o dono/suporte para reativar.

## Aparência: tema e tamanho da fonte

- O sistema abre no **tema escuro** (feito para o salão à noite). Se
  preferir, troque para o **tema claro** — a escolha fica guardada no
  aparelho.
- Fonte pequena demais ou grande demais? Use **A- / A / A+** para
  ajustar. Também fica guardado no aparelho.
- No topo da tela você sempre vê se está **com ou sem conexão** e
  quantos lançamentos estão **pendentes** de envio.

## Ajuda dentro do app

- A aba **Ajuda** mostra o passo a passo **do seu perfil** (garçom,
  portaria, caixa ou admin) sem sair do sistema. Também dá para abrir
  pelo endereço `/ajuda`.
- Travou em alguma tela? Consulte a ajuda antes de chamar o dono —
  quase tudo do turno está lá.

## Instalar no celular (PWA)

1. Abra o endereço do sistema no navegador do celular, com internet.
2. Se aparecer o aviso **"Instalar aplicativo"**, toque nele e
   confirme. Se não aparecer: no Chrome (Android), menu **⋮ →
   Adicionar à tela inicial / Instalar app**; no iPhone (Safari),
   **Compartilhar → Adicionar à Tela de Início**.
3. O NOX AUREA vira um ícone na tela inicial, abre em tela cheia e
   guarda a última versão para abrir mesmo sem internet (os
   lançamentos offline funcionam como explicado abaixo).

## Portaria — abertura rápida de comandas

A portaria **abre e consulta** comandas (não lança, não fecha).

1. Na aba **Comandas**, toque em **+ Abrir comanda**.
2. **Grade rápida:** mesas e quartos de **1 a 20** aparecem em botões
   grandes; os que já têm comanda aberta aparecem **marcados como
   ocupados**. Toque no número livre e pronto.
3. O **tipo** (MESA, QUARTO, BALCÃO ou CLIENTE) vem pré-selecionado
   com o **último tipo que você usou** — troque só se for diferente.
4. Escreva o cliente/mesa/quarto se precisar (ex.: nome do cliente) e
   uma observação. Toque em **Abrir**. A comanda aparece na lista para
   a equipe.

## Buscar comanda por número, nome ou QR

Na tela de comandas, logo abaixo dos botões **+ Abrir comanda** e
**Atualizar**, fica a barra **"Nº da comanda ou nome"**:

- **Nome:** digite parte do nome do cliente e a lista filtra na hora
  (sem precisar de acento: "joao" acha "João"). Limpe o campo para
  ver todas de novo.
- **Número:** digite só o número da comanda (ex.: `12`) e toque em
  **Abrir** (ou aperte Enter no teclado). A comanda abre direto,
  mesmo se ela não estiver na lista — inclusive já fechada, se o seu
  perfil puder consultá-la (a portaria só consulta abertas; o garçom,
  fechadas dele). Número que não existe mostra aviso, sem abrir nada.
- **QR code:** toque no botão **QR** (símbolo de QR code ao lado de
  **Abrir**): a câmera abre em tela cheia, com uma moldura dourada
  no meio. Aponte para o QR da comanda e enquadre o código dentro
  da moldura; ao ler, ela abre sozinha (o celular vibra). Para sair
  sem ler, toque no **×** no canto superior ou em **Digitar o
  número**, embaixo. O QR pode conter só o
  número (`12`), `#12`, `comanda 12` ou um endereço terminando em
  `/comanda/12`. Para usar no bar, imprima etiquetas/cartões com um
  QR gerado a partir do número da comanda (qualquer gerador de QR
  serve; o conteúdo é só o número). **Limite honesto:** a leitura usa
  o leitor nativo do navegador (BarcodeDetector) — funciona no
  Chrome/Android recente; em navegadores sem esse leitor (ex.:
  Safari/iPhone em versões antigas) o app avisa e você digita o
  número na barra, sem travar a tela. A câmera só liga nessa tela e
  desliga ao ler, cancelar ou trocar de aba.
- **Se a câmera não abrir:** o app mostra o motivo e o caminho. O mais
  comum é permissão bloqueada: abra o NOX AUREA no Chrome, toque no
  cadeado ao lado do endereço > **Permissões > Câmera > Permitir**;
  no app instalado, **Configurações do Android > Apps > Chrome (ou o
  app NOX AUREA) > Permissões > Câmera > Permitir**. Depois toque em
  **Tentar de novo** (não precisa recarregar a página).
- **Fotografar o QR:** se o vídeo ao vivo não funcionar no aparelho,
  toque em **Fotografar o QR**, tire a foto do código com o QR
  inteiro no quadro e sem reflexo — o app lê da foto e abre a
  comanda do mesmo jeito.

## Garçom — lançar rápido (inclusive sem internet)

1. Na aba **Comandas**, toque na comanda do cliente.
2. Toque na **categoria**: Coquetel Tropical, Coquetel Brasil,
   Coquetel Sunset, Cervejas, Doses, Não Alcoólico ou Outros. Você
   entra direto nos produtos da categoria; para trocar, volte às abas.
3. Toque no **produto**. Se ele pedir mistura/opção (ex.: Gin com
   energético ou tônica), a **última mistura que você usou** nesse
   produto já vem pré-selecionada — troque só se o cliente pediu outra.
4. Ajuste a **quantidade** nos botões **1, 2, 3, 4** ou no **+/−**, e
   toque em **Confirmar** na barra fixa embaixo da tela (ela fica
   sempre visível: item → mistura → Confirmar, sem rolar a tela).
5. O celular **vibra** (quando o aparelho permite) e aparece um aviso
   com o **total da comanda**. O estoque baixa na hora. Produto com
   **estoque baixo** aparece avisado; **esgotado** não deixa lançar.

### Atalhos que economizam tempo no salão

- **Favoritos e recentes:** no topo do lançador ficam os produtos que
  você mais usa. Toque na **estrela** de um produto para favoritar.
  Favoritos e recentes são **seus** (ficam no servidor, não no
  celular): trocar de aparelho não perde nada.
- **Toque longo** num produto soma quantidade sem abrir outra tela.
- **Repetir última rodada:** o cliente pediu "a mesma de novo"? Toque
  em **Repetir rodada**, confira o **resumo** (itens e quantidades) e
  confirme. Se tocar duas vezes sem querer, **não duplica**.
- **Desfazer:** lançou errado? Nos **30 segundos** seguintes aparece o
  botão **Desfazer** — só funciona para quem lançou e com internet.
  Passou disso, peça ao caixa para cancelar o item.
- **Busca:** digite o nome do produto (a busca responde enquanto você
  digita) ou toque no **microfone** e fale o nome (quando o celular
  suporta busca por voz em português).
- **Troca rápida de comanda:** sem voltar à lista, troque para outra
  comanda aberta direto da tela de lançamento — útil com várias mesas
  chamando ao mesmo tempo.
- **UI otimista:** ao confirmar, o item já aparece na comanda como
  **enviando/pendente** enquanto o sistema grava. Você não precisa
  esperar a tela "pensar" para atender o próximo cliente.

### Sem internet no salão

Continue lançando normalmente:

- O lançamento fica **guardado no celular** numa fila, com aviso no
  topo mostrando quantos estão pendentes.
- Quando a internet voltar, o sistema envia a fila **sozinho**, na
  ordem, sem duplicar item nem baixar estoque duas vezes.
- Se algum lançamento **falhar** (ex.: a comanda já foi fechada no
  caixa), ele aparece marcado como falha com o motivo. Avise o caixa
  antes de descartar — lançamento descartado é venda que some.
- A fila só envia com o **mesmo login** que lançou. Não empreste o
  celular logado para outro garçom lançar.
- **Desfazer não funciona offline** (precisa do servidor): lançou
  errado sem internet, avise o caixa quando voltar a conexão.

**Minhas Vendas:** aba com o total que você vendeu no mês e sua
comissão. A base é a soma dos itens que **você lançou** nas comandas
fechadas no mês (sem a taxa de serviço e sem o desconto; comanda
juntada ou paga no fiado não entra).

## Caixa — fechamento guiado, divisão, fiado

Na comanda aberta, toque em **Fechar comanda / Pagamento**. A tela
guia passo a passo: **resumo da conta** (itens, taxa, desconto,
total), forma de pagamento e confirmação.

- **Taxa de serviço:** já vem com o percentual da casa; dá para ajustar
  ou zerar. **Desconto:** em reais, se houver.
- **Dinheiro com troco ao vivo:** digite o valor recebido (ou use os
  **presets** de valor) e o **troco aparece na hora**, enquanto você
  digita — confira antes de confirmar.
- **Uma forma só:** DINHEIRO, PIX, DÉBITO, CRÉDITO ou FIADO.
- **Pagamento misto:** adicione as formas e os valores (ex.: metade
  PIX, metade dinheiro). A soma precisa fechar o total.
- **Dividir igualmente:** informe o número de pessoas e toque em
  **Calcular divisão** (o resto dos centavos é distribuído de forma
  justa e mostrado na tela).
- **Pagar itens marcados:** marque os itens de uma pessoa e toque em
  **Pagar itens marcados** — aqueles itens ficam pagos e o restante
  continua na comanda para fechar depois.
- **Cancelar item:** botão **Cancelar** no item, com motivo obrigatório
  (o estoque volta). **Transferir:** move item para outra comanda
  mantendo o preço original. **Juntar:** junta duas comandas numa só.
- **Imprimir:** ao final, botão de imprimir o recibo (ver abaixo).

### Fiado

- Fiado só fecha com **cliente vinculado** e dentro do **limite** dele.
  Se passar do limite, o sistema recusa e mostra quanto já está em aberto.
- Na aba **Clientes** você vê quem está devendo, o **extrato** de cada
  um e registra a **baixa** quando o cliente paga (parcial ou total).
  Dá para **buscar e ordenar** a lista de clientes.
- Baixa de fiado entra no caixa na hora do pagamento, não no fechamento.

### Impressão (recibo e ticket 80mm)

- **🖨 Recibo 80mm:** conta do cliente (itens, taxa, desconto, formas
  de pagamento). **🖨 Ticket cozinha/bar:** só os itens, sem preço.
- A impressão sai pela impressora que o navegador enxerga (térmica
  Bluetooth/Wi-Fi configurada no aparelho, ou salvar em PDF).
- Se o admin ligou "imprimir automaticamente ao fechar", o recibo abre
  sozinho no fechamento.

### NFC-e (nota fiscal), se o bar tiver

- Com a NFC-e configurada e automática, a nota é tentada ao fechar.
  Se der erro (internet, provedor fora), **a comanda fecha do mesmo
  jeito** e a nota fica marcada como erro na comanda.
- Para tentar de novo: abra a comanda fechada e toque em
  **🧾 Tentar emitir NFC-e de novo**.
- Sem as credenciais do bar (certificado, contador, provedor), a
  NFC-e fica **desativada** — o sistema funciona normal sem ela.

## Admin (dono/gerente)

- **Dashboard:** vendas do dia/semana/mês com **gráfico dos últimos
  7 dias**, ticket médio, top produtos, vendas por forma, comissão por
  garçom e fiado em aberto.
- **Produtos:** cadastrar/editar preço, custo (margem aparece só para
  você), estoque, entrada de mercadoria e **inventário rápido**
  (contagem em lote no fim do turno/semana). Estoque abaixo do mínimo
  aparece com alerta ⚠. Dá para **buscar e ordenar** a lista.
- **Usuários:** criar portaria/caixa/garçom/admin, desativar quem saiu,
  desbloquear conta e redefinir senha (a pessoa troca no próximo
  acesso). Também com busca/ordenação.
- **Relatórios:** abertas/fechadas/canceladas por período e
  funcionário, exportação em CSV (abre no Excel) e auditoria de tudo
  que aconteceu.
- **Config:** nome do bar, taxa de serviço padrão, comissão padrão,
  texto do recibo, impressão automática, **link e QR do cardápio
  público** (imprima e cole na mesa), configuração de **NFC-e**,
  dados de demonstração e exportação completa dos dados.
- **Backup (importante):** na aba Relatórios, baixe o backup com
  frequência — o sistema avisa se passar de 7 dias sem backup. Guarde
  o arquivo fora do celular (e-mail, nuvem). Para restaurar, use o
  botão de restauração com o arquivo baixado. O backup é **só do seu
  bar** (inclui os favoritos dos garçons) e a restauração só
  sobrescreve o seu bar.
- **Código de recuperação:** na Config, gere um novo quando precisar
  (pede sua senha atual; o antigo para de funcionar). Guarde o código
  em papel, longe do celular.

## Demonstração (para conhecer o sistema)

- Na página **`/conheca`** há um botão de **demonstração um-clique**:
  cria um bar de exemplo isolado, com os 4 perfis (portaria, garçom,
  caixa, admin) e dados de exemplo. Dá para **trocar de perfil** no
  banner da demo e ver a tela de cada um.
- A demo **expira em 2 horas e é apagada sozinha**. Nada do que você
  lançar nela é real, e ela não mistura com os dados de nenhum bar.
- Demo é para conhecer — **não opere turno de verdade nela**.

## Esqueci a senha do admin

1. Na tela de login, toque em **Esqueci a senha do admin**.
2. Digite o **login do admin**, o **código de recuperação** anotado na
   primeira abertura e uma **nova senha** (mín. 8 caracteres).
3. O sistema desbloqueia, troca a senha e mostra um **código novo** —
   anote, porque o antigo morre e o novo só aparece uma vez.
4. Errar o código 3 vezes bloqueia a recuperação por 1 hora.

Sem o código de recuperação, não há como recuperar o admin sem o
suporte — por isso o papel guardado importa.

## Problemas comuns

| Situação | O que fazer |
|---|---|
| "Conta bloqueada após 3 tentativas" | Esperar 15 min ou pedir ao admin para desbloquear em Usuários. |
| Tela antiga/estranha no celular | Fechar e reabrir o app com internet; a versão nova carrega sozinha. |
| Lançamento pendente não envia | Conferir a internet e se está logado com o mesmo login que lançou. |
| Lancei item errado | Nos 30s seguintes, **Desfazer** (online). Depois, caixa cancela o item com motivo. |
| Item lançado na comanda errada | Caixa transfere o item para a comanda certa (preço original mantido). |
| Cliente quer pagar só a parte dele | Marcar os itens dele e usar **Pagar itens marcados**. |
| Microfone/vibração não funciona | Nem todo celular/navegador suporta; use a busca digitada. O resto funciona igual. |
| Demo sumiu | Ela expira em 2h e é apagada. Crie outra em `/conheca` ou peça um trial. |
| "Período de teste encerrado" | Falar com o dono/suporte; os dados estão guardados. |
