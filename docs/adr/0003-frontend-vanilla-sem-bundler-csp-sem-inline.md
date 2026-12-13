# ADR 0003 — Frontend vanilla sem bundler + CSP sem inline

Status: aceito (v3.2.0).

## Contexto
O frontend era um `index.html` monolito (~224 KB) com CSS/JS inline e
159 handlers `onclick`, o que obrigava CSP com `'unsafe-inline'` em
script e estilo — enfraquecendo a defesa contra XSS. O uso é PWA no
celular do garçom, inclusive offline; bundler/framework adicionaria
build, dependência e risco de layout sem ganho p/ o turno.

## Decisão
Arquivos externos clássicos em `public/` (`app.js`, `app.css`,
`tema.js`, `fila-offline.js`, `paginas.css`, `conheca.css/js`), sem
bundler/framework/módulos. Eventos por delegação: `data-acao` +
registro explícito `ACOES` (sem `eval`, sem handler inline); estilos
que eram `style=` viraram utilitários `u-*`; estilo dinâmico via CSSOM.
CSP fechada: `script-src 'self'; style-src 'self'`, sem
`unsafe-inline`/`unsafe-eval` (detalhes em `docs/FRONTEND.md`).

## Consequências
- XSS não executa script inline nem exfiltra p/ outra origem
  (`connect-src 'self'`); checks de zero inline nas suítes.
- `app.js` continua grande (~3,2 mil linhas): fatiar em arquivos
  clássicos é possível depois, sem bundler, se a manutenção pedir.
- Visual/comportamento idênticos; validação final de toque/voz/PWA
  continua sendo no celular real.
