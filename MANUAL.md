# NOX AUREA — Manual de uso (equipe do bar)

Manual simples, em português, para quem usa o sistema no turno.
O NOX AUREA funciona no navegador do celular (dá para "adicionar à tela
inicial" e usar como aplicativo). Cada bar tem os próprios dados e os
próprios usuários — o login é só seu, não compartilhe a senha.

## Entrar e sair

1. Abra o endereço do sistema no celular.
2. Digite seu **login** e sua **senha** e toque em **Entrar**.
3. Na primeira vez, o sistema pede para **trocar a senha** (a que o
   admin criou é provisória). Escolha uma senha sua e guarde.
4. Errar a senha 3 vezes bloqueia a conta por **15 minutos** (depois
   desbloqueia sozinha; o admin também pode desbloquear).
5. Para sair, use a aba **Sair**. Lançamentos pendentes offline não são
   apagados ao sair — eles esperam você entrar de novo no mesmo aparelho.

> Se aparecer "Período de teste encerrado — fale com o suporte", o
> período do bar venceu ou foi desativado. Nenhum dado foi apagado:
> fale com o dono/suporte para reativar.

## Portaria — abrir comandas

A portaria **abre e consulta** comandas (não lança, não fecha).

1. Na aba **Comandas**, toque em **+ Abrir comanda**.
2. Escolha o tipo (MESA, QUARTO, BALCÃO ou CLIENTE), escreva o
   cliente/mesa/quarto (ex.: "Mesa 5") e uma observação se precisar.
3. Toque em **Abrir**. A comanda aparece na lista para a equipe.

## Garçom — lançar itens (inclusive sem internet)

1. Na aba **Comandas**, toque na comanda do cliente.
2. Toque na **categoria** (Coquetel Tropical, Cervejas, Doses...) e
   depois no **produto**. Se o produto pedir uma opção (ex.: Gin com
   energético ou tônica), escolha a opção.
3. Ajuste a **quantidade**, escreva uma observação se precisar e toque
   em **Confirmar lançamento** (barra fixa embaixo da tela).
4. O item entra na comanda e o estoque baixa na hora.

**Sem internet no salão?** Continue lançando normalmente:

- O lançamento fica **guardado no celular** numa fila, com um aviso na
  tela mostrando quantos estão pendentes.
- Quando a internet voltar, o sistema envia a fila **sozinho**, na
  ordem, sem duplicar item nem baixar estoque duas vezes.
- Se algum lançamento **falhar** (ex.: a comanda já foi fechada no
  caixa), ele aparece marcado como falha com o motivo. Avise o caixa
  antes de descartar — lançamento descartado é venda que some.
- A fila só envia com o **mesmo login** que lançou. Não empreste o
  celular logado para outro garçom lançar.

**Minhas Vendas:** aba com o total que você vendeu no mês e sua
comissão. A base é a soma dos itens que **você lançou** nas comandas
fechadas no mês (sem a taxa de serviço e sem o desconto; comanda
juntada ou paga no fiado não entra).

## Caixa — fechar, dividir, fiado

Na comanda aberta, toque em **Fechar comanda / Pagamento**:

- **Taxa de serviço:** já vem com o percentual da casa; dá para ajustar
  ou zerar. **Desconto:** em reais, se houver.
- **Uma forma só:** DINHEIRO (informe o valor recebido — o sistema
  calcula o troco), PIX, DÉBITO, CRÉDITO ou FIADO.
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

### Fiado

- Fiado só fecha com **cliente vinculado** e dentro do **limite** dele.
  Se passar do limite, o sistema recusa e mostra quanto já está em aberto.
- Na aba **Clientes** você vê quem está devendo, o **extrato** de cada
  um e registra a **baixa** quando o cliente paga (parcial ou total).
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

## Admin (dono/gerente)

- **Produtos:** cadastrar/editar preço, custo (margem aparece só para
  você), estoque, entrada de mercadoria e **inventário rápido**
  (contagem em lote no fim do turno/semana). Estoque abaixo do mínimo
  aparece com alerta ⚠.
- **Usuários:** criar portaria/caixa/garçom/admin, desativar quem saiu,
  desbloquear conta e redefinir senha (a pessoa troca no próximo acesso).
- **Dashboard e Relatórios:** vendas do dia/semana/mês, ticket médio,
  top produtos, vendas por forma, comissão por garçom, fiado em aberto,
  exportação em CSV (abre no Excel) e auditoria de tudo que aconteceu.
- **Config:** nome do bar, taxa de serviço padrão, comissão padrão,
  texto do recibo, impressão automática, **link e QR do cardápio
  público** (imprima e cole na mesa), configuração de **NFC-e**,
  dados de demonstração e exportação completa dos dados.
- **Backup (importante):** na aba Relatórios, baixe o backup com
  frequência — o sistema avisa se passar de 7 dias sem backup. Guarde
  o arquivo fora do celular (e-mail, nuvem). Para restaurar, use o
  botão de restauração com o arquivo baixado. O backup é **só do seu
  bar** e a restauração só sobrescreve o seu bar.
- **Código de recuperação:** na Config, gere um novo quando precisar
  (pede sua senha atual; o antigo para de funcionar). Guarde o código
  em papel, longe do celular.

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
| Item lançado na comanda errada | Caixa transfere o item para a comanda certa (preço original mantido). |
| Cliente quer pagar só a parte dele | Marcar os itens dele e usar **Pagar itens marcados**. |
| "Período de teste encerrado" | Falar com o dono/suporte; os dados estão guardados. |
