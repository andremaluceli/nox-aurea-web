# Migrações de schema — NOX AUREA

> Referência de migrações, linkada de `docs/ARQUITETURA.md`.

## Como funciona

- As migrações vivem em `src/schema.js`, na lista `MIGRACOES`
  (`{ versao, nome, aplicar }`), em ordem crescente de versão.
- Na subida, `inicializarBanco()` cria a tabela `schema_migracoes`
  (`versao`, `nome`, `aplicada_em`) se ela não existir e aplica, em
  ordem, **só as migrações ainda não registradas** naquele banco.
- Cada migração roda **dentro de uma transação** junto com o registro
  em `schema_migracoes`: ou aplica e registra, ou nada muda.
- A **versão 1 (`baseline-v3.1.1`)** é todo o corpo histórico de
  inicialização do monolito (CREATE TABLE + migrações idempotentes de
  centavos e multi-estabelecimento). Bancos criados antes das
  migrações versionadas não têm `schema_migracoes`: a baseline roda
  uma vez sobre eles (é idempotente e não perde dados) e fica
  registrada; das subidas seguintes em diante, só migrações novas.
- Defaults de config por estabelecimento (`garantirConfigPadrao`) e a
  semeadura/migração do catálogo legado **não** são migrações: rodam
  a cada subida, como sempre (só preenchem o que falta).

## Como adicionar uma migração

1. Acrescente um item no fim de `MIGRACOES` em `src/schema.js`, com a
   próxima versão inteira e um nome curto em kebab-case:
   `{ versao: 2, nome: 'itens-observacao-interna', aplicar: () => { ... } }`
   (a função pode ser declarada acima da lista, como `migracaoBaseline`).
2. Dentro de `aplicar`, use `db` (a conexão única) e os helpers já
   existentes no arquivo (`garantirColuna`, `colunasDe`) quando forem
   úteis. A migração já roda em transação — não abra outra por fora
   (transação aninhada vira savepoint e funciona, mas prefira simples).
3. **Nunca edite nem remova uma migração já aplicada em algum banco**
   (produção, cliente, backup restaurável). Correção = nova versão.
   Editar a baseline só é aceitável enquanto nenhum banco real tiver
   passado por ela — na dúvida, crie a próxima versão.
4. Migração que transforma dados deve preservar os valores (ex.:
   centavos com `ROUND(valor*100)`, como a baseline fez) e ser
   defensiva com bancos muito antigos (coluna/tabela pode não existir).
5. Teste: `test-migracoes.js` simula um banco antigo com dados, sobe o
   servidor, confere preservação/conversão e a idempotência da segunda
   subida. Ao adicionar migração, estenda esse teste com o cenário
   dela (banco na versão anterior com dados → subida → dados intactos).
   Rode `npm run test:all` completo antes de commitar.
6. Backup/restauração: o backup é por estabelecimento (dados), não do
   arquivo inteiro; restaurar num servidor já migrado não reexecuta
   migrações. Se uma migração criar tabela de dados nova por
   estabelecimento, avalie incluí-la em `montarBackup`/restore
   (`src/backup.js`, `src/rotas/admin-sistema.js`) e em
   `apagarEstabelecimentoCompleto` (`src/estabelecimentos.js`).

## O que NÃO é migração

- Seed de catálogo e defaults de config (rodam sempre, idempotentes).
- Limpeza de demonstrações expiradas (preguiçosa, em runtime).
- Mudança de regra comercial sem mudança de schema.
