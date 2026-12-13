# ADR 0005 — Sem TypeScript agora; JSDoc + tsc --checkJs nos módulos puros

Status: aceito (v3.2.0).

## Contexto
Converter o projeto p/ TypeScript mexeria em todos os arquivos, no
build e no deploy ao mesmo tempo — risco alto sem ganho de
comportamento, e o dono está aprendendo a stack atual (JS/Node/SQL)
para vender e manter o produto.

## Decisão
Nada de conversão. Os módulos puros/pequenos (`src/config.js`,
`contexto.js`, `tempo.js`, `dinheiro.js`, `validacao.js`, `log.js`)
têm JSDoc + `// @ts-check` e são conferidos por
`tsc --noEmit --checkJs` em modo strict (`npm run typecheck`,
`tsconfig.json` enxuto, `typescript` + `@types/node` só como
devDependencies). Nenhum arquivo `.ts`, nenhum passo de build:
o que roda em produção é o JS que está no repositório.

## Consequências
- Erro de tipo nos módulos de fundação (dinheiro, tempo, validação)
  aparece no CI sem custo de migração.
- Rotas/frontend seguem sem checagem de tipos: a rede deles é a suíte
  de 552 checks + lint. Expandir o `include` do tsconfig módulo a
  módulo, anotando JSDoc, é o caminho futuro — converter p/ `.ts` só
  se um dia houver build por outro motivo.
