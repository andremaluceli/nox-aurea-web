// NOX AUREA — comando único de testes (v3.1.1).
// Uso: npm run test:all
// Sobe UM servidor temporário (DB_PATH próprio, porta livre) p/ a
// suíte test-api (a única que espera servidor de pé via BASE) e
// executa todas as demais suítes em sequência — cada uma sobe o
// próprio servidor temporário. O banco real (data/nox-aurea.db)
// nunca é tocado. Imprime resumo por suíte com contagens e sai
// com código != 0 se qualquer suíte falhar. É o mesmo comando que
// o CI do GitHub Actions roda (.github/workflows/test.yml).
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SUITES = [
  'test-api.js',          // precisa do servidor deste script (BASE)
  'test-profissional.js',
  'test-fase2.js',
  'test-fase3.js',
  'test-fase4.js',
  'test-final.js',
  'test-layout.js',
  'test-refino.js',
  'test-concorrencia.js',
  'test-seguranca.js',
  'test-migracoes.js',
  'test-observabilidade.js',
  'test-busca-comanda.js',
];

function portaLivre() {
  return new Promise((resolve) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}

function rodarSuite(arquivo, envExtra) {
  return new Promise((resolve) => {
    const inicio = Date.now();
    const proc = spawn(process.execPath, [arquivo], {
      cwd: __dirname,
      env: { ...process.env, ...envExtra },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    proc.stdout.on('data', d => { saida += d; process.stdout.write(d); });
    proc.stderr.on('data', d => { saida += d; process.stderr.write(d); });
    proc.on('close', (codigo) => {
      const passes = (saida.match(/^PASS /gm) || []).length;
      const fails = (saida.match(/^FAIL /gm) || []).length;
      resolve({ arquivo, codigo, passes, fails, segundos: ((Date.now() - inicio) / 1000).toFixed(1) });
    });
  });
}

(async () => {
  const porta = await portaLivre();
  const dbPath = path.join(os.tmpdir(), `nox-test-all-${porta}.db`);
  const envServidor = { ...process.env, PORT: String(porta), DB_PATH: dbPath };
  delete envServidor.SUPER_ADMIN_TOKEN; delete envServidor.NOX_TRUST_PROXY;
  delete envServidor.RENDER; delete envServidor.NOX_BACKUP_DIR;
  delete envServidor.NOX_BACKUP_COPIA_DIR;
  const servidor = spawn(process.execPath, ['server.js'],
    { cwd: __dirname, env: envServidor, stdio: ['ignore', 'pipe', 'pipe'] });
  let logServidor = '';
  servidor.stdout.on('data', d => { logServidor += d; });
  servidor.stderr.on('data', d => { logServidor += d; });

  const resultados = [];
  try {
    const base = `http://127.0.0.1:${porta}`;
    let dePe = false;
    for (let i = 0; i < 75 && !dePe; i++) {
      try { const r = await fetch(base + '/api/health'); dePe = r.ok; } catch { /* subindo */ }
      if (!dePe) await new Promise(r => setTimeout(r, 200));
    }
    if (!dePe) throw new Error('Servidor de teste não subiu. Log:\n' + logServidor);

    for (const suite of SUITES) {
      console.log(`\n===== ${suite} =====`);
      const envExtra = suite === 'test-api.js' ? { BASE: base } : {};
      resultados.push(await rodarSuite(suite, envExtra));
    }
  } finally {
    servidor.kill();
    for (const suf of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suf); } catch {}
  }

  console.log('\n===== RESUMO test:all =====');
  let totalPass = 0, totalFail = 0, suitesFalhas = 0;
  for (const r of resultados) {
    totalPass += r.passes; totalFail += r.fails;
    const ok = r.codigo === 0 && r.fails === 0;
    if (!ok) suitesFalhas++;
    console.log(`${ok ? 'OK  ' : 'FALHOU'} ${r.arquivo}: ${r.passes} PASS, ${r.fails} FAIL (${r.segundos}s, saída ${r.codigo})`);
  }
  console.log(`TOTAL: ${totalPass} checks verdes, ${totalFail} falhas, ${resultados.length - suitesFalhas}/${resultados.length} suítes ok.`);
  if (suitesFalhas) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
