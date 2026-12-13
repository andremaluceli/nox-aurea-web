// NOX AUREA v3.3.1 — suíte de SEGURANÇA E CONFIABILIDADE (revisão
// externa): CSP/headers, senha mínima 8 p/ funcionários, abuso de
// login em paralelo + throttle persistido após restart do processo,
// X-Forwarded-For forjado sem trust proxy, super-admin sob abuso,
// isolamento multiempresa ampliado (IDs, listas, CSV, backup,
// exportação, demo), backup automático com cópia externa e
// persistência observável só p/ admin.
// Servidores temporários com DB_PATH próprio; banco real intocado.
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

let falhas = 0, total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
function portaLivre() {
  return new Promise((resolve) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}
async function subir({ dbPath, envExtra = {} } = {}) {
  const porta = await portaLivre();
  const banco = dbPath || path.join(os.tmpdir(), `nox-seguranca-${porta}.db`);
  const env = { ...process.env, PORT: String(porta), DB_PATH: banco };
  delete env.SUPER_ADMIN_TOKEN; delete env.NOX_TRUST_PROXY; delete env.RENDER;
  delete env.NOX_BACKUP_DIR; delete env.NOX_BACKUP_COPIA_DIR;
  Object.assign(env, envExtra);
  const proc = spawn(process.execPath, ['server.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch { /* subindo */ }
    await new Promise(r => setTimeout(r, 200));
  }
  const req = async (metodo, rota, { token, corpo, headers } = {}) => {
    const r = await fetch(base + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(headers || {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const texto = await r.text();
    let j = null; try { j = JSON.parse(texto); } catch { /* csv/html */ }
    return { status: r.status, j, texto, headers: r.headers };
  };
  const parar = async (apagar = true) => {
    proc.kill();
    await new Promise(r => proc.once('exit', r));
    if (apagar) for (const suf of ['', '-wal', '-shm']) try { fs.unlinkSync(banco + suf); } catch {}
  };
  return { base, req, dbPath: banco, parar, log: () => log };
}

(async () => {
  const SUPER = 'segredo-super-admin-teste-123456';
  const dirBackup = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-backup-auto-'));
  const dirCopia = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-backup-copia-'));
  const srv = await subir({ envExtra: {
    SUPER_ADMIN_TOKEN: SUPER,
    NOX_BACKUP_DIR: dirBackup, NOX_BACKUP_COPIA_DIR: dirCopia,
    NOX_BACKUP_INTERVALO_HORAS: '24', NOX_BACKUP_MANTER: '3',
  } });
  let dbPath = srv.dbPath;
  try {
    // ---- CSP e headers em todas as superfícies ----
    for (const rota of ['/', '/conheca', '/cardapio', '/ajuda', '/termos', '/privacidade', '/api/health']) {
      const r = await srv.req('GET', rota);
      const csp = r.headers.get('content-security-policy') || '';
      check(`CSP fechada em ${rota} (script/style só 'self', sem unsafe-inline/eval)`,
        csp.includes("default-src 'self'") && csp.includes("object-src 'none'")
        && csp.includes("frame-ancestors 'none'") && csp.includes("connect-src 'self'")
        && csp.includes("script-src 'self';") && csp.includes("style-src 'self';")
        && !csp.includes('unsafe-inline') && !csp.includes('unsafe-eval')
        && !/https?:/.test(csp), csp.slice(0, 80));
    }
    const home = await srv.req('GET', '/');
    check('headers: nosniff + frame DENY + referrer + permissions',
      home.headers.get('x-content-type-options') === 'nosniff'
      && home.headers.get('x-frame-options') === 'DENY'
      && home.headers.get('referrer-policy') === 'no-referrer'
      && (home.headers.get('permissions-policy') || '').includes('camera=(self)')
      && !(home.headers.get('permissions-policy') || '').includes('camera=()'));
    // HTML servido sem nada inline: é o que permite a CSP acima fechar.
    for (const rota of ['/', '/conheca', '/cardapio', '/ajuda', '/termos', '/privacidade']) {
      const r = await srv.req('GET', rota);
      check(`sem inline em ${rota} (sem <style>, script sem src, handler ou style=)`,
        !r.texto.includes('<style') && !/<script(?![^>]*\ssrc=)/.test(r.texto)
        && !/\son(click|change|input|keydown|pointerdown|pointerup|pointerleave|pointercancel|contextmenu)=/.test(r.texto)
        && !/\sstyle="/.test(r.texto));
    }
    check('health público não vaza caminho do banco',
      !(await srv.req('GET', '/api/health')).texto.includes(dbPath));

    // ---- Setup + senha mínima 8 p/ funcionários ----
    const setup = await srv.req('POST', '/api/setup', { corpo: {
      nomeBar: 'Bar Segurança', nome: 'Dono', login: 'admin', senha: 'admin12345', aceiteTermos: true,
      usuariosPadrao: [
        { nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' },
        { nome: 'Portaria', login: 'portaria', senha: 'port1234', perfil: 'PORTARIA' },
      ] } });
    check('setup 201', setup.status === 201, setup.texto.slice(0, 100));
    const login = async (l, s) => (await srv.req('POST', '/api/login', { corpo: { login: l, senha: s } })).j.token;
    const adm = await login('admin', 'admin12345');
    const caixa = await login('caixa', 'caixa123');
    const curta7 = await srv.req('POST', '/api/usuarios',
      { token: adm, corpo: { nome: 'G', login: 'garcomx', senha: '1234567', perfil: 'GARCOM' } });
    check('criar GARCOM senha 7 -> 400 mín. 8', curta7.status === 400 && /8/.test(curta7.j.erro));
    const ok8 = await srv.req('POST', '/api/usuarios',
      { token: adm, corpo: { nome: 'G', login: 'garcomx', senha: '12345678', perfil: 'GARCOM' } });
    check('criar GARCOM senha 8 -> 201', ok8.status === 201);
    const trocaCurta = await srv.req('POST', '/api/me/senha',
      { token: caixa, corpo: { senhaAtual: 'caixa123', novaSenha: '1234567' } });
    check('funcionário trocar p/ senha 7 -> 400', trocaCurta.status === 400);
    const redefCurta = await srv.req('POST', `/api/usuarios/${ok8.j.id}/redefinir-senha`,
      { token: adm, corpo: { novaSenha: '1234' } });
    check('admin redefinir funcionário p/ senha 4 -> 400', redefCurta.status === 400);

    // ---- Persistência observável: só admin ----
    const persCaixa = await srv.req('GET', '/api/admin/persistencia', { token: caixa });
    check('persistência p/ CAIXA -> 403', persCaixa.status === 403);
    const pers = await srv.req('GET', '/api/admin/persistencia', { token: adm });
    check('persistência admin: caminho, gravável, WAL, backup ativo',
      pers.status === 200 && pers.j.banco.caminho === dbPath
      && pers.j.banco.diretorioGravavel === true
      && pers.j.banco.journalMode === 'wal'
      && pers.j.backupAutomatico.ativo === true
      && pers.j.backupAutomatico.copiaExternaConfigurada === true,
      JSON.stringify(pers.j).slice(0, 200));

    // ---- Backup automático: primeiro roda ~15s após subir;
    //      espera com teto e confere arquivo + cópia externa ----
    let backupOk = false;
    for (let i = 0; i < 60 && !backupOk; i++) {
      const arquivos = fs.readdirSync(dirBackup).filter(n => n.startsWith('nox-aurea-auto-'));
      const copias = fs.readdirSync(dirCopia).filter(n => n.startsWith('nox-aurea-auto-'));
      backupOk = arquivos.length >= 1 && copias.length >= 1;
      if (!backupOk) await new Promise(r => setTimeout(r, 500));
    }
    check('backup automático gerou arquivo + cópia externa', backupOk,
      fs.readdirSync(dirBackup).join(','));
    const pers2 = await srv.req('GET', '/api/admin/persistencia', { token: adm });
    check('persistência registra último backup sem erro',
      !!pers2.j.backupAutomatico.ultimoEm && !pers2.j.backupAutomatico.ultimoErro
      && !!pers2.j.backupAutomatico.ultimaCopiaExternaEm);

    // ---- Isolamento multiempresa ampliado ----
    const superH = { 'x-super-admin-token': SUPER };
    const provB = await srv.req('POST', '/api/super/estabelecimentos', { headers: superH, corpo: {
      nome: 'Bar B Seg', adminNome: 'Admin B', adminLogin: 'adminb', adminSenha: 'adminb123',
      trialDias: 14, aceiteTermos: true } });
    check('provisiona Bar B', provB.status === 201, provB.texto.slice(0, 100));
    const admB = await login('adminb', 'adminb123');
    // Dados no Bar A
    const prodA = (await srv.req('POST', '/api/produtos',
      { token: adm, corpo: { nome: 'Produto Secreto A', categoria: 'DOSE', precoCentavos: 9999, estoque: 7 } })).j;
    const cliA = (await srv.req('POST', '/api/clientes',
      { token: adm, corpo: { nome: 'Cliente Secreto A', telefone: '41999990000', limiteFiadoCentavos: 50000 } })).j;
    const cmdA = (await srv.req('POST', '/api/comandas',
      { token: caixa, corpo: { tipo: 'MESA', cliente: 'Mesa Secreta A' } })).j.numero;
    const garcomA = await login('garcomx', '12345678');
    const itemA = (await srv.req('POST', `/api/comandas/${cmdA}/itens`,
      { token: garcomA, corpo: { produtoId: prodA.id, qtd: 1 } })).j.itemId;

    const sondas = [
      ['GET', `/api/comandas/${cmdA}`, {}],
      ['POST', `/api/comandas/${cmdA}/fechar`, { corpo: { formaPagamento: 'PIX' } }],
      ['POST', `/api/comandas/${cmdA}/itens`, { corpo: { produtoId: prodA.id, qtd: 1 } }],
      ['POST', `/api/itens/${itemA}/cancelar`, { corpo: { motivo: 'x' } }],
      ['PUT', `/api/produtos/${prodA.id}`, { corpo: { nome: 'Hack', precoCentavos: 1 } }],
      ['POST', `/api/produtos/${prodA.id}/entrada`, { corpo: { qtd: 100 } }],
      ['GET', `/api/clientes/${cliA.id}/extrato`, {}],
      ['PUT', `/api/clientes/${cliA.id}`, { corpo: { nome: 'Hack' } }],
      ['POST', `/api/clientes/${cliA.id}/baixas`, { corpo: { forma: 'PIX', valorCentavos: 1 } }],
      ['GET', `/api/comandas/${cmdA}/recibo`, {}],
    ];
    let vazou = [];
    for (const [metodo, rota, extra] of sondas) {
      const r = await srv.req(metodo, rota, { token: admB, ...extra });
      if (r.status < 400 || r.texto.includes('Secreto') || r.texto.includes('Secreta'))
        vazou.push(`${metodo} ${rota} -> ${r.status}`);
    }
    check('isolamento: 10 sondas por ID do Bar B no Bar A bloqueadas', vazou.length === 0, vazou.join('; '));
    const listasB = [
      await srv.req('GET', '/api/produtos', { token: admB }),
      await srv.req('GET', '/api/clientes', { token: admB }),
      await srv.req('GET', '/api/comandas', { token: admB }),
      await srv.req('GET', '/api/usuarios', { token: admB }),
      await srv.req('GET', '/api/export/comandas.csv', { token: admB }),
      await srv.req('GET', '/api/export/produtos.csv', { token: admB }),
      await srv.req('GET', '/api/export/fiado.csv', { token: admB }),
      await srv.req('GET', '/api/export/funcionarios.csv', { token: admB }),
      await srv.req('GET', '/api/backup', { token: admB }),
      await srv.req('GET', '/api/estabelecimento/exportacao', { token: admB }),
      await srv.req('GET', '/api/relatorios', { token: admB }),
      await srv.req('GET', '/api/auditoria', { token: admB }),
    ];
    check('isolamento: listas/CSV/backup/exportação do B sem dados do A',
      listasB.every(r => !r.texto.includes('Secreto') && !r.texto.includes('Secreta')
        && !r.texto.includes('garcomx') && !r.texto.includes('41999990000')));
    // Demo não enxerga bar real e vice-versa
    const demo = await srv.req('POST', '/api/demo', { corpo: {} });
    if (demo.status === 200 || demo.status === 201) {
      const tokenDemo = demo.j.token || demo.j.sessao?.token;
      if (tokenDemo) {
        const sondasDemo = await srv.req('GET', `/api/comandas/${cmdA}`, { token: tokenDemo });
        const prodDemo = await srv.req('GET', '/api/produtos', { token: tokenDemo });
        check('isolamento: demo não vê comanda/produto do bar real',
          sondasDemo.status >= 400 && !prodDemo.texto.includes('Produto Secreto A'));
      } else check('isolamento: demo não vê comanda/produto do bar real', false, 'sem token demo: ' + demo.texto.slice(0, 120));
    } else {
      check('isolamento: demo não vê comanda/produto do bar real', false, 'demo status ' + demo.status);
    }

    // ---- Super-admin sob abuso paralelo ----
    const rsSuper = await Promise.all(Array.from({ length: 25 }, () =>
      srv.req('GET', '/api/super/estabelecimentos', { headers: { 'x-super-admin-token': 'errado-errado-errado' } })));
    check('super-admin token errado em paralelo: 401/429, nunca 200',
      rsSuper.every(r => r.status === 401 || r.status === 429)
      && rsSuper.some(r => r.status === 429), rsSuper.map(r => r.status).join(','));

    // ---- Abuso de login em paralelo + XFF forjado ----
    // Logins inexistentes variados (não trava conta real). Sem
    // trust proxy, X-Forwarded-For diferente a cada pedido NÃO
    // pode resetar o throttle: o IP real é o mesmo.
    const rsLogin = await Promise.all(Array.from({ length: 40 }, (_, i) =>
      srv.req('POST', '/api/login', {
        corpo: { login: `inexistente${i}`, senha: 'errada123' },
        headers: { 'x-forwarded-for': `203.0.113.${i}` },
      })));
    check('40 logins errados paralelos c/ XFF forjado: throttle 429 aparece',
      rsLogin.some(r => r.status === 429) && rsLogin.every(r => r.status === 401 || r.status === 429),
      rsLogin.map(r => r.status).join(','));
    const depois = await srv.req('POST', '/api/login', { corpo: { login: 'admin', senha: 'admin12345' } });
    check('throttle por IP ativo mesmo p/ senha certa (429)', depois.status === 429, String(depois.status));

    // ---- Restart do processo: throttle PERSISTE (v3.1.1) ----
    await srv.parar(false);
    const srv2 = await subir({ dbPath, envExtra: { SUPER_ADMIN_TOKEN: SUPER } });
    try {
      const aposRestart = await srv2.req('POST', '/api/login', { corpo: { login: 'admin', senha: 'admin12345' } });
      check('após restart, throttle de login continua (persistido no banco)',
        aposRestart.status === 429, String(aposRestart.status));
      const health = await srv2.req('GET', '/api/health');
      check('servidor reiniciado saudável v3.3.1', health.j.ok === true && health.j.versao === '3.3.1');
    } finally {
      await srv2.parar(true);
    }
  } catch (e) {
    try { await srv.parar(true); } catch {}
    throw e;
  } finally {
    fs.rmSync(dirBackup, { recursive: true, force: true });
    fs.rmSync(dirCopia, { recursive: true, force: true });
  }
  console.log(`\nSegurança: ${total - falhas}/${total} checks verdes.`);
  if (falhas) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
