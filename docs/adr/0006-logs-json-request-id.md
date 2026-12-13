# ADR 0006 — Logs JSON estruturados + x-request-id

Status: aceito (observabilidade na elevação sênior, v3.2.0).

## Contexto
Em produção (Render/Oracle) o diagnóstico era texto solto no console,
sem como cruzar "o cliente viu erro" com "o que o servidor fez", e com
risco de vazar segredo em log de depuração.

## Decisão
Uma linha JSON por evento (`ts`, `nivel`, `mensagem` + campos) via
`src/log.js`; `x-request-id` gerado/propagado (validado contra
log-injection) em toda resposta e no corpo de erro `{erro, requestId}`.
Log de acesso: método, rota sem query, status, duração e, quando
autenticado, estabelecimento/login. **Nunca** corpo, header de
autenticação, senha, token ou segredo. Stack só no log do servidor.
Health de liveness e readiness separados (`/api/health`,
`/api/health/ready` com versão de schema).

## Consequências
- Filtrar por request-id/nível/rota no journald ou no painel do Render
  vira busca de texto simples, sem ferramenta nova.
- Quem reporta erro pode mandar o request-id; o dono acha a linha exata.
- Log de acesso de estático bem-sucedido é omitido p/ não afogar o log;
  health vai em nível debug.
