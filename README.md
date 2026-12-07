# NOX AUREA standalone — fora do Muse

Sistema de comandas para bar / casa noturna, para uso da equipe
(Deh + garçons e caixa, com dados compartilhados). Primeiro passo:
backend + frontend funcionando localmente. **Não publicado ainda** —
não há conta de hospedagem, e este README não promete preço nenhum.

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
O banco é criado em `data/nox-aurea.db` com os 52 produtos do catálogo
v2 (iguais aos do Java). Para usar outro banco: `DB_PATH=/tmp/teste.db npm start`.

## Primeiro acesso — criar o admin (sem senha padrão)

Na primeira abertura não há nenhum usuário. A tela de setup pede
para criar a conta de administrador **com a sua própria senha**.
Não existe senha padrão. Depois, como admin, crie os garçons, os
caixas e a portaria na aba Usuários (perfil PORTARIA, login
"portaria", nome "Portaria"). Procedimento recomendado: a portaria
troca a senha no primeiro acesso — hoje isso é feito pelo admin em
"redefinir senha", pois não há troca forçada nem tela de troca para o
próprio usuário (o endpoint `POST /api/me/senha` existe, mas não tem
botão na tela). Ver "O que NÃO fazer ainda".

3 senhas erradas bloqueiam a conta até o admin desbloquear (aba
Usuários → Desbloquear). Usuário inativo não entra.

## Testar a API (banco de teste, não o banco entregue)

```bash
DB_PATH=/tmp/nox-test.db PORT=3001 npm start &
BASE=http://localhost:3001 node test-api.js
```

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

- `server.js` — API REST + SQLite (todas as regras e permissões)
- `public/index.html` — frontend mobile-first (login, comandas,
  Minhas Vendas, relatórios, produtos, usuários)
- `public/manifest.json` + `public/sw.js` — PWA mínimo
- `test-api.js` — teste automatizado da API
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

## O que ficou pendente para publicar

1. Conta no Render e repositório no GitHub — ainda não criados;
   o passo a passo está na seção "Publicar no Render" acima.
   Sem eles não há deploy.
2. Banco em produção: o SQLite de um arquivo só serve para começar;
   com vários celulares ao mesmo tempo, o ideal é Postgres (o
   `better-sqlite3` é síncrono e trava escrita concorrente).
3. HTTPS + domínio (necessário para instalar o PWA no celular).
4. Ícone PNG do PWA (hoje só há um SVG simples) e tela de
   "adicionar à tela inicial".
5. Ícone PNG do PWA (hoje só há um SVG simples) e tela de
   "adicionar à tela inicial".
6. Backup automático do banco (hoje não há: no plano gratuito os
   dados se perdem a cada reinício; com disco persistente, o
   Render tira snapshots diários do disco).

## O que NÃO fazer ainda

- Não usar no turno real antes de testar em casa (o teste de 5 min
  está em `~/workspace/goals/nox-aurea-bar-orders-system/files/uso-hoje-no-crystal.md`).
- Não expor o servidor local na internet sem HTTPS e sem trocar
  senhas.
- Não considerar pronto: dinheiro ainda é `double` (não centavos),
  status/categoria ainda são `String` (não enum), e o motivo do
  cancelamento só existe no texto do histórico — igual ao Java.
- Decisão pendente: o admin mantém a abertura de comandas em emergência;
  se o dono decidir que nem o admin deve abrir, muda uma linha no
  endpoint `POST /api/comandas` (e em `Sessao.podeAbrirComanda()` no Java).
- Troca de senha no primeiro acesso não é forçada nem tem tela para o
  próprio usuário: o admin define a senha na criação e pode redefini-la.
