# ADR 0002 — Monolito modular CommonJS, sem framework novo

Status: aceito (modularização executada na v3.2.0).

## Contexto
O `server.js` monolito chegou a 4.005 linhas (v3.1.0): difícil achar
"onde fecha a comanda", revisar diff e estudar o código. Reescrever em
outra stack arriscaria regras provadas por centenas de checks.

## Decisão
Extração mecânica, comportamento idêntico, um módulo por commit com a
suíte verde a cada passo (plano em `docs/PLANO-MODULARIZACAO.md`):
fundação em `src/*.js`, rotas por domínio em `src/rotas/*.js`,
`server.js` só compondo. CommonJS continua; dependências explícitas via
factory `criarX(deps)` montada em `server.js`; fundação nunca importa
rotas; ordem de registro das rotas idêntica à do monolito.

## Consequências
- Cada domínio se acha pelo nome do arquivo; diff de extração é
  revisável e revertível sozinho.
- Sem camada genérica de serviços/repositórios: abstração nova só
  quando um domínio concreto pedir.
- ESM/TypeScript/framework novo continuam sendo "outro projeto",
  não um passo desta refatoração (ver ADR 0005).
