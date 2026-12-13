// NOX AUREA v3.2.0 — suíte de CONCORRÊNCIA (pedido da revisão
// externa): lançamentos/fechamentos simultâneos, idempotência em
// paralelo, estoque sob pressão, transferência/junção concorrentes,
// repetição de pagamento/cancelamento (resposta perdida) e
// restauração de backup com operação em andamento.
// As asserções são de INVARIANTE (estado final único, soma exata,
// estoque nunca negativo), não de timing: as requisições partem
// juntas via Promise.all e qualquer ordem de chegada é aceita.
// Servidor temporário com DB_PATH próprio; banco real intocado.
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
async function subir(envExtra = {}) {
  const porta = await portaLivre();
  const dbPath = path.join(os.tmpdir(), `nox-concorrencia-${porta}.db`);
  const env = { ...process.env, PORT: String(porta), DB_PATH: dbPath, ...envExtra };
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
  return { base, req, dbPath, parar: () => { proc.kill(); for (const suf of ['', '-wal', '-shm']) try { fs.unlinkSync(dbPath + suf); } catch {} }, log: () => log };
}

(async () => {
  const srv = await subir();
  try {
    const setup = await srv.req('POST', '/api/setup', { corpo: {
      nomeBar: 'Bar Concorrência', nome: 'Dono', login: 'admin', senha: 'admin12345', aceiteTermos: true,
      usuariosPadrao: [
        { nome: 'Portaria', login: 'portaria', senha: 'port1234', perfil: 'PORTARIA' },
        { nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' },
        { nome: 'Garçom', login: 'garcom', senha: 'garcom123', perfil: 'GARCOM' },
      ] } });
    check('setup 201', setup.status === 201, setup.texto.slice(0, 120));
    const login = async (l, s) => (await srv.req('POST', '/api/login', { corpo: { login: l, senha: s } })).j.token;
    const adm = await login('admin', 'admin12345');
    const caixa = await login('caixa', 'caixa123');
    const portaria = await login('portaria', 'port1234');
    const garcom = await login('garcom', 'garcom123');
    const abrir = async () => (await srv.req('POST', '/api/comandas',
      { token: portaria, corpo: { tipo: 'MESA', cliente: 'Mesa concorrência' } })).j.numero;
    const produto = async (nome, estoque, precoCentavos = 1000) =>
      (await srv.req('POST', '/api/produtos', { token: adm,
        corpo: { nome, categoria: 'DOSE', precoCentavos, estoque } })).j;
    const estoqueDe = async (id) =>
      (await srv.req('GET', '/api/produtos', { token: adm })).j.find(p => p.id === id).estoque;
    const comanda = async (num) =>
      (await srv.req('GET', `/api/comandas/${num}`, { token: caixa })).j;

    // 1) Lançamentos simultâneos na MESMA comanda: todos entram,
    //    subtotal exato, estoque baixa exata.
    const p1 = await produto('Conc Mesma', 100);
    const c1 = await abrir();
    const N = 20;
    const rs1 = await Promise.all(Array.from({ length: N }, (_, i) =>
      srv.req('POST', `/api/comandas/${c1}/itens`,
        { token: garcom, corpo: { produtoId: p1.id, qtd: 1, chaveIdempotencia: `conc-mesma-${i}` } })));
    check('20 lançamentos simultâneos mesma comanda: todos 201',
      rs1.every(r => r.status === 201), rs1.map(r => r.status).join(','));
    const cmd1 = await comanda(c1);
    check('subtotal exato após concorrência (20 x R$10)',
      cmd1.subtotalCentavos === N * 1000, `subtotal=${cmd1.subtotalCentavos}`);
    check('estoque baixou exato (100 -> 80)', (await estoqueDe(p1.id)) === 80);

    // 2) Lançamentos simultâneos em comandas DISTINTAS.
    const comandas2 = await Promise.all(Array.from({ length: 10 }, abrir));
    const rs2 = await Promise.all(comandas2.map((num, i) =>
      srv.req('POST', `/api/comandas/${num}/itens`,
        { token: garcom, corpo: { produtoId: p1.id, qtd: 2, chaveIdempotencia: `conc-dist-${i}` } })));
    check('10 comandas distintas em paralelo: todos 201', rs2.every(r => r.status === 201));
    check('estoque após distintas (80 -> 60)', (await estoqueDe(p1.id)) === 60);

    // 3) Mesma chave de idempotência em paralelo: UM item só.
    const c3 = await abrir();
    const rs3 = await Promise.all(Array.from({ length: 8 }, () =>
      srv.req('POST', `/api/comandas/${c3}/itens`,
        { token: garcom, corpo: { produtoId: p1.id, qtd: 1, chaveIdempotencia: 'conc-mesma-chave' } })));
    const cmd3 = await comanda(c3);
    check('8 envios mesma chave: 1 item, respostas 201/200 duplicado',
      cmd3.itens.filter(i => i.status === 'ATIVO').length === 1
      && rs3.filter(r => r.status === 201).length === 1
      && rs3.every(r => r.status === 201 || (r.status === 200 && r.j.duplicado)),
      rs3.map(r => r.status).join(','));
    check('estoque baixou 1 só na chave repetida (60 -> 59)', (await estoqueDe(p1.id)) === 59);

    // 4) Estoque sob pressão: 30 pedidos p/ 10 unidades — nunca
    //    negativo, exatamente 10 vencem.
    const p4 = await produto('Conc Escasso', 10);
    const c4 = await abrir();
    const rs4 = await Promise.all(Array.from({ length: 30 }, (_, i) =>
      srv.req('POST', `/api/comandas/${c4}/itens`,
        { token: garcom, corpo: { produtoId: p4.id, qtd: 1, chaveIdempotencia: `conc-escasso-${i}` } })));
    check('estoque escasso: exatamente 10 de 30 vencem',
      rs4.filter(r => r.status === 201).length === 10
      && rs4.filter(r => r.status === 400).length === 20,
      rs4.map(r => r.status).join(','));
    check('estoque final 0, nunca negativo', (await estoqueDe(p4.id)) === 0);

    // 5) Fechamentos simultâneos da mesma comanda: só um vence,
    //    pagamento gravado uma vez, total exato.
    const c5 = await abrir();
    await srv.req('POST', `/api/comandas/${c5}/itens`, { token: garcom, corpo: { produtoId: p1.id, qtd: 2 } });
    const rs5 = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      srv.req('POST', `/api/comandas/${c5}/fechar`,
        { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: `conc-fechar-${i}` } })));
    const cmd5 = await comanda(c5);
    check('6 fechamentos simultâneos: exatamente 1 vence',
      rs5.filter(r => r.status === 200).length === 1, rs5.map(r => r.status).join(','));
    check('comanda fechada 1x, total 2200 (2000+10%), 1 pagamento',
      cmd5.status === 'FECHADA' && cmd5.totalFinalCentavos === 2200
      && (cmd5.pagamentos || []).length === 1,
      JSON.stringify({ t: cmd5.totalFinalCentavos, pg: (cmd5.pagamentos || []).length }));

    // 6) Lançamento vs fechamento simultâneos: ou o item entra e
    //    é cobrado, ou é recusado — nunca item ativo fora do total
    //    nem total sem o item cobrado a mais.
    let invariante6 = true, detalhe6 = '';
    for (let rodada = 0; rodada < 10; rodada++) {
      const c = await abrir();
      await srv.req('POST', `/api/comandas/${c}/itens`, { token: garcom, corpo: { produtoId: p1.id, qtd: 1 } });
      const [lanc, fech] = await Promise.all([
        srv.req('POST', `/api/comandas/${c}/itens`,
          { token: garcom, corpo: { produtoId: p1.id, qtd: 1, chaveIdempotencia: `conc-vs-${rodada}` } }),
        srv.req('POST', `/api/comandas/${c}/fechar`,
          { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: `conc-vs-f-${rodada}` } }),
      ]);
      const cmd = await comanda(c);
      const ativos = cmd.itens.filter(i => i.status === 'ATIVO')
        .reduce((s, i) => s + i.qtd * i.precoUnitCentavos, 0);
      // total = subtotal ativo + 10% (arredondado como o servidor faz:
      // confere pela soma dos pagamentos)
      const pago = (cmd.pagamentos || []).reduce((s, pg) => s + pg.valorCentavos, 0);
      const ok = cmd.status === 'FECHADA' && fech.status === 200
        && pago === cmd.totalFinalCentavos
        && ((lanc.status === 201 && ativos === 2000 && cmd.totalFinalCentavos === 2200)
          || (lanc.status === 409 && ativos === 1000 && cmd.totalFinalCentavos === 1100));
      if (!ok) { invariante6 = false; detalhe6 = `rodada ${rodada}: lanc=${lanc.status} ativos=${ativos} total=${cmd.totalFinalCentavos} pago=${pago}`; break; }
    }
    check('lançamento x fechamento (10 rodadas): invariante sempre', invariante6, detalhe6);

    // 7) Transferências concorrentes do mesmo item: quantidade
    //    total preservada, sem duplicar nem sumir.
    const p7 = await produto('Conc Transf', 50);
    const c7a = await abrir(), c7b = await abrir(), c7c = await abrir();
    const item7 = (await srv.req('POST', `/api/comandas/${c7a}/itens`,
      { token: garcom, corpo: { produtoId: p7.id, qtd: 10 } })).j.itemId;
    const rs7 = await Promise.all([
      srv.req('POST', `/api/comandas/${c7a}/transferir`, { token: caixa, corpo: { itemId: item7, destinoNumero: c7b, qtd: 6 } }),
      srv.req('POST', `/api/comandas/${c7a}/transferir`, { token: caixa, corpo: { itemId: item7, destinoNumero: c7c, qtd: 6 } }),
    ]);
    const somaAtiva = async (num) => (await comanda(num)).itens
      .filter(i => i.status === 'ATIVO' && i.produto_id === p7.id)
      .reduce((s, i) => s + i.qtd, 0);
    const total7 = (await somaAtiva(c7a)) + (await somaAtiva(c7b)) + (await somaAtiva(c7c));
    check('transferências concorrentes 6+6 de 10: total ativo = 10',
      total7 === 10 && rs7.filter(r => r.status === 200).length >= 1,
      `total=${total7} status=${rs7.map(r => r.status).join(',')}`);

    // 8) Junções concorrentes p/ destinos distintos: itens vão
    //    para UM destino só, origem fecha uma vez.
    const c8 = await abrir(), c8b = await abrir(), c8c = await abrir();
    await srv.req('POST', `/api/comandas/${c8}/itens`, { token: garcom, corpo: { produtoId: p1.id, qtd: 3 } });
    const rs8 = await Promise.all([
      srv.req('POST', `/api/comandas/${c8}/juntar`, { token: caixa, corpo: { destinoNumero: c8b } }),
      srv.req('POST', `/api/comandas/${c8}/juntar`, { token: caixa, corpo: { destinoNumero: c8c } }),
    ]);
    const qtdEm = async (num) => (await comanda(num)).itens
      .filter(i => i.status === 'ATIVO').reduce((s, i) => s + i.qtd, 0);
    const [q8, q8b, q8c] = [await qtdEm(c8), await qtdEm(c8b), await qtdEm(c8c)];
    check('junções concorrentes: 3 itens em um destino só, origem vazia',
      rs8.filter(r => r.status === 200).length === 1 && q8 === 0 && q8b + q8c === 3,
      `status=${rs8.map(r => r.status).join(',')} q=${q8}/${q8b}/${q8c}`);

    // 9) Resposta perdida no pagamento (internet caiu): repetir a
    //    MESMA confirmação (mesma chave) não cobra de novo.
    const c9 = await abrir();
    await srv.req('POST', `/api/comandas/${c9}/itens`, { token: garcom, corpo: { produtoId: p1.id, qtd: 1 } });
    const f9a = await srv.req('POST', `/api/comandas/${c9}/fechar`,
      { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: 'conc-retry-fechar' } });
    const f9b = await srv.req('POST', `/api/comandas/${c9}/fechar`,
      { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: 'conc-retry-fechar' } });
    const cmd9 = await comanda(c9);
    check('retry de fechamento mesma chave: duplicado, 1 pagamento, mesmo total',
      f9a.status === 200 && f9b.status === 200 && f9b.j.duplicado === true
      && f9b.j.totalGeralCentavos === f9a.j.totalGeralCentavos
      && (cmd9.pagamentos || []).length === 1);
    const f9c = await srv.req('POST', `/api/comandas/${c9}/fechar`,
      { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: 'conc-outra-chave' } });
    check('fechar de novo com outra chave: recusado, sem novo pagamento',
      f9c.status === 404 && ((await comanda(c9)).pagamentos || []).length === 1);

    // 10) Retry de pagamento parcial mesma chave + repetição sem
    //     chave: item pago uma vez só.
    const c10 = await abrir();
    const i10a = (await srv.req('POST', `/api/comandas/${c10}/itens`,
      { token: garcom, corpo: { produtoId: p1.id, qtd: 1 } })).j.itemId;
    const i10b = (await srv.req('POST', `/api/comandas/${c10}/itens`,
      { token: garcom, corpo: { produtoId: p1.id, qtd: 1 } })).j.itemId;
    const pp = { itemIds: [i10a], formaPagamento: 'PIX', chaveIdempotencia: 'conc-retry-parcial' };
    const p10a = await srv.req('POST', `/api/comandas/${c10}/pagamento-parcial`, { token: caixa, corpo: pp });
    const p10b = await srv.req('POST', `/api/comandas/${c10}/pagamento-parcial`, { token: caixa, corpo: pp });
    const p10c = await srv.req('POST', `/api/comandas/${c10}/pagamento-parcial`,
      { token: caixa, corpo: { itemIds: [i10a], formaPagamento: 'PIX' } });
    const cmd10 = await comanda(c10);
    check('retry parcial mesma chave: duplicado; sem chave: recusado; 1 pagamento',
      p10a.status === 201 && p10b.status === 200 && p10b.j.duplicado === true
      && p10c.status === 400 && (cmd10.pagamentos || []).length === 1
      && cmd10.valorPagoParcialCentavos === 1100,
      `${p10a.status}/${p10b.status}/${p10c.status} pago=${cmd10.valorPagoParcialCentavos}`);
    const f10 = await srv.req('POST', `/api/comandas/${c10}/fechar`,
      { token: caixa, corpo: { formaPagamento: 'PIX', chaveIdempotencia: 'conc-fecha10' } });
    check('fechamento após parcial cobra só o restante (total geral 2200)',
      f10.status === 200 && f10.j.totalCentavos === 1100 && f10.j.totalGeralCentavos === 2200,
      JSON.stringify({ t: f10.j.totalCentavos, g: f10.j.totalGeralCentavos }));
    void i10b;

    // 11) Cancelamento repetido/concorrente: estoque devolvido 1x.
    const p11 = await produto('Conc Cancela', 5);
    const c11 = await abrir();
    const i11 = (await srv.req('POST', `/api/comandas/${c11}/itens`,
      { token: garcom, corpo: { produtoId: p11.id, qtd: 2 } })).j.itemId;
    const rs11 = await Promise.all(Array.from({ length: 5 }, () =>
      srv.req('POST', `/api/itens/${i11}/cancelar`, { token: caixa, corpo: { motivo: 'teste concorrência' } })));
    check('5 cancelamentos simultâneos: 1 vence, estoque volta 1x (5)',
      rs11.filter(r => r.status === 200).length === 1 && (await estoqueDe(p11.id)) === 5,
      rs11.map(r => r.status).join(','));
    const hist11 = (await srv.req('GET', '/api/historico', { token: caixa })).j;
    check('cancelamento repetido: auditoria registra o efeito 1x só',
      hist11.filter(h => h.texto.includes(`Item #${i11} `) && h.texto.includes('CANCELADO')).length === 1);

    // 12) Restauração de backup com operação em andamento:
    //     lançamentos durante o restore ou entram antes (e somem
    //     com a restauração, que é o comportamento documentado) ou
    //     depois — nunca corrompem nem geram 500; estado final é
    //     consistente e o servidor segue operando.
    const backup = (await srv.req('GET', '/api/backup', { token: adm })).j;
    const c12 = await abrir();
    const ops = await Promise.all([
      srv.req('POST', '/api/restore', { token: adm, corpo: backup }),
      ...Array.from({ length: 10 }, (_, i) =>
        srv.req('POST', `/api/comandas/${c12}/itens`,
          { token: garcom, corpo: { produtoId: p1.id, qtd: 1, chaveIdempotencia: `conc-restore-${i}` } })),
    ]);
    check('restore + 10 lançamentos simultâneos: sem 500',
      ops.every(r => r.status < 500), ops.map(r => r.status).join(','));
    const health12 = await srv.req('GET', '/api/health');
    const prod12 = await srv.req('GET', '/api/produtos', { token: adm });
    check('após restore concorrente: health ok e catálogo íntegro',
      health12.j.ok === true && prod12.status === 200 && prod12.j.length >= 52);
    // Restore derruba as outras sessões (só a do admin que restaurou
    // sobrevive) — comportamento esperado; reloga e opera normal.
    const portaria2 = await login('portaria', 'port1234');
    const garcom2 = await login('garcom', 'garcom123');
    const c12b = (await srv.req('POST', '/api/comandas',
      { token: portaria2, corpo: { tipo: 'MESA', cliente: 'Pós-restore' } })).j.numero;
    const l12 = await srv.req('POST', `/api/comandas/${c12b}/itens`,
      { token: garcom2, corpo: { produtoId: p1.id, qtd: 1 } });
    check('operação normal após restore concorrente', l12.status === 201, l12.texto.slice(0, 100));
  } finally {
    srv.parar();
  }
  console.log(`\nConcorrência: ${total - falhas}/${total} checks verdes.`);
  if (falhas) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
