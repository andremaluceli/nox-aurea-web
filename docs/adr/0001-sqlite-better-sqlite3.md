# ADR 0001 — SQLite com better-sqlite3, uma conexão

Status: aceito (desde a origem; registrado na v3.2.0).

## Contexto
Um servidor atende vários bares pequenos/médios; o gargalo é o turno
(dezenas de comandas), não escala de internet. Hospedagem alvo é barata
ou gratuita (Oracle Always Free / Render), sem serviço de banco separado.

## Decisão
SQLite em arquivo (`DB_PATH`), via better-sqlite3 síncrono, **uma única
conexão** para o app inteiro, WAL ligado, transações nas operações
críticas. Schema e migrações versionadas em `src/schema.js`
(ver `docs/MIGRACOES.md`).

## Consequências
- Backup = copiar um arquivo (com `integrity_check`); restore por bar é
  JSON transacional. Deploy sem provisionar banco.
- Escrita serializada pela conexão única: simples e consistente p/ o
  tamanho do problema; não é arquitetura p/ dezenas de terminais
  simultâneos num venue gigante (limite conhecido, ver README).
- Trocar de banco (Postgres etc.) seria reescrita de acesso a dados,
  não modularização — fora de escopo até um cliente concreto exigir.
