// ESLint (flat config) — NOX AUREA v3.2.0.
// Escopo enxuto e deliberado: só regras que pegam erro real
// (variável não usada/indefinida, código inalcançável, chave duplicada),
// sem regra de estilo — estilo é do Prettier (escopo seletivo, ver
// docs/ARQUITETURA.md) e o código histórico não é reformatado em massa.
// Rodar: npm run lint
const globals = require('globals');

const regras = {
  'no-unused-vars': [
    'error',
    {
      args: 'after-used',
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrors: 'none',
      ignoreRestSiblings: true,
    },
  ], // ignoreRestSiblings: omitir campos via {a, b, ...resto}
  'no-undef': 'error',
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-unreachable': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-self-assign': 'error',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
};

module.exports = [
  { ignores: ['node_modules/**', 'data/**', 'estudo/**', 'coverage/**'] },
  {
    // Backend CommonJS + suítes de teste (Node 24).
    files: ['server.js', 'src/**/*.js', 'test-*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: globals.node },
    rules: regras,
  },
  {
    // Frontend clássico (sem bundler/módulos): scripts do navegador.
    // FilaOffline é o global exposto por public/fila-offline.js.
    files: ['public/app.js', 'public/tema.js', 'public/conheca.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: { ...globals.browser, FilaOffline: 'readonly', BuscaComanda: 'readonly', BarcodeDetector: 'readonly' },
    },
    rules: regras,
  },
  {
    // fila-offline.js e busca-comanda.js rodam no navegador E no Node (require nos testes).
    files: ['public/fila-offline.js', 'public/busca-comanda.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly' },
    },
    rules: regras,
  },
  {
    files: ['public/sw.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: globals.serviceworker },
    rules: regras,
  },
];
