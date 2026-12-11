// Teste da API NOX AUREA standalone — roda contra o servidor já ligado.
// Uso: DB_PATH=/tmp/nox-test.db PORT=3001 npm start &  BASE=http://localhost:3001 node test-api.js
// Não use o banco entregue (data/nox-aurea.db) para estes testes.
// FASE 2 (v1.2.0): valores monetários em CENTAVOS inteiros na API
// (precoCentavos, subtotalCentavos, totalCentavos, descontoCentavos,
// recebidoCentavos, trocoCentavos). Fixtures ajustadas só nisso.
// Catálogo v2 (07/12/2026): 52 produtos — coquetéis (preço da garota),
// preços de cliente e opções de Gin/Whisky/Vodka/Caipira. Abertura de
// comanda: PORTARIA, CAIXA e ADMIN (garçom não abre).
const BASE = process.env.BASE || 'http://localhost:3001';
let falhas = 0;
function check(nome, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${nome} ${extra}`);
  if (!cond) falhas++;
}
async function req(p, token, body, method = 'POST') {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}
(async () => {
  const s = await req('/api/setup-needed', null, null, 'GET');
  check('setup-needed = true (banco limpo)', s.j.setupNeeded === true);

  const setup = await req('/api/setup', null, { nome: 'Administrador', login: 'admin', senha: 'admin123', aceiteTermos: true });
  check('setup cria admin (sem senha padrão, é o dono que cria)', setup.status === 201, JSON.stringify(setup.j.usuario));

  const la = await req('/api/login', null, { login: 'admin', senha: 'admin123' });
  check('login admin', la.status === 200 && !!la.j.token);
  const admin = la.j.token;

  const g = await req('/api/usuarios', admin, { nome: 'Garcom Teste', login: 'garcom', senha: 'garcom123', perfil: 'GARCOM' });
  const c = await req('/api/usuarios', admin, { nome: 'Caixa Teste', login: 'caixa', senha: 'caixa123', perfil: 'CAIXA' });
  const pt = await req('/api/usuarios', admin, { nome: 'Portaria', login: 'portaria', senha: 'portaria123', perfil: 'PORTARIA' });
  check('admin cria garçom, caixa e portaria', g.status === 201 && c.status === 201 && pt.status === 201, `portaria=${pt.status} ${JSON.stringify(pt.j)}`);

  const lg = await req('/api/login', null, { login: 'garcom', senha: 'garcom123' });
  const garcom = lg.j.token;
  check('login garçom', lg.status === 200);

  const lp = await req('/api/login', null, { login: 'portaria', senha: 'portaria123' });
  const portaria = lp.j.token;
  check('login portaria', lp.status === 200);

  const lc = await req('/api/login', null, { login: 'caixa', senha: 'caixa123' });
  const caixa = lc.j.token;
  check('login caixa', lc.status === 200);

  // ---- Catálogo v2: 52 produtos, preços exatos do dono ----
  const prod = await req('/api/produtos', admin, null, 'GET');
  const porNome = (nome) => prod.j.find(p => p.nome === nome);
  const porNomeCat = (nome, cat) => prod.j.find(p => p.nome === nome && p.categoria === cat);
  check('catálogo v2 tem 52 produtos', prod.j.length === 52, `qtd=${prod.j.length}`);
  // Nomes repetidos em duas categorias (Coca, Tônica, Água de côco existem
  // como COQUETEL SUNSET R$ 80 e como SEM ALCOOL R$ 10/15): o preço é
  // conferido por nome + categoria; na tela eles aparecem com categoria
  // e preço, e o lançamento usa o ID do produto.
  const precos = [
    ['Heinikita', 'COQUETEL BRASIL', 50], ['Heiniken 0', 'COQUETEL BRASIL', 50],
    ['Gin', 'COQUETEL TROPICAL', 80], ['Aperol', 'COQUETEL TROPICAL', 80],
    ['Whisky', 'COQUETEL TROPICAL', 80], ['Vodka', 'COQUETEL TROPICAL', 80],
    ['Lagoa azul', 'COQUETEL TROPICAL', 80], ['Sex on the bitch', 'COQUETEL TROPICAL', 80],
    ['Cabaré', 'COQUETEL TROPICAL', 80], ['Dama da noite', 'COQUETEL TROPICAL', 80],
    ['Coquetel', 'COQUETEL TROPICAL', 60], ['Tequila', 'COQUETEL TROPICAL', 60],
    ['Caipira', 'COQUETEL TROPICAL', 60], ['Campari', 'COQUETEL TROPICAL', 60],
    ['Energético', 'COQUETEL SUNSET', 80], ['Coca', 'COQUETEL SUNSET', 80],
    ['Água de côco', 'COQUETEL SUNSET', 80], ['Suco', 'COQUETEL SUNSET', 80],
    ['Tônica', 'COQUETEL SUNSET', 80],
    ['Heiniken', 'CERVEJA', 23.5], ['Budweiser', 'CERVEJA', 22], ['Corona', 'CERVEJA', 23.5],
    ['Stella', 'CERVEJA', 23], ['Stella gold', 'CERVEJA', 23],
    ['Jack Daniels', 'DOSE', 42], ['Old par', 'DOSE', 42], ['Red label', 'DOSE', 37],
    ['Black label', 'DOSE', 42], ['Chivas', 'DOSE', 42], ['Buchanas', 'DOSE', 42],
    ['Smirnoff', 'DOSE', 32], ['Absolut', 'DOSE', 42], ['Belvedere', 'DOSE', 42],
    ['43', 'DOSE', 42], ['Jagamaster', 'DOSE', 42], ['Gin tropical', 'DOSE', 55],
    ['Gin tônica', 'DOSE', 55], ['Negroni', 'DOSE', 55],
    ['Coca', 'SEM ALCOOL', 10], ['Citrus', 'SEM ALCOOL', 10], ['Tônica', 'SEM ALCOOL', 15],
    ['Água de côco', 'SEM ALCOOL', 15], ['Suco - pêssego/uva', 'SEM ALCOOL', 15],
    ['Quarto - 1 hora', 'QUARTO', 80], ['Quarto - Pernoite', 'QUARTO', 200],
    ['Servico - 30 min', 'SERVICO', 150], ['Servico - 1 hora', 'SERVICO', 250],
    ['Porcao Batata Frita', 'COMIDA', 28], ['Porcao Frango a Passarinho', 'COMIDA', 35],
    ['Porcao Calabresa', 'COMIDA', 32], ['Cigarro - Maco', 'OUTROS', 15],
    ['Couvert Artistico', 'OUTROS', 15],
  ];
  let precosOk = true;
  for (const [nome, cat, preco] of precos) {
    const p = porNomeCat(nome, cat);
    if (!p || p.precoCentavos !== Math.round(preco * 100)) { precosOk = false; console.log(`   preço errado/ausente: ${nome} [${cat}] esperado ${Math.round(preco * 100)} centavos, achado ${p?.precoCentavos}`); }
  }
  check('todos os 52 preços conferem (amostra completa da lista do dono)', precosOk);
  check('Gin coquetel tem 5 opções', JSON.parse(porNome('Gin').opcoes || '[]').length === 5, porNome('Gin').opcoes);
  check('Caipira tem opções Morango/Vodka', JSON.stringify(JSON.parse(porNome('Caipira').opcoes || '[]')) === JSON.stringify(['Morango', 'Vodka']));
  check('Whisky coquetel tem 5 opções', JSON.parse(porNome('Whisky').opcoes || '[]').length === 5);
  check('Heiniken cliente tem estoque 96', porNome('Heiniken').estoque === 96);
  check('produtos do Coquetel Crystal NÃO existem (pendente de preço)', !porNome('Champanhe') && !porNome('Vinho periquita') && !porNome('Coquetel Crystal'));

  // ---- Abertura: PORTARIA, CAIXA e ADMIN abrem; GARCOM não ----
  const negAbreG = await req('/api/comandas', garcom, { tipo: 'MESA', cliente: 'Mesa 1' });
  check('garçom abrir comanda -> 403', negAbreG.status === 403, `status=${negAbreG.status}`);
  const cmdCaixa = await req('/api/comandas', caixa, { tipo: 'MESA', cliente: 'Mesa 9' });
  check('caixa abre comanda (responsável = login dele)', cmdCaixa.status === 201 && cmdCaixa.j.responsavel === 'caixa', `responsavel=${cmdCaixa.j.responsavel}`);
  const cmd1 = await req('/api/comandas', portaria, { tipo: 'MESA', cliente: 'Mesa 5' });
  check('portaria abre comanda #2 (responsável = login dela)', cmd1.status === 201 && cmd1.j.responsavel === 'portaria', `responsavel=${cmd1.j.responsavel}`);
  const cmd2 = await req('/api/comandas', portaria, { tipo: 'QUARTO', cliente: 'Quarto 3' });
  check('portaria abre comanda #3', cmd2.status === 201);
  const cmdAdm = await req('/api/comandas', admin, { tipo: 'BALCAO', cliente: 'Balcão 1' });
  check('admin abre comanda (emergência) -> 201', cmdAdm.status === 201, `status=${cmdAdm.status}`);

  // Portaria não lança, não cancela, não fecha, não vê relatórios nem Minhas Vendas.
  const negLancP = await req(`/api/comandas/${cmd1.j.numero}/itens`, portaria, { produtoId: porNome('Gin').id, qtd: 1, opcao: 'Tônica' });
  check('portaria lançar item -> 403', negLancP.status === 403);
  const negRelP = await req('/api/relatorios', portaria, null, 'GET');
  check('portaria relatórios -> 403', negRelP.status === 403);
  const negMvP = await req('/api/minhas-vendas', portaria, null, 'GET');
  check('portaria Minhas Vendas -> 403', negMvP.status === 403);

  // ---- Opções: sem opção não lança; com opção registra e baixa estoque ----
  const semOpcao = await req(`/api/comandas/${cmd1.j.numero}/itens`, garcom, { produtoId: porNome('Gin').id, qtd: 1 });
  check('lançar Gin sem escolher opção -> 400', semOpcao.status === 400, `status=${semOpcao.status}`);
  const opcaoInvalida = await req(`/api/comandas/${cmd1.j.numero}/itens`, garcom, { produtoId: porNome('Gin').id, qtd: 1, opcao: 'Coca' });
  check('lançar Gin com opção inválida (Coca) -> 400', opcaoInvalida.status === 400, `status=${opcaoInvalida.status}`);
  const lGin = await req(`/api/comandas/${cmd1.j.numero}/itens`, garcom, { produtoId: porNome('Gin').id, qtd: 1, opcao: 'Energético melancia' });
  check('garçom lança 1x Gin coquetel R$ 80 com opção Energético melancia', lGin.status === 201, `status=${lGin.status}`);
  const itemGin = lGin.j.comanda.itens.find(i => i.produto_id === porNome('Gin').id);
  check('item Gin registra a opção no obs', itemGin && itemGin.obs.includes('Energético melancia'), `obs=${itemGin?.obs}`);
  check('estoque Gin coquetel cai de 50 para 49', (await req('/api/produtos', admin, null, 'GET')).j.find(p => p.nome === 'Gin').estoque === 49);
  const lCaipira = await req(`/api/comandas/${cmd1.j.numero}/itens`, garcom, { produtoId: porNome('Caipira').id, qtd: 1, opcao: 'Morango' });
  check('garçom lança 1x Caipira R$ 60 com opção Morango', lCaipira.status === 201);
  const lHeiniken = await req(`/api/comandas/${cmd1.j.numero}/itens`, garcom, { produtoId: porNome('Heiniken').id, qtd: 1 });
  check('garçom lança 1x Heiniken cliente R$ 23,50', lHeiniken.status === 201);
  check('subtotal #2 = 16350 centavos (80 + 60 + 23,50)', lHeiniken.j.comanda.subtotalCentavos === 16350, `subtotalCentavos=${lHeiniken.j.comanda.subtotalCentavos}`);

  const neg1 = await req(`/api/itens/${itemGin.id}/cancelar`, garcom, { motivo: 'teste' });
  check('garçom cancelar -> 403', neg1.status === 403, `status=${neg1.status}`);
  const neg2 = await req(`/api/comandas/${cmd1.j.numero}/fechar`, garcom, { formaPagamento: 'PIX' });
  check('garçom fechar -> 403', neg2.status === 403);
  const neg3 = await req('/api/relatorios', garcom, null, 'GET');
  check('garçom relatórios -> 403', neg3.status === 403);
  const neg4 = await req('/api/produtos', garcom, null, 'GET'); // produtos: qualquer logado pode listar (cardápio); estoque é só admin
  check('garçom lista produtos (cardápio) -> 200', neg4.status === 200);
  const neg6 = await req(`/api/comandas/${cmd1.j.numero}/itens`, caixa, { produtoId: porNome('Heiniken').id, qtd: 1 });
  check('caixa lançar item -> 403', neg6.status === 403);

  // Preço e opção originais: admin muda Gin para R$ 99 e a transferência
  // deve manter R$ 80 e a opção "Energético melancia".
  await req(`/api/produtos/${porNome('Gin').id}`, admin, { precoCentavos: 9900 }, 'PUT');
  const tr = await req(`/api/comandas/${cmd1.j.numero}/transferir`, caixa, { itemId: itemGin.id, qtd: 1, destinoNumero: cmd2.j.numero });
  check('caixa transfere 1x Gin para #3', tr.status === 200);
  const dest = await req(`/api/comandas/${cmd2.j.numero}`, caixa, null, 'GET');
  const transf = dest.j.itens.find(i => i.status === 'ATIVO');
  check('item transferido mantém preço original 8000 centavos', transf && transf.precoUnitCentavos === 8000, `precoUnitCentavos=${transf?.precoUnitCentavos}`);
  check('item transferido mantém a opção Energético melancia', transf && transf.obs.includes('Energético melancia'), `obs=${transf?.obs}`);
  await req(`/api/produtos/${porNome('Gin').id}`, admin, { precoCentavos: 8000 }, 'PUT'); // restaura o preço

  const cancVazio = await req(`/api/itens/${transf.id}/cancelar`, caixa, { motivo: '' });
  check('cancelar sem motivo -> 400', cancVazio.status === 400);
  const canc = await req(`/api/itens/${transf.id}/cancelar`, caixa, { motivo: 'cliente desistiu' });
  check('caixa cancela com motivo', canc.status === 200);
  const prod2 = await req('/api/produtos', admin, null, 'GET');
  const gin2 = prod2.j.find(p => p.nome === 'Gin');
  check('estoque Gin volta para 50 após cancelamento', gin2.estoque === 50, `estoque=${gin2.estoque}`);

  // #2 agora: Caipira 60 + Heiniken 23,50 = 83,50; taxa 8,35; total 91,85
  const f1 = await req(`/api/comandas/${cmd1.j.numero}/fechar`, caixa, { formaPagamento: 'PIX' });
  check('caixa fecha #2 no Pix por 9185 centavos (83,50 + 10%)', f1.status === 200 && f1.j.totalCentavos === 9185, `totalCentavos=${f1.j?.totalCentavos}`);

  const mv = await req('/api/minhas-vendas', garcom, null, 'GET');
  // NOVA BASE (regra da portaria): subtotais dos itens ATIVOS lançados pelo
  // garçom em comandas fechadas — #2 tem Caipira 60 + Heiniken 23,50 (o Gin
  // foi transferido e a Caipirinha... o Gin saiu da base). Taxa e desconto NÃO entram.
  check('MINHAS VENDAS garçom: base 8350 centavos, 1 comanda, comissão 501 centavos', mv.j.totalVendidoCentavos === 8350 && mv.j.comandasAtendidas === 1 && mv.j.comissaoCentavos === 501, JSON.stringify({ total: mv.j.totalVendidoCentavos, n: mv.j.comandasAtendidas, comissao: mv.j.comissaoCentavos }));

  const rel = await req('/api/relatorios', caixa, null, 'GET');
  check('relatórios: 1 fechada (Pix 9185 centavos), 1 item cancelado 8000 centavos', rel.j.fechadas.qtd === 1 && rel.j.fechadas.totalCentavos === 9185 && rel.j.cancelados.qtd === 1 && rel.j.cancelados.valorCentavos === 8000, JSON.stringify(rel.j));

  // Validações financeiras numa comanda nova (aberta pelo caixa):
  // 1x Whisky coquetel R$ 80 com opção Coca => subtotal 80, taxa 8, total 88
  const cmd3 = await req('/api/comandas', caixa, { tipo: 'MESA', cliente: 'Mesa 10' });
  const lWhisky = await req(`/api/comandas/${cmd3.j.numero}/itens`, garcom, { produtoId: porNome('Whisky').id, qtd: 1, opcao: 'Coca' });
  check('garçom lança 1x Whisky coquetel R$ 80 com opção Coca', lWhisky.status === 201);
  const lGinTonica = await req(`/api/comandas/${cmd3.j.numero}/itens`, garcom, { produtoId: porNome('Gin tônica').id, qtd: 1 });
  check('garçom lança 1x Gin tônica cliente R$ 55,00', lGinTonica.status === 201);
  const lSunset = await req(`/api/comandas/${cmd3.j.numero}/itens`, garcom, { produtoId: porNome('Energético').id, qtd: 1 });
  check('garçom lança 1x Energético sunset R$ 80,00', lSunset.status === 201);
  check('subtotal = 21500 centavos (80 + 55 + 80)', lSunset.j.comanda.subtotalCentavos === 21500, `subtotalCentavos=${lSunset.j.comanda.subtotalCentavos}`);
  const descBad = await req(`/api/comandas/${cmd3.j.numero}/fechar`, caixa, { descontoCentavos: 99900, formaPagamento: 'PIX' });
  check('desconto R$ 999 em total R$ 236,50 -> 400', descBad.status === 400);
  const dinBad = await req(`/api/comandas/${cmd3.j.numero}/fechar`, caixa, { formaPagamento: 'DINHEIRO', recebidoCentavos: 1000 });
  check('dinheiro R$ 10 em total R$ 236,50 -> 400', dinBad.status === 400);
  const f3 = await req(`/api/comandas/${cmd3.j.numero}/fechar`, caixa, { formaPagamento: 'DINHEIRO', recebidoCentavos: 30000 });
  check('dinheiro R$ 300 aceito, troco 6350 centavos (total 23650)', f3.status === 200 && f3.j.trocoCentavos === 6350, `trocoCentavos=${f3.j?.trocoCentavos} totalCentavos=${f3.j?.totalCentavos}`);

  const entNeg = await req(`/api/produtos/${porNome('Gin').id}/entrada`, admin, { qtd: -5 });
  check('entrada de estoque -5 -> 400', entNeg.status === 400);

  // Bloqueio após 3 tentativas + desbloqueio pelo admin
  await req('/api/login', null, { login: 'garcom', senha: 'errada' });
  await req('/api/login', null, { login: 'garcom', senha: 'errada' });
  const blk = await req('/api/login', null, { login: 'garcom', senha: 'errada' });
  check('3ª senha errada bloqueia a conta', blk.status === 403);
  const okAposBloq = await req('/api/login', null, { login: 'garcom', senha: 'garcom123' });
  check('senha certa não entra com conta bloqueada', okAposBloq.status !== 200);
  const us = await req('/api/usuarios', admin, null, 'GET');
  const gu = us.j.find(u => u.login === 'garcom');
  const unb = await req(`/api/usuarios/${gu.id}/desbloquear`, admin, {});
  const lg2 = await req('/api/login', null, { login: 'garcom', senha: 'garcom123' });
  check('admin desbloqueia e login volta', unb.status === 200 && lg2.status === 200);

  console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} TESTE(S) FALHARAM`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(1); });
