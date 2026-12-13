// Teste da FASE 2 (v1.2.0 — operação de bar) do NOX AUREA standalone.
// Sobe servidores próprios com bancos TEMPORÁRIOS:
//  1) cópia do banco real (se existir) — migração p/ centavos sem
//     tocar no original (hash conferido antes/depois);
//  2) banco antigo sintético em reais (23.50, 91.85) — migração;
//  3) cenário completo: config, divisão, pagamento misto/parcial,
//     fiado, margem, inventário, dashboard, CSV, cardápio, auditoria,
//     backup/restore (v2 e v1) e impressão (CSS/rotas via HTTP).
// Uso: node test-fase2.js   (não precisa de servidor ligado)
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

let falhas = 0;
let total = 0;
function check(nome, cond, extra = '') {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
const sha256 = (arquivo) => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex');

async function portaLivre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}
async function subirServidor(dbPath) {
  const porta = await portaLivre();
  const base = `http://127.0.0.1:${porta}`;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(porta), DB_PATH: dbPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', d => { log += d; });
  proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) return { base, proc, log: () => log }; }
    catch { await dormir(200); }
  }
  proc.kill('SIGKILL');
  throw new Error('Servidor de teste não subiu.\n' + log);
}
async function pararServidor(srv) {
  srv.proc.kill('SIGTERM');
  await dormir(300);
  try { srv.proc.kill('SIGKILL'); } catch { /* já morreu */ }
}
function clienteHttp(base) {
  async function req(p, token, body, method = 'POST') {
    const r = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const texto = await r.text();
    let j = {};
    try { j = JSON.parse(texto); } catch { /* CSV/HTML */ }
    return { status: r.status, j, texto, headers: r.headers };
  }
  req.login = async (login, senha) => (await req('/api/login', null, { login, senha })).j.token;
  return req;
}

(async () => {
  const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-fase2-'));
  const servidores = [];
  try {
    // ============ 1) Migração em CÓPIA do banco real ============
    const bancoReal = path.join(__dirname, 'data', 'nox-aurea.db');
    if (fs.existsSync(bancoReal)) {
      const hashAntes = sha256(bancoReal);
      const copia = path.join(dirTmp, 'copia-real.db');
      fs.copyFileSync(bancoReal, copia);
      const srv = await subirServidor(copia); servidores.push(srv);
      const req = clienteHttp(srv.base);
      const health = await req('/api/health', null, null, 'GET');
      check('cópia do banco real: servidor sobe na v3.2.0', health.j.versao === '3.2.0', JSON.stringify(health.j));
      await req('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
      const admin = await req.login('admin', 'admin123');
      const prod = await req('/api/produtos', admin, null, 'GET');
      const heiniken = prod.j.find(p => p.nome === 'Heiniken' && p.categoria === 'CERVEJA');
      check('cópia do banco real: 52 produtos migrados', prod.j.length === 52, `qtd=${prod.j.length}`);
      check('cópia do banco real: Heiniken 23,50 vira 2350 centavos, sem campo em reais',
        heiniken.precoCentavos === 2350 && !('preco' in heiniken), JSON.stringify(heiniken));
      const dbCopia = new Database(copia, { readonly: true });
      const colsProd = dbCopia.prepare('PRAGMA table_info(produtos)').all().map(c => c.name);
      const contagens = {
        produtos: dbCopia.prepare('SELECT count(*) c FROM produtos').get().c,
        comandas: dbCopia.prepare('SELECT count(*) c FROM comandas').get().c,
      };
      dbCopia.close();
      check('cópia migrada: coluna antiga preco removida, precoCentavos existe',
        !colsProd.includes('preco') && colsProd.includes('precoCentavos'), colsProd.join(','));
      check('cópia migrada: contagens preservadas (52 produtos, 0 comandas)',
        contagens.produtos === 52 && contagens.comandas === 0, JSON.stringify(contagens));
      await pararServidor(srv); servidores.pop();
      check('banco real INTOCADO pela migração da cópia (hash igual)', sha256(bancoReal) === hashAntes);
    } else {
      console.log('SKIP  cópia do banco real (data/nox-aurea.db não existe neste ambiente)');
    }

    // ============ 2) Migração de banco antigo em reais ============
    const dbAntigo = path.join(dirTmp, 'antigo.db');
    {
      const db = new Database(dbAntigo);
      db.exec(`
        CREATE TABLE produtos (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, categoria TEXT,
          preco REAL, estoque INTEGER, estoqueMinimo INTEGER, ativo INTEGER, opcoes TEXT);
        CREATE TABLE comandas (numero INTEGER PRIMARY KEY, tipo TEXT, cliente TEXT, responsavel TEXT,
          obs TEXT, abertura TEXT, fechamento TEXT, status TEXT, desconto REAL, formaPagamento TEXT, totalFinal REAL);
        CREATE TABLE itens (id INTEGER PRIMARY KEY, comanda_numero INTEGER, produto_id INTEGER,
          qtd INTEGER, precoUnit REAL, obs TEXT, status TEXT, lancadoPor TEXT, hora TEXT);
        CREATE TABLE historico (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT, texto TEXT);
        CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT);
        CREATE TABLE usuarios (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, login TEXT UNIQUE NOT NULL,
          senhaHash TEXT NOT NULL, salt TEXT NOT NULL, perfil TEXT NOT NULL, ativo INTEGER, taxaComissao REAL,
          tentativas INTEGER NOT NULL DEFAULT 0, bloqueado INTEGER NOT NULL DEFAULT 0,
          trocarSenha INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT);
        CREATE TABLE sessoes (token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, criado_em TEXT NOT NULL);
        INSERT INTO config VALUES ('catalogoVersao','2'), ('taxaComissao','6.0'), ('totalCaixa','91.85');
        INSERT INTO produtos VALUES (1,'Heiniken','CERVEJA',23.50,90,24,1,NULL);
        INSERT INTO produtos VALUES (2,'Gin','COQUETEL TROPICAL',80,49,10,1,'["Tônica"]');
        INSERT INTO comandas VALUES (1,'MESA','Mesa 5','portaria','','2026-12-01 20:00:00','2026-12-01 22:00:00','FECHADA',0,'PIX',91.85);
        INSERT INTO itens VALUES (1,1,1,1,23.50,'','ATIVO','garcom','2026-12-01 20:10:00');
        INSERT INTO itens VALUES (2,1,2,1,60,'Opção: Morango','ATIVO','garcom','2026-12-01 20:12:00');
      `);
      db.close();
    }
    {
      const srv = await subirServidor(dbAntigo); servidores.push(srv);
      const req = clienteHttp(srv.base);
      await req('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
      const admin = await req.login('admin', 'admin123');
      const prod = await req('/api/produtos', admin, null, 'GET');
      check('migração antiga: 23.50 -> 2350 e 80 -> 8000 centavos',
        prod.j.find(p => p.id === 1).precoCentavos === 2350 && prod.j.find(p => p.id === 2).precoCentavos === 8000);
      const cmd = await req('/api/comandas/1', admin, null, 'GET');
      check('migração antiga: totalFinal 91.85 -> 9185 centavos (total preservado)',
        cmd.j.totalFinalCentavos === 9185, `totalFinalCentavos=${cmd.j.totalFinalCentavos}`);
      check('migração antiga: itens 23.50/60 -> 2350/6000, subtotal 8350',
        cmd.j.subtotalCentavos === 8350 && cmd.j.itens[0].precoUnitCentavos === 2350);
      const caixa = await req('/api/caixa', admin, null, 'GET');
      check('migração antiga: totalCaixa 91.85 -> totalCaixaCentavos 9185',
        caixa.j.totalCaixaCentavos === 9185, JSON.stringify(caixa.j));
      await pararServidor(srv); servidores.pop();
      // Idempotente: subir de novo não muda nada.
      const srv2 = await subirServidor(dbAntigo); servidores.push(srv2);
      const req2 = clienteHttp(srv2.base);
      const admin2 = await req2.login('admin', 'admin123');
      const prod2 = await req2('/api/produtos', admin2, null, 'GET');
      check('migração idempotente: segunda subida mantém 2350 centavos',
        prod2.j.find(p => p.id === 1).precoCentavos === 2350);
      await pararServidor(srv2); servidores.pop();
    }

    // ============ 3) Cenário completo ============
    const dbMain = path.join(dirTmp, 'main.db');
    const srv = await subirServidor(dbMain); servidores.push(srv);
    const req = clienteHttp(srv.base);
    await req('/api/setup', null, { nome: 'Admin', login: 'admin', senha: 'admin123', aceiteTermos: true });
    const admin = await req.login('admin', 'admin123');
    await req('/api/usuarios', admin, { nome: 'Garcom', login: 'garcom', senha: 'garcom123', perfil: 'GARCOM' });
    await req('/api/usuarios', admin, { nome: 'Caixa', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' });
    await req('/api/usuarios', admin, { nome: 'Portaria', login: 'portaria', senha: 'portaria123', perfil: 'PORTARIA' });
    let garcom = await req.login('garcom', 'garcom123'); // let: restore apaga as outras sessões
    let caixa = await req.login('caixa', 'caixa123'); // let: restore apaga as outras sessões, reloga
    const portaria = await req.login('portaria', 'portaria123');

    // ---- Configurações da casa ----
    const cfgGarcom = await req('/api/configuracoes', garcom, null, 'GET');
    check('config: garçom ler configurações -> 403', cfgGarcom.status === 403);
    const cfgCaixa = await req('/api/configuracoes', caixa, { nomeBar: 'X' }, 'PUT');
    check('config: caixa editar configurações -> 403', cfgCaixa.status === 403);
    const cfg0 = await req('/api/configuracoes', admin, null, 'GET');
    check('config: defaults taxa 10% e comissão 6%',
      cfg0.j.taxaServicoPadraoPercentual === 10 && cfg0.j.comissaoPadraoPercentual === 6, JSON.stringify(cfg0.j));
    await req('/api/configuracoes', admin, {
      nomeBar: 'Bar Teste', textoRecibo: 'Volte sempre!', comissaoPadraoPercentual: 7,
    }, 'PUT');
    const garcom2 = await req('/api/usuarios', admin, { nome: 'Garcom2', login: 'garcom2', senha: 'garcom123', perfil: 'GARCOM' });
    check('config: comissão padrão 7% usada ao criar usuário sem taxa', garcom2.j.taxaComissao === 7, JSON.stringify(garcom2.j));
    await req('/api/configuracoes', admin, { comissaoPadraoPercentual: 6 }, 'PUT');

    // ---- Custo/margem (só admin vê) ----
    const prod0 = await req('/api/produtos', admin, null, 'GET');
    const porNomeCat = (n, c) => prod0.j.find(p => p.nome === n && p.categoria === c);
    const heiniken = porNomeCat('Heiniken', 'CERVEJA');
    const caipira = porNomeCat('Caipira', 'COQUETEL TROPICAL');
    const heinikita = porNomeCat('Heinikita', 'COQUETEL BRASIL');
    const coca = porNomeCat('Coca', 'SEM ALCOOL');
    const citrus = porNomeCat('Citrus', 'SEM ALCOOL');
    const comCusto = await req(`/api/produtos/${heiniken.id}`, admin, { precoCustoCentavos: 1000 }, 'PUT');
    check('margem: Heiniken custo 1000, margem 1350 centavos (57,45%)',
      comCusto.j.margemCentavos === 1350 && comCusto.j.margemPercentual === 57.45, JSON.stringify(comCusto.j));
    const prodGarcom = await req('/api/produtos', garcom, null, 'GET');
    check('margem: garçom NÃO recebe custo/margem na lista de produtos',
      prodGarcom.j.every(p => !('precoCustoCentavos' in p) && !('margemCentavos' in p)));

    // ---- Clientes ----
    check('clientes: garçom criar cliente -> 403',
      (await req('/api/clientes', garcom, { nome: 'X', limiteFiadoCentavos: 1000 })).status === 403);
    check('clientes: portaria listar clientes -> 403',
      (await req('/api/clientes', portaria, null, 'GET')).status === 403);
    const ze = (await req('/api/clientes', caixa, { nome: 'Zé', telefone: '41999990000', limiteFiadoCentavos: 20000 })).j;
    const maria = (await req('/api/clientes', caixa, { nome: 'Maria', limiteFiadoCentavos: 5000 })).j;
    check('clientes: caixa cadastra Zé (limite 20000) e Maria (limite 5000)',
      ze.id > 0 && maria.limiteFiadoCentavos === 5000 && maria.saldoFiadoCentavos === 0);

    const abrir = async (quem, cliente) => (await req('/api/comandas', quem, { tipo: 'MESA', cliente })).j.numero;
    const lancar = (num, produtoId, qtd = 1, opcao) =>
      req(`/api/comandas/${num}/itens`, garcom, { produtoId, qtd, ...(opcao ? { opcao } : {}) });

    // ---- Comanda A: divisão, parcial, misto ----
    const a = await abrir(portaria, 'Mesa A');
    await lancar(a, heiniken.id, 2);
    const lCaip = await lancar(a, caipira.id, 1, 'Morango');
    check('A: subtotal 10700 centavos (2x2350 + 6000)', lCaip.j.comanda.subtotalCentavos === 10700);
    const itemHeinikenA = lCaip.j.comanda.itens.find(i => i.produto_id === heiniken.id);
    const div = await req(`/api/comandas/${a}/divisao`, caixa, { pessoas: 3 });
    check('divisão igual: total 11770 ÷ 3 = [3924,3923,3923] com resto tratado',
      div.j.totalCentavos === 11770 && JSON.stringify(div.j.valoresPorPessoaCentavos) === '[3924,3923,3923]',
      JSON.stringify(div.j));
    check('divisão: garçom -> 403', (await req(`/api/comandas/${a}/divisao`, garcom, { pessoas: 2 })).status === 403);
    const divItens = await req(`/api/comandas/${a}/divisao-itens`, caixa, { itemIds: [itemHeinikenA.id] });
    check('divisão por itens: subtotal 4700 + taxa proporcional 470 = 5170',
      divItens.j.subtotalCentavos === 4700 && divItens.j.taxaServicoCentavos === 470 && divItens.j.totalCentavos === 5170);
    const parcial = await req(`/api/comandas/${a}/pagamento-parcial`, caixa,
      { itemIds: [itemHeinikenA.id], formaPagamento: 'PIX' });
    check('pagamento parcial da seleção registrado (5170), restante 6000',
      parcial.status === 201 && parcial.j.totalCentavos === 5170 &&
      parcial.j.comanda.subtotalRestanteCentavos === 6000 && parcial.j.comanda.valorPagoParcialCentavos === 5170,
      JSON.stringify(parcial.j));
    const parcialDeNovo = await req(`/api/comandas/${a}/pagamento-parcial`, caixa,
      { itemIds: [itemHeinikenA.id], formaPagamento: 'PIX' });
    check('pagamento parcial de item já pago -> 400', parcialDeNovo.status === 400);
    const mistoErrado = await req(`/api/comandas/${a}/fechar`, caixa, {
      parcelas: [{ forma: 'PIX', valorCentavos: 6000 }, { forma: 'DINHEIRO', valorCentavos: 500 }],
    });
    check('misto: soma 6500 < total 6600 -> 400', mistoErrado.status === 400, mistoErrado.j.erro);
    const mistoExcessoPix = await req(`/api/comandas/${a}/fechar`, caixa, {
      parcelas: [{ forma: 'PIX', valorCentavos: 7000 }],
    });
    check('misto: PIX acima do total -> 400 (só dinheiro excede)', mistoExcessoPix.status === 400);
    const fechaA = await req(`/api/comandas/${a}/fechar`, caixa, {
      parcelas: [
        { forma: 'PIX', valorCentavos: 3600 },
        { forma: 'DINHEIRO', valorCentavos: 3000, recebidoCentavos: 5000 },
      ],
    });
    check('misto certo: fecha, troco 2000, total geral 11770, forma MISTO',
      fechaA.status === 200 && fechaA.j.trocoCentavos === 2000 &&
      fechaA.j.totalGeralCentavos === 11770 && fechaA.j.forma === 'MISTO', JSON.stringify(fechaA.j));
    check('misto: 3 parcelas registradas (parcial + 2 do fechamento)',
      fechaA.j.comanda.pagamentos.length === 3 &&
      fechaA.j.comanda.pagamentos.reduce((s, p) => s + p.valorCentavos, 0) === 11770);

    // Recibo e ticket
    const recibo = await req(`/api/comandas/${a}/recibo`, caixa, null, 'GET');
    check('recibo: nome do bar da config, total 11770, parcelas e texto do recibo',
      recibo.j.nomeBar === 'Bar Teste' && recibo.j.totalFinalCentavos === 11770 &&
      recibo.j.parcelas.length === 3 && recibo.j.textoRecibo === 'Volte sempre!');
    const ticket = await req(`/api/comandas/${a}/ticket-pedido`, garcom, null, 'GET');
    check('ticket cozinha/bar: itens com mistura e SEM preços',
      ticket.j.itens.length === 2 && ticket.texto.includes('Morango') && !/Centavos|preco/i.test(ticket.texto),
      ticket.texto.slice(0, 200));
    const home = await req('/', null, null, 'GET');
    const appCssSrv = await req('/app.css', null, null, 'GET');
    const appJsSrv = await req('/app.js', null, null, 'GET');
    check('impressão: CSS externo tem @media print 80mm e JS tem mapa de comandas',
      home.texto.includes('/app.css') && appCssSrv.texto.includes('@media print')
      && appCssSrv.texto.includes('80mm') && appJsSrv.texto.includes('Mapa de comandas'));

    // ---- B: taxa padrão da config reflete no fechamento ----
    await req('/api/configuracoes', admin, { taxaServicoPadraoPercentual: 12 }, 'PUT');
    const b = await abrir(caixa, 'Mesa B');
    await lancar(b, heiniken.id, 1);
    const fechaB = await req(`/api/comandas/${b}/fechar`, caixa, { formaPagamento: 'PIX' });
    check('config: taxa padrão 12% reflete (2350 + 282 = 2632)',
      fechaB.j.taxaServicoCentavos === 282 && fechaB.j.totalCentavos === 2632, JSON.stringify(fechaB.j));
    await req('/api/configuracoes', admin, { taxaServicoPadraoPercentual: 10 }, 'PUT');

    // ---- C: taxa ajustável em valor + desconto ----
    const cNum = await abrir(caixa, 'Mesa C');
    await lancar(cNum, coca.id, 1);
    const fechaC = await req(`/api/comandas/${cNum}/fechar`, caixa,
      { taxaServicoCentavos: 0, descontoCentavos: 100, formaPagamento: 'PIX' });
    check('taxa ajustável por valor: 1000 + taxa 0 - desconto 100 = 900',
      fechaC.j.totalCentavos === 900 && fechaC.j.taxaServicoCentavos === 0);

    // ---- D: subtotal/taxa/desconto/troco conhecidos ----
    const d = await abrir(portaria, 'Mesa D');
    await lancar(d, heinikita.id, 2);
    const fechaD = await req(`/api/comandas/${d}/fechar`, caixa,
      { descontoCentavos: 500, formaPagamento: 'DINHEIRO', recebidoCentavos: 11000 });
    check('fechamento conhecido: 10000 + taxa 1000 - desconto 500 = 10500, troco 500',
      fechaD.j.subtotalCentavos === 10000 && fechaD.j.taxaServicoCentavos === 1000 &&
      fechaD.j.totalCentavos === 10500 && fechaD.j.trocoCentavos === 500, JSON.stringify(fechaD.j));

    // ---- Fiado: sem cliente, limite, misto com fiado, baixas ----
    const comandaFiado = async (rotulo) => {
      const n = await abrir(portaria, rotulo);
      await lancar(n, heiniken.id, 1);
      return n; // total com taxa: 2585
    };
    const e = await comandaFiado('Mesa E');
    const fiadoSemCliente = await req(`/api/comandas/${e}/fechar`, caixa, { formaPagamento: 'FIADO' });
    check('fiado sem cliente vinculado -> 400', fiadoSemCliente.status === 400, fiadoSemCliente.j.erro);
    const fechaE = await req(`/api/comandas/${e}/fechar`, caixa, { formaPagamento: 'FIADO', clienteId: maria.id });
    check('fiado dentro do limite fecha (2585)', fechaE.status === 200 && fechaE.j.totalCentavos === 2585);
    const f = await comandaFiado('Mesa F');
    const fiadoAcima = await req(`/api/comandas/${f}/fechar`, caixa, { formaPagamento: 'FIADO', clienteId: maria.id });
    check('fiado acima do limite (2585+2585 > 5000) -> 400', fiadoAcima.status === 400, fiadoAcima.j.erro);
    const fechaF = await req(`/api/comandas/${f}/fechar`, caixa, {
      clienteId: maria.id,
      parcelas: [{ forma: 'PIX', valorCentavos: 1000 }, { forma: 'FIADO', valorCentavos: 1585 }],
    });
    check('misto com fiado dentro do limite fecha', fechaF.status === 200 && fechaF.j.forma === 'MISTO');
    const extrato1 = await req(`/api/clientes/${maria.id}/extrato`, caixa, null, 'GET');
    check('extrato Maria: débitos 2585+1585, saldo 4170',
      extrato1.j.saldoFiadoCentavos === 4170 && extrato1.j.movimentos.filter(m => m.tipo === 'DEBITO').length === 2);
    const baixaMaior = await req(`/api/clientes/${maria.id}/baixas`, caixa, { valorCentavos: 999999, forma: 'PIX' });
    check('baixa maior que o saldo -> 400', baixaMaior.status === 400);
    const baixaParcial = await req(`/api/clientes/${maria.id}/baixas`, caixa, { valorCentavos: 1000, forma: 'PIX' });
    check('baixa parcial 1000: saldo 3170', baixaParcial.status === 201 && baixaParcial.j.saldoFiadoCentavos === 3170);
    const baixaTotal = await req(`/api/clientes/${maria.id}/baixas`, caixa, { valorCentavos: 3170, forma: 'DINHEIRO' });
    check('baixa total 3170: saldo 0', baixaTotal.j.saldoFiadoCentavos === 0);
    const g = await comandaFiado('Mesa G');
    await req(`/api/comandas/${g}/fechar`, caixa, { formaPagamento: 'FIADO', clienteId: ze.id });
    const fiadoRel = await req('/api/fiado', caixa, null, 'GET');
    check('relatório fiado em aberto: só Zé, 2585',
      fiadoRel.j.totalAbertoCentavos === 2585 && fiadoRel.j.clientes.length === 1 && fiadoRel.j.clientes[0].nome === 'Zé');

    // Comissão exclui fiado (inclusive misto): base A+B+C+D = 24050
    const mv = await req('/api/minhas-vendas', garcom, null, 'GET');
    check('comissão 6%: base 24050 (fiado e misto c/ fiado fora), comissão 1443',
      mv.j.totalVendidoCentavos === 24050 && mv.j.comissaoCentavos === 1443, JSON.stringify(mv.j));

    // ---- Aberta p/ dashboard + estoque baixo + inventário ----
    const h = await abrir(portaria, 'Mesa H');
    await lancar(h, coca.id, 1);
    await req(`/api/produtos/${citrus.id}`, admin, { estoque: 2, estoqueMinimo: 20 }, 'PUT');
    const prodBaixo = await req('/api/produtos', admin, null, 'GET');
    check('estoque mínimo: Citrus marcado estoqueBaixo p/ admin',
      prodBaixo.j.find(p => p.id === citrus.id).estoqueBaixo === true);
    const heinikenAgora = prodBaixo.j.find(p => p.id === heiniken.id);
    const inventario = await req('/api/produtos/inventario', admin, {
      contagens: [
        { produtoId: citrus.id, quantidade: 30 },
        { produtoId: heiniken.id, quantidade: heinikenAgora.estoque - 2 },
      ],
    });
    const difCitrus = inventario.j.diferencas.find(x => x.produtoId === citrus.id);
    const difHeiniken = inventario.j.diferencas.find(x => x.produtoId === heiniken.id);
    check('inventário em lote: diferenças +28 e -2 registradas',
      inventario.status === 200 && difCitrus.diferenca === 28 && difHeiniken.diferenca === -2,
      JSON.stringify(inventario.j.diferencas));
    check('inventário: garçom -> 403',
      (await req('/api/produtos/inventario', garcom, { contagens: [{ produtoId: citrus.id, quantidade: 1 }] })).status === 403);

    // ---- Dashboard ----
    check('dashboard: garçom -> 403', (await req('/api/dashboard', garcom, null, 'GET')).status === 403);
    check('dashboard: portaria -> 403', (await req('/api/dashboard', portaria, null, 'GET')).status === 403);
    const dash = await req('/api/dashboard', caixa, null, 'GET');
    check('dashboard: mês 7 comandas, 33557 centavos, ticket médio 4794',
      dash.j.mes.comandas === 7 && dash.j.mes.totalCentavos === 33557 && dash.j.mes.ticketMedioCentavos === 4794,
      JSON.stringify(dash.j.mes));
    check('dashboard: hoje = mês neste cenário; semana contém o mês',
      dash.j.hoje.totalCentavos === 33557 && dash.j.semana.totalCentavos >= 33557);
    check('dashboard: abertas 1 com parcial 1000',
      dash.j.abertas.qtd === 1 && dash.j.abertas.valorParcialCentavos === 1000);
    check('dashboard: top produto Heiniken 6x, receita 14100',
      dash.j.topProdutos[0].nome === 'Heiniken' && dash.j.topProdutos[0].qtd === 6 &&
      dash.j.topProdutos[0].receitaCentavos === 14100, JSON.stringify(dash.j.topProdutos[0]));
    check('dashboard: por forma PIX 13302, DINHEIRO 13500, FIADO 6755 (das parcelas)',
      dash.j.porFormaCentavos.PIX === 13302 && dash.j.porFormaCentavos.DINHEIRO === 13500 &&
      dash.j.porFormaCentavos.FIADO === 6755, JSON.stringify(dash.j.porFormaCentavos));
    const garcomDash = dash.j.porGarcom.find(x => x.login === 'garcom');
    check('dashboard: garçom vendas 24050, comissão 1443',
      garcomDash && garcomDash.vendasCentavos === 24050 && garcomDash.comissaoCentavos === 1443);
    check('dashboard: fiado aberto 2585 separado, vendido no mês 6755',
      dash.j.fiado.abertoCentavos === 2585 && dash.j.fiado.vendidoNoMesCentavos === 6755);

    // ---- Margem relatório ----
    const margem = await req('/api/relatorios/margem', admin, null, 'GET');
    const margemHeiniken = margem.j.produtos.find(p => p.nome === 'Heiniken');
    check('relatório margem: Heiniken receita 14100, custo 6000, margem 8100',
      margemHeiniken.receitaCentavos === 14100 && margemHeiniken.custoCentavos === 6000 &&
      margemHeiniken.margemCentavos === 8100, JSON.stringify(margemHeiniken));
    check('relatório margem: caixa -> 403 (custo é do dono)',
      (await req('/api/relatorios/margem', caixa, null, 'GET')).status === 403);
    const margemPeriodoRuim = await req('/api/relatorios/margem?de=2026-12-31&ate=2026-12-01', admin, null, 'GET');
    check('período inválido (de > ate) -> 400', margemPeriodoRuim.status === 400);

    // ---- CSVs ----
    const csvComandas = await req('/api/export/comandas.csv', caixa, null, 'GET');
    const csvBytes = Buffer.from(await (await fetch(srv.base + '/api/export/comandas.csv',
      { headers: { Authorization: 'Bearer ' + caixa } })).arrayBuffer());
    check('CSV comandas: BOM UTF-8, separador ;, total 117,70 e 11770, parcelas',
      csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf &&
      csvComandas.texto.includes('numero;tipo;cliente') &&
      csvComandas.texto.includes('117,70;11770') && csvComandas.texto.includes('PIX 36,00'),
      csvComandas.texto.slice(0, 300));
    check('CSV comandas: content-type text/csv',
      (csvComandas.headers.get('content-type') || '').includes('text/csv'));
    const csvFunc = await req('/api/export/funcionarios.csv', caixa, null, 'GET');
    check('CSV funcionários: garçom vendas 240,50, comissão 14,43',
      csvFunc.texto.includes('garcom;') && csvFunc.texto.includes('240,50;24050;6;14,43'), csvFunc.texto);
    const csvProd = await req('/api/export/produtos.csv', caixa, null, 'GET');
    check('CSV produtos: Heiniken;CERVEJA;6;141,00;14100',
      csvProd.texto.includes('Heiniken;CERVEJA;6;141,00;14100'), csvProd.texto.slice(0, 300));
    const csvFiado = await req('/api/export/fiado.csv', caixa, null, 'GET');
    check('CSV fiado: Zé em aberto 25,85;2585',
      csvFiado.texto.includes('Zé;') && csvFiado.texto.includes('25,85;2585'), csvFiado.texto);
    check('CSV: garçom -> 403', (await req('/api/export/comandas.csv', garcom, null, 'GET')).status === 403);

    // ---- Cardápio público ----
    const cardapio = await req('/api/cardapio', null, null, 'GET');
    const todosCardapio = cardapio.j.abas.flatMap(x => x.produtos);
    check('cardápio público JSON: nome do bar, 52 produtos, Heiniken 2350',
      cardapio.j.nomeBar === 'Bar Teste' && todosCardapio.length === 52 &&
      todosCardapio.find(p => p.nome === 'Heiniken').precoCentavos === 2350);
    check('cardápio público: SEM estoque e SEM custo',
      !/estoque|custo/i.test(cardapio.texto));
    check('cardápio agrupado pelas abas do lançador',
      cardapio.j.abas.map(x => x.rotulo).join(',') ===
      'Coquetel Tropical,Coquetel Brasil,Coquetel Sunset,Cervejas,Doses,Não Alcoólico,Outros',
      cardapio.j.abas.map(x => x.rotulo).join(','));
    const cardapioHtml = await req('/cardapio', null, null, 'GET');
    check('cardápio HTML público: Bar Teste e R$ 23,50, sem estoque',
      cardapioHtml.status === 200 && cardapioHtml.texto.includes('Bar Teste') &&
      cardapioHtml.texto.includes('R$ 23,50') && !/estoque/i.test(cardapioHtml.texto));

    // ---- Auditoria ----
    check('auditoria: garçom -> 403', (await req('/api/auditoria', garcom, null, 'GET')).status === 403);
    const audFechadas = await req('/api/auditoria?texto=FECHADA', admin, null, 'GET');
    check('auditoria filtrada por texto FECHADA: pelo menos 7 eventos',
      audFechadas.j.total >= 7 && audFechadas.j.itens.every(e => e.texto.includes('FECHADA')),
      `total=${audFechadas.j.total}`);
    const audCaixa = await req('/api/auditoria?usuario=caixa&porPagina=5&pagina=1', admin, null, 'GET');
    check('auditoria filtrada por usuário + paginação (5 por página)',
      audCaixa.j.itens.length === 5 && audCaixa.j.totalPaginas >= 2 &&
      audCaixa.j.itens.every(e => e.texto.toLowerCase().includes('caixa')));
    const audInventario = await req('/api/auditoria?texto=' + encodeURIComponent('Inventário'), admin, null, 'GET');
    check('auditoria: inventário registrado com diferenças', audInventario.j.total >= 2);

    // ---- Backup registrado + restore v2 + restore v1 (reais) ----
    const statusAntes = await req('/api/backup/status', admin, null, 'GET');
    check('backup: status inicial alerta (nunca houve backup)',
      statusAntes.j.alerta === true && statusAntes.j.ultimo === null);
    const backup = await req('/api/backup', admin, null, 'GET');
    check('backup v2 em centavos com clientes/pagamentos e registro',
      backup.j.versao === 3 && backup.j.formato === 'centavos' &&
      Array.isArray(backup.j.clientes) && Array.isArray(backup.j.pagamentos) &&
      backup.j.backupRegistro.tamanhoBytes > 0);
    const statusDepois = await req('/api/backup/status', admin, null, 'GET');
    check('backup: registrado (data/quem/tamanho), alerta desligado',
      statusDepois.j.alerta === false && statusDepois.j.ultimo.quem === 'admin' &&
      statusDepois.j.ultimo.tamanhoBytes === backup.j.backupRegistro.tamanhoBytes);
    const restore = await req('/api/restore', admin, backup.j);
    caixa = await req.login('caixa', 'caixa123'); // restore mantém só a sessão de quem restaurou
    const dashAposRestore = await req('/api/dashboard', caixa, null, 'GET');
    check('restore v2: dashboard continua 33557 no mês',
      restore.status === 200 && dashAposRestore.j.mes.totalCentavos === 33557);
    // Backup antigo v1 (reais): converte na restauração.
    const backupV1 = JSON.parse(JSON.stringify(backup.j));
    backupV1.versao = 1; delete backupV1.formato;
    backupV1.produtos = backupV1.produtos.map(p => {
      const { precoCentavos, precoCustoCentavos, ...resto } = p;
      return { ...resto, preco: precoCentavos / 100 };
    });
    backupV1.comandas = backupV1.comandas.map(c => {
      const { descontoCentavos, totalFinalCentavos, taxaServicoCentavos, taxaServicoPercentual, clienteId, ...resto } = c;
      return { ...resto, desconto: descontoCentavos / 100, totalFinal: totalFinalCentavos / 100 };
    });
    backupV1.itens = backupV1.itens.map(i => {
      const { precoUnitCentavos, pago, pagamentoId, ...resto } = i;
      return { ...resto, precoUnit: precoUnitCentavos / 100 };
    });
    backupV1.config = backupV1.config
      .filter(cf => cf.chave !== 'totalCaixaCentavos')
      .concat([{ chave: 'totalCaixa', valor: String((dash.j.caixaCentavos) / 100) }]);
    delete backupV1.clientes; delete backupV1.pagamentos; delete backupV1.fiadoBaixas; delete backupV1.backups;
    const restoreV1 = await req('/api/restore', admin, backupV1);
    const prodV1 = await req('/api/produtos', admin, null, 'GET');
    const caixaV1 = await req('/api/caixa', admin, null, 'GET');
    check('restore v1 (reais): Heiniken volta a 2350 centavos e caixa preservado',
      restoreV1.status === 200 &&
      prodV1.j.find(p => p.nome === 'Heiniken' && p.categoria === 'CERVEJA').precoCentavos === 2350 &&
      caixaV1.j.totalCaixaCentavos === dash.j.caixaCentavos,
      `caixa=${caixaV1.j.totalCaixaCentavos} esperado=${dash.j.caixaCentavos}`);
    const restoreV2DeNovo = await req('/api/restore', admin, backup.j);
    caixa = await req.login('caixa', 'caixa123');
    const fiadoFinal = await req('/api/fiado', caixa, null, 'GET');
    check('restore v2 de novo: fiado do Zé de volta (2585)',
      restoreV2DeNovo.status === 200 && fiadoFinal.j.totalAbertoCentavos === 2585);

    garcom = await req.login('garcom', 'garcom123'); // sessão caiu no restore
    // Dinheiro excedente sem recebidoCentavos vira troco.
    const iNum = await abrir(caixa, 'Mesa I');
    await lancar(iNum, coca.id, 1);
    const fechaI = await req(`/api/comandas/${iNum}/fechar`, caixa, {
      parcelas: [{ forma: 'PIX', valorCentavos: 600 }, { forma: 'DINHEIRO', valorCentavos: 1000 }],
    });
    check('misto: dinheiro excedente (1600 p/ total 1100) vira troco 500',
      fechaI.status === 200 && fechaI.j.trocoCentavos === 500 &&
      fechaI.j.parcelas.reduce((s2, pg) => s2 + pg.valorCentavos, 0) === 1100, JSON.stringify(fechaI.j.parcelas));

    await pararServidor(srv); servidores.pop();
  } catch (e) {
    console.error('ERRO NO TESTE:', e);
    falhas++;
    for (const srv of servidores) console.log('\n--- log do servidor ---\n' + srv.log());
  } finally {
    for (const srv of servidores) await pararServidor(srv);
    fs.rmSync(dirTmp, { recursive: true, force: true });
  }
  console.log(falhas === 0 ? `\nTODOS OS ${total} TESTES PASSARAM` : `\n${falhas} DE ${total} TESTE(S) FALHARAM`);
  process.exit(falhas === 0 ? 0 : 1);
})();
