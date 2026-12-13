// src/rotas/comandas.js — comandas: abrir, lançar, cancelar, transferir, juntar + helpers compartilhados.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasComandas(deps) {
const { FORMAS_PAGAMENTO, agora, auth, configCasa, crypto, db, ehCentavosValido, ehGarcom, erroHttp, estabAtual, exigir, fmtCentavos, getConfig, percentualEmCentavos, registrar, setConfig, textoCurto, logErro } = deps;
// ---------------- Comandas ----------------
function pagamentosDaComanda(numero, estabelecimentoId = estabAtual()) {
  return db.prepare('SELECT * FROM pagamentos WHERE comanda_numero=? AND estabelecimento_id=? ORDER BY id')
    .all(numero, estabelecimentoId);
}
// Comanda só existe dentro do próprio estabelecimento: número de outro
// bar devolve null -> 404 no endpoint, sem vazar que ela existe.
// Nome de exibição de um login (responsável/autor): a tela mostra o
// NOME, nunca o login (longo e inquebrável — ex.: demo.garcom.75bb96ac
// quebrava o cabeçalho da comanda). Fallback: o próprio valor gravado
// (legado pode ter nome em vez de login). O campo original continua
// sendo a chave de filtro/permissão — só se ACRESCENTA o *Nome.
function nomeDoLogin(login, estabelecimentoId = estabAtual()) {
  if (!login) return login;
  const u = db.prepare('SELECT nome FROM usuarios WHERE login=? AND estabelecimento_id=?')
    .get(login, estabelecimentoId);
  return (u && u.nome) || login;
}
function comandaComItens(numero, estabelecimentoId = estabAtual()) {
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabelecimentoId);
  if (!c) return null;
  c.responsavelNome = nomeDoLogin(c.responsavel, estabelecimentoId);
  c.itens = db.prepare(`SELECT i.*, p.nome AS produtoNome, p.categoria,
      COALESCE(u.nome, i.lancadoPor) AS lancadoPorNome
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    LEFT JOIN usuarios u ON u.login=i.lancadoPor AND u.estabelecimento_id=i.estabelecimento_id
    WHERE i.comanda_numero=? AND i.estabelecimento_id=? ORDER BY i.id`).all(numero, estabelecimentoId)
    .map(i => ({ ...i, pago: !!i.pago, subtotalCentavos: i.qtd * i.precoUnitCentavos }));
  const ativos = c.itens.filter(i => i.status === 'ATIVO');
  c.subtotalCentavos = ativos.reduce((s, i) => s + i.subtotalCentavos, 0);
  // Restante = itens ativos ainda não pagos num pagamento parcial.
  c.subtotalRestanteCentavos = ativos.filter(i => !i.pago).reduce((s, i) => s + i.subtotalCentavos, 0);
  c.pagamentos = pagamentosDaComanda(numero, estabelecimentoId);
  c.valorPagoParcialCentavos = c.pagamentos
    .filter(pg => pg.tipo === 'PARCIAL_SELECAO')
    .reduce((s, pg) => s + pg.valorCentavos, 0);
  // Config efetiva p/ a tela de fechamento/impressão (a tela de
  // configurações em si continua só do ADMIN — ver /api/configuracoes).
  const cfg = configCasa(estabelecimentoId);
  c.configEfetiva = {
    nomeBar: cfg.nomeBar, taxaServicoPadraoPercentual: cfg.taxaServicoPadraoPercentual,
    textoRecibo: cfg.textoRecibo, imprimirAutomaticoAoFechar: cfg.imprimirAutomaticoAoFechar,
  };
  return c;
}
const controlaEstoque = (p) => p.categoria !== 'QUARTO' && p.categoria !== 'SERVICO';

// Saldo de fiado em aberto do cliente: débitos (parcelas FIADO de
// fechamento/pagamento parcial) menos as baixas já registradas.
function saldoFiadoCentavos(clienteId, estabelecimentoId = estabAtual()) {
  const debitos = db.prepare(
    "SELECT COALESCE(SUM(valorCentavos),0) s FROM pagamentos WHERE cliente_id=? AND forma='FIADO' AND estabelecimento_id=?")
    .get(clienteId, estabelecimentoId).s;
  const baixas = db.prepare(
    'SELECT COALESCE(SUM(valorCentavos),0) s FROM fiado_baixas WHERE cliente_id=? AND estabelecimento_id=?')
    .get(clienteId, estabelecimentoId).s;
  return debitos - baixas;
}
// Valida cliente + limite para um novo fiado. Lança erroHttp.
function validarFiado(clienteId, valorFiadoCentavos) {
  if (!clienteId) throw erroHttp(400, 'Pagamento no fiado exige um cliente vinculado. Selecione o cliente.');
  const cliente = db.prepare('SELECT * FROM clientes WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(clienteId, estabAtual());
  if (!cliente) throw erroHttp(400, 'Cliente do fiado não encontrado ou inativo.');
  const saldo = saldoFiadoCentavos(cliente.id);
  if (saldo + valorFiadoCentavos > cliente.limiteFiadoCentavos)
    throw erroHttp(400, `Fiado acima do limite de ${cliente.nome}: em aberto ${fmtCentavos(saldo)} + novo ${fmtCentavos(valorFiadoCentavos)} passa do limite de ${fmtCentavos(cliente.limiteFiadoCentavos)}.`);
  return cliente;
}
// Normaliza e valida as parcelas de um pagamento (misto ou simples).
// Regras: soma das parcelas = total exato; dinheiro pode passar do
// valor aplicado (recebidoCentavos maior, ou parcela em dinheiro
// maior que o restante) e a diferença vira troco. Devolve parcelas
// com valorCentavos = valor APLICADO ao total.
function processarParcelas(body, totalCentavos) {
  const clienteIdPadrao = body?.clienteId ?? null;
  if (clienteIdPadrao !== null && !Number.isInteger(clienteIdPadrao))
    throw erroHttp(400, 'clienteId inválido.');
  if (Array.isArray(body?.parcelas) && body.parcelas.length > 20)
    throw erroHttp(400, 'Máximo de 20 parcelas por pagamento.');
  if (totalCentavos === 0) {
    if (Array.isArray(body?.parcelas) && body.parcelas.length)
      throw erroHttp(400, 'Total zerado não aceita parcelas de pagamento.');
    return { parcelas: [], trocoCentavos: 0, clienteId: clienteIdPadrao };
  }
  let brutas;
  if (Array.isArray(body?.parcelas) && body.parcelas.length) {
    brutas = body.parcelas.map(pg => ({
      forma: String(pg?.forma || '').toUpperCase(),
      valorCentavos: pg?.valorCentavos,
      recebidoCentavos: pg?.recebidoCentavos ?? null,
      clienteId: pg?.clienteId ?? clienteIdPadrao,
    }));
  } else {
    // Fechamento simples antigo (uma forma) continua funcionando,
    // agora em centavos: {formaPagamento, recebidoCentavos}.
    const forma = String(body?.formaPagamento || 'DINHEIRO').toUpperCase();
    brutas = [{
      forma, valorCentavos: totalCentavos,
      recebidoCentavos: forma === 'DINHEIRO' ? (body?.recebidoCentavos ?? null) : null,
      clienteId: clienteIdPadrao,
    }];
    if (forma === 'DINHEIRO' && (body?.recebidoCentavos === undefined || body?.recebidoCentavos === null))
      throw erroHttp(400, `Informe o valor recebido em dinheiro (total ${fmtCentavos(totalCentavos)}).`);
  }
  for (const pg of brutas) {
    if (!FORMAS_PAGAMENTO.includes(pg.forma))
      throw erroHttp(400, `Forma de pagamento inválida: ${pg.forma || '(vazia)'}. Use DINHEIRO, PIX, DEBITO, CREDITO ou FIADO.`);
    if (!ehCentavosValido(pg.valorCentavos, { permitirZero: false }))
      throw erroHttp(400, 'Cada parcela precisa de valorCentavos inteiro maior que zero.');
    if (pg.recebidoCentavos !== null && !ehCentavosValido(pg.recebidoCentavos))
      throw erroHttp(400, 'recebidoCentavos precisa ser inteiro maior ou igual a zero.');
    if (pg.recebidoCentavos !== null && pg.forma !== 'DINHEIRO')
      throw erroHttp(400, 'Valor recebido/troco só faz sentido em parcela DINHEIRO.');
    if (pg.clienteId !== null && pg.clienteId !== undefined && !Number.isInteger(pg.clienteId))
      throw erroHttp(400, 'clienteId da parcela inválido.');
    // Cliente vinculado em qualquer parcela precisa ser DESTE bar
    // (antes, parcela PIX aceitava cliente de outro tenant/inexistente).
    if (pg.clienteId && !db.prepare('SELECT id FROM clientes WHERE id=? AND estabelecimento_id=?')
        .get(pg.clienteId, estabAtual()))
      throw erroHttp(400, 'Cliente vinculado não encontrado neste estabelecimento.');
  }
  const soma = brutas.reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  let trocoCentavos = 0;
  if (soma < totalCentavos)
    throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, menos que o total ${fmtCentavos(totalCentavos)}.`);
  if (soma > totalCentavos) {
    // Só o dinheiro pode exceder (troco). Se já veio recebidoCentavos,
    // a soma precisa ser exata para não contar troco duas vezes.
    if (brutas.some(pg => pg.recebidoCentavos !== null))
      throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, mais que o total ${fmtCentavos(totalCentavos)}. Ajuste os valores.`);
    const excesso = soma - totalCentavos;
    const dinheiro = [...brutas].reverse().find(pg => pg.forma === 'DINHEIRO' && pg.valorCentavos >= excesso);
    if (!dinheiro)
      throw erroHttp(400, `Parcelas somam ${fmtCentavos(soma)}, mais que o total ${fmtCentavos(totalCentavos)}. Só dinheiro pode exceder (troco).`);
    dinheiro.recebidoCentavos = dinheiro.valorCentavos;
    dinheiro.valorCentavos -= excesso;
    trocoCentavos += excesso;
    dinheiro.trocoJaContado = true; // o laço abaixo não conta de novo
    if (dinheiro.valorCentavos === 0) brutas.splice(brutas.indexOf(dinheiro), 1); // dinheiro era só troco
  }
  for (const pg of brutas) {
    if (pg.forma === 'DINHEIRO' && pg.recebidoCentavos !== null) {
      if (pg.recebidoCentavos < pg.valorCentavos)
        throw erroHttp(400, `Valor recebido em dinheiro (${fmtCentavos(pg.recebidoCentavos)}) menor que a parcela (${fmtCentavos(pg.valorCentavos)}).`);
      if (!pg.trocoJaContado) trocoCentavos += pg.recebidoCentavos - pg.valorCentavos;
    }
  }
  const fiado = brutas.filter(pg => pg.forma === 'FIADO').reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  const clienteId = (brutas.find(pg => pg.forma === 'FIADO') || {}).clienteId ?? clienteIdPadrao;
  if (fiado > 0) validarFiado(clienteId, fiado);
  return {
    parcelas: brutas.map(pg => ({
      forma: pg.forma, valorCentavos: pg.valorCentavos,
      recebidoCentavos: pg.recebidoCentavos,
      trocoCentavos: pg.forma === 'DINHEIRO' && pg.recebidoCentavos !== null
        ? Math.max(0, pg.recebidoCentavos - pg.valorCentavos) : 0,
      clienteId: pg.forma === 'FIADO' ? clienteId : (pg.clienteId ?? null),
    })),
    trocoCentavos, clienteId,
  };
}
// Grava as parcelas e alimenta o caixa (fiado NÃO entra no caixa;
// entra depois, na baixa). Chamar dentro de transação.
function gravarParcelas(numero, parcelas, tipo, extras, login) {
  const ins = db.prepare(`INSERT INTO pagamentos
    (comanda_numero, cliente_id, forma, valorCentavos, recebidoCentavos, trocoCentavos,
     tipo, subtotalCentavos, taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id, grupo_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const grupoId = crypto.randomUUID(); // um ato de pagamento = um grupo
  const ids = [];
  for (const pg of parcelas) {
    const r = ins.run(numero, pg.clienteId ?? null, pg.forma, pg.valorCentavos,
      pg.recebidoCentavos ?? null, pg.trocoCentavos || 0, tipo,
      extras.subtotalCentavos ?? null, extras.taxaServicoCentavos ?? null,
      extras.descontoCentavos ?? null, login, agora(), estabAtual(), grupoId);
    ids.push(Number(r.lastInsertRowid));
  }
  const noCaixa = parcelas.filter(pg => pg.forma !== 'FIADO').reduce((s2, pg) => s2 + pg.valorCentavos, 0);
  if (noCaixa > 0)
    setConfig('totalCaixaCentavos', String((parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0) + noCaixa));
  return ids;
}
// Taxa de serviço de um fechamento/pagamento: % ajustável ou valor
// fixo em centavos; sem nada, vale o padrão das configurações.
function calcularTaxa(body, subtotalCentavos) {
  if (body?.usarTaxa === false) return { taxaCentavos: 0, percentual: 0 };
  if (body?.taxaServicoCentavos !== undefined && body?.taxaServicoCentavos !== null) {
    if (!ehCentavosValido(body.taxaServicoCentavos))
      throw erroHttp(400, 'taxaServicoCentavos precisa ser inteiro maior ou igual a zero.');
    if (body.taxaServicoCentavos > subtotalCentavos)
      throw erroHttp(400, `Taxa de serviço fixa (${fmtCentavos(body.taxaServicoCentavos)}) maior que o subtotal (${fmtCentavos(subtotalCentavos)}).`);
    return { taxaCentavos: body.taxaServicoCentavos, percentual: null };
  }
  const percentual = body?.taxaServicoPercentual ?? configCasa().taxaServicoPadraoPercentual;
  if (typeof percentual !== 'number' || !Number.isFinite(percentual) || percentual < 0 || percentual > 100)
    throw erroHttp(400, 'Taxa de serviço percentual inválida: entre 0 e 100.');
  return { taxaCentavos: percentualEmCentavos(subtotalCentavos, percentual), percentual };
}
function descontoValido(body, maximoCentavos) {
  const desc = body?.descontoCentavos ?? 0;
  if (!ehCentavosValido(desc) || desc > maximoCentavos)
    throw erroHttp(400, `Desconto inválido: deve ser entre R$ 0,00 e ${fmtCentavos(maximoCentavos)} (em centavos inteiros).`);
  return desc;
}

const opcoesDe = (p) => {
  try { return p.opcoes ? JSON.parse(p.opcoes) : []; } catch { return []; }
};
// A opção escolhida fica no obs ("Opção: X" ou "Opção: X | livre");
// aqui ela é lida de volta (recentes, rodada, última mistura).
const opcaoDoItem = (item) => {
  const m = /^Opção: ([^|]+?)(?: \||$)/.exec(String(item?.obs || ''));
  return m ? m[1].trim() : '';
};
// v3: grava a última mistura do autor p/ o produto (sem apagar o
// favorito). Lançamento sem opção não apaga mistura anterior.
function gravarUltimaOpcao(usuarioId, estabelecimentoId, produtoId, opcao) {
  if (!opcao) return;
  db.prepare(`INSERT INTO preferencias_produto
      (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
      VALUES (?,?,?,0,?,?)
    ON CONFLICT(usuario_id, produto_id) DO UPDATE SET
      estabelecimento_id=excluded.estabelecimento_id,
      ultima_opcao=excluded.ultima_opcao, atualizado_em=excluded.atualizado_em`)
    .run(usuarioId, estabelecimentoId, produtoId, opcao, agora());
}
const rodadaIdValido = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(v);

// Lançar item — transação: baixa estoque + salva item + histórico.
// Produto com opções (Gin, Whisky, Vodka, Caipira): a escolha é
// OBRIGATÓRIA — sem opção válida, o lançamento é recusado (400).
// A opção fica no obs do item e viaja com ele na transferência.
//
// FASE 3 — idempotência (fila offline do aparelho): o cliente pode
// enviar chaveIdempotencia (UUID gerado no celular, um por lançamento,
// inclusive no lançamento online normal). A chave é registrada por
// usuário na MESMA transação do item+estoque. Se a mesma chave chegar
// de novo (a rede caiu depois que o servidor gravou, ou a fila
// reenviou ao reconectar), o servidor devolve o resultado original
// (200, duplicado:true, mesmo itemId) SEM duplicar o item nem baixar
// o estoque de novo — mesmo que a comanda já tenha fechado depois.
// Só lançamento que DEU CERTO grava a chave: erro de negócio (comanda
// fechada/juntada, produto inativo, sem estoque, opção inválida) não
// grava nada, então tentar de novo reavalia a situação do momento
// (ex.: estoque reposto) e continua erro enquanto a causa existir.
// Sem chave (cliente antigo), o comportamento é o de antes.
const chaveIdempotenciaValida = (chave) =>
  typeof chave === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(chave);

// v3.1.1: idempotência de PAGAMENTO (fechar e pagamento parcial).
// Cenário real: o caixa confirma, a internet cai antes da resposta
// e ele repete — sem chave, a repetição caía em erro ambíguo
// ("comanda fechada"/"item já pago") e ele não sabia se cobrou.
// Com chaveIdempotencia (gerada pelo aparelho por tentativa de
// confirmação), a repetição devolve o RESULTADO original com
// duplicado:true, sem gravar pagamento de novo. Reuso da chave em
// outra operação/comanda = 409 claro. Sem chave: comportamento
// antigo (cliente antigo não quebra).
function operacaoJaFeita(req, tipo, numero) {
  const bruta = req.body?.chaveIdempotencia;
  const chave = (bruta === undefined || bruta === null || bruta === '') ? null : bruta;
  if (chave === null) return { chave: null };
  if (!chaveIdempotenciaValida(chave)) return { erro: 'Chave de idempotência inválida.' };
  const ja = db.prepare('SELECT * FROM operacoes_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
    .get(req.usuario.login, chave, estabAtual());
  if (!ja) return { chave };
  if (ja.tipo !== tipo || ja.comanda_numero !== Number(numero))
    return { erro409: 'Chave de idempotência já usada em outra operação. Gere uma nova chave.' };
  let resultado = null;
  try { resultado = JSON.parse(ja.resultado); } catch { /* resultado ilegível: devolve ok genérico */ }
  return { chave, duplicado: true, resultado };
}
function gravarOperacaoIdempotente(req, chave, tipo, numero, resultado) {
  if (!chave) return;
  db.prepare(`INSERT OR IGNORE INTO operacoes_idempotentes
    (usuario_login, chave, tipo, comanda_numero, resultado, criado_em, estabelecimento_id)
    VALUES (?,?,?,?,?,?,?)`)
    .run(req.usuario.login, chave, tipo, Number(numero),
      JSON.stringify(resultado), agora(), estabAtual());
}
function registrarRotasComandas(app) {
app.get('/api/comandas', auth, (req, res) => {
  const status = req.query.status || 'ABERTA';
  // Portaria abre/consulta ABERTAS; valores de fechadas são do caixa.
  if (req.usuario.perfil === 'PORTARIA' && status !== 'ABERTA')
    return res.status(403).json({ erro: 'Acesso negado: a portaria consulta apenas comandas abertas.' });
  let lista = db.prepare('SELECT * FROM comandas WHERE status=? AND estabelecimento_id=? ORDER BY numero').all(status, estabAtual());
  // Garçom consulta abertas de todos (precisa trabalhar); fechadas só as dele.
  // "Dele" = abriu OU lançou item nela — depois da regra da portaria o
  // responsável da abertura é a portaria, não o garçom.
  if (ehGarcom(req.usuario) && status === 'FECHADA') {
    const minhas = new Set(db.prepare(
      `SELECT DISTINCT comanda_numero FROM itens WHERE estabelecimento_id=? AND lancadoPor=?`)
      .all(estabAtual(), req.usuario.login).map(r => r.comanda_numero));
    lista = lista.filter(c => c.responsavel === req.usuario.login || minhas.has(c.numero));
  }
  res.json(lista.map(c => comandaComItens(c.numero)));
});

app.get('/api/comandas/:numero', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (req.usuario.perfil === 'PORTARIA' && c.status !== 'ABERTA')
    return res.status(403).json({ erro: 'Acesso negado: a portaria consulta apenas comandas abertas.' });
  if (ehGarcom(req.usuario) && c.status === 'FECHADA') {
    const lancei = db.prepare('SELECT count(*) n FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND lancadoPor=?').get(c.numero, estabAtual(), req.usuario.login).n > 0;
    if (c.responsavel !== req.usuario.login && !lancei)
      return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  }
  res.json(c);
});

app.post('/api/comandas', auth, exigir('PORTARIA', 'CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const { tipo, cliente, obs, clienteId } = req.body || {};
  if (tipo !== undefined && tipo !== null && typeof tipo !== 'string')
    return res.status(400).json({ erro: 'Tipo de comanda inválido.' });
  if (clienteId !== undefined && clienteId !== null && !Number.isInteger(clienteId))
    return res.status(400).json({ erro: 'clienteId inválido.' });
  if (!textoCurto(cliente, 80) || !textoCurto(obs, 200))
    return res.status(400).json({ erro: 'Nome/identificação até 80 caracteres e observação até 200.' });
  if (clienteId !== undefined && clienteId !== null
      && !db.prepare('SELECT id FROM clientes WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(clienteId, estabAtual()))
    return res.status(400).json({ erro: 'Cliente vinculado não encontrado ou inativo.' });
  // Responsável é SEMPRE o usuário logado — igual ao Java corrigido.
  const r = db.prepare(`INSERT INTO comandas
    (tipo, cliente, responsavel, obs, abertura, status, descontoCentavos, formaPagamento, totalFinalCentavos, clienteId, estabelecimento_id)
    VALUES (?,?,?,?,?, 'ABERTA', 0, '', 0, ?, ?)`).run(
      ['MESA', 'QUARTO', 'BALCAO', 'CLIENTE'].includes((tipo || '').toUpperCase()) ? tipo.toUpperCase() : 'MESA',
      cliente || '', req.usuario.login, obs || '', agora(), clienteId ?? null, estabAtual());
  registrar(`Comanda #${r.lastInsertRowid} aberta por ${req.usuario.login}`);
  res.status(201).json(comandaComItens(r.lastInsertRowid));
});

// Opções de acompanhamento do produto (coluna produtos.opcoes, JSON).
// [] = produto sem opção (lança direto).
app.post('/api/comandas/:numero/itens', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const chaveBruta = req.body?.chaveIdempotencia;
  const chave = (chaveBruta === undefined || chaveBruta === null || chaveBruta === '') ? null : chaveBruta;
  if (chave !== null && !chaveIdempotenciaValida(chave))
    return res.status(400).json({ erro: 'Chave de idempotência inválida.' });
  // v3: rodadaId (um por confirmação do garçom) agrupa os itens da
  // mesma rodada p/ "repetir rodada". Opcional (cliente antigo/offline).
  const rodadaBruta = req.body?.rodadaId;
  const rodadaId = (rodadaBruta === undefined || rodadaBruta === null || rodadaBruta === '') ? null : rodadaBruta;
  if (rodadaId !== null && !rodadaIdValido(rodadaId))
    return res.status(400).json({ erro: 'rodadaId inválido.' });
  if (chave) {
    // Dedupe ANTES das validações de negócio: o lançamento já entrou;
    // o reenvio é só a confirmação que se perdeu no caminho. Mas a
    // chave precisa ser DO MESMO lançamento: reuso em outra comanda/
    // produto é erro claro (409), não "sucesso" sem lançar nada; e
    // item já desfeito/cancelado não volta como sucesso.
    const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
      .get(req.usuario.login, chave, estabAtual());
    if (ja) {
      if (ja.comanda_numero !== Number(req.params.numero)
          || (Number.isInteger(req.body?.produtoId) && ja.produto_id !== req.body.produtoId))
        return res.status(409).json({ erro: 'Chave de idempotência já usada em outro lançamento. Gere uma nova chave.' });
      const itemJa = db.prepare('SELECT status FROM itens WHERE id=? AND estabelecimento_id=?')
        .get(ja.item_id, estabAtual());
      if (!itemJa || itemJa.status !== 'ATIVO')
        return res.status(409).json({ erro: 'Este lançamento já foi desfeito ou cancelado.' });
      return res.status(200).json({
        ok: true, duplicado: true, itemId: ja.item_id,
        comanda: comandaComItens(ja.comanda_numero),
      });
    }
  }
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  if (!c) {
    // Mensagem distingue o motivo p/ a fila offline marcar a falha:
    // comanda que existe mas não está aberta (fechada/juntada/
    // cancelada) é erro de negócio claro, não "não encontrada".
    const existe = db.prepare('SELECT numero, status FROM comandas WHERE numero=? AND estabelecimento_id=?').get(req.params.numero, estabAtual());
    if (existe)
      return res.status(409).json({ erro: `Comanda #${existe.numero} não está aberta (status ${existe.status}). O item não foi lançado.` });
    return res.status(404).json({ erro: 'Comanda não encontrada.' });
  }
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND ativo=1 AND estabelecimento_id=?').get(req.body?.produtoId, estabAtual());
  if (!p) return res.status(404).json({ erro: 'Produto inválido ou inativo.' });
  const qtd = Number(req.body?.qtd);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 1000)
    return res.status(400).json({ erro: 'Quantidade inválida: inteiro de 1 a 1000.' });
  if ((req.body?.opcao !== undefined && req.body?.opcao !== null && typeof req.body.opcao !== 'string')
      || (req.body?.obs !== undefined && req.body?.obs !== null && typeof req.body.obs !== 'string'))
    return res.status(400).json({ erro: 'Opção e observação precisam ser texto.' });
  const opcoes = opcoesDe(p);
  const opcao = (req.body?.opcao || '').trim();
  if (opcoes.length > 0 && !opcoes.includes(opcao))
    return res.status(400).json({ erro: `Escolha uma opção para ${p.nome}: ${opcoes.join(', ')}.` });
  const obsLivre = (req.body?.obs || '').trim();
  if (obsLivre.length > 200) return res.status(400).json({ erro: 'Observação do item até 200 caracteres.' });
  const obs = opcao ? `Opção: ${opcao}` + (obsLivre ? ` | ${obsLivre}` : '') : obsLivre;
  if (controlaEstoque(p) && p.estoque < qtd)
    return res.status(400).json({ erro: `Estoque insuficiente! Tem ${p.estoque} em estoque.` });
  try {
    const tx = db.transaction(() => {
      // Reconfere a chave dentro da transação (a PK usuario+chave é a
      // trava final: dois envios simultâneos nunca gravam dois itens).
      if (chave) {
        const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
          .get(req.usuario.login, chave, estabAtual());
        if (ja) return { itemId: ja.item_id, duplicado: true };
      }
      if (controlaEstoque(p)) db.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=? AND estabelecimento_id=?').run(qtd, p.id, estabAtual());
      const r = db.prepare(`INSERT INTO itens
        (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, rodada_id, baixou_estoque)
        VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`).run(c.numero, p.id, qtd, p.precoCentavos, obs, req.usuario.login, agora(), estabAtual(), rodadaId, controlaEstoque(p) ? 1 : 0);
      const itemId = Number(r.lastInsertRowid);
      gravarUltimaOpcao(req.usuario.id, estabAtual(), p.id, opcao);
      if (chave)
        db.prepare(`INSERT INTO lancamentos_idempotentes
          (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
          VALUES (?,?,?,?,?,?,?)`).run(req.usuario.login, chave, itemId, c.numero, p.id, agora(), estabAtual());
      registrar(`Item ${qtd}x ${p.nome} lançado na comanda #${c.numero} por ${req.usuario.login}${obs ? ' | ' + obs : ''}`);
      return { itemId, duplicado: false };
    });
    const resultado = tx();
    res.status(resultado.duplicado ? 200 : 201).json({
      ok: true, duplicado: resultado.duplicado, itemId: resultado.itemId, rodadaId,
      comanda: comandaComItens(c.numero),
    });
  } catch (e) {
    logErro('Falha ao lançar item (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao lançar item (transação revertida).' });
  }
});

// Cancelar — motivo obrigatório, devolve estoque, em transação.
app.post('/api/itens/:id/cancelar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND status=? AND estabelecimento_id=?').get(req.params.id, 'ATIVO', estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item não encontrado ou já cancelado.' });
  if (item.pago) return res.status(400).json({ erro: 'Item já pago em pagamento parcial não pode ser cancelado.' });
  // Venda FECHADA não se cancela por aqui: mexeria em caixa, comissão,
  // estoque e fiado sem ajustar nenhum deles. Estorno é fluxo próprio.
  const comandaItem = db.prepare('SELECT status FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(item.comanda_numero, estabAtual());
  if (!comandaItem || comandaItem.status !== 'ABERTA')
    return res.status(409).json({ erro: 'A comanda já está fechada e o item não pode ser cancelado.' });
  if (req.body?.motivo !== undefined && req.body?.motivo !== null && typeof req.body.motivo !== 'string')
    return res.status(400).json({ erro: 'Motivo do cancelamento precisa ser texto.' });
  const motivo = (req.body?.motivo || '').trim();
  if (!motivo) return res.status(400).json({ erro: 'Motivo do cancelamento é obrigatório.' });
  if (motivo.length > 200) return res.status(400).json({ erro: 'Motivo do cancelamento até 200 caracteres.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(item.produto_id, estabAtual());
  try {
    db.transaction(() => {
      if (item.baixou_estoque === 1 || (item.baixou_estoque == null && p && controlaEstoque(p)))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?').run(item.qtd, p.id, estabAtual());
      db.prepare("UPDATE itens SET status='CANCELADO', cancelado_em=? WHERE id=? AND estabelecimento_id=?").run(agora(), item.id, estabAtual());
      registrar(`Item #${item.id} ${item.qtd}x ${p.nome} CANCELADO na comanda #${item.comanda_numero} | Motivo: ${motivo} | Por: ${req.usuario.login}`);
    })();
    res.json({ ok: true });
  } catch (e) {
    logErro('Falha ao cancelar (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao cancelar (transação revertida).' });
  }
});

}
function registrarTransferirJuntar(app) {
app.post('/api/comandas/:numero/transferir', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.body?.destinoNumero, 'ABERTA', estabAtual());
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND comanda_numero=? AND status=? AND estabelecimento_id=?').get(req.body?.itemId, origem.numero, 'ATIVO', estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item inválido.' });
  if (item.pago) return res.status(400).json({ erro: 'Item já pago em pagamento parcial não pode ser transferido.' });
  const qtd = Number(req.body?.qtd);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > item.qtd) return res.status(400).json({ erro: 'Quantidade inválida.' });
  try {
    db.transaction(() => {
      if (qtd === item.qtd) db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=? AND estabelecimento_id=?").run(item.id, estabAtual());
      else db.prepare('UPDATE itens SET qtd=qtd-? WHERE id=? AND estabelecimento_id=?').run(qtd, item.id, estabAtual());
      db.prepare(`INSERT INTO itens
        (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque)
        VALUES (?,?,?,?,?,'ATIVO',?,?,?,?)`).run(dest.numero, item.produto_id, qtd, item.precoUnitCentavos,
          // " | " separa da opção: opcaoDoItem lê "Opção: X" limpo.
          (item.obs ? item.obs + ' | ' : '') + `transferido da #${origem.numero}`,
          req.usuario.login, agora(), estabAtual(), item.baixou_estoque);
      registrar(`Transferência: ${qtd}x da comanda #${origem.numero} para #${dest.numero} por ${req.usuario.login}`);
    })();
    res.json({ ok: true, destino: comandaComItens(dest.numero) });
  } catch (e) {
    logErro('Falha ao transferir (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao transferir (transação revertida).' });
  }
});

// Juntar — move todos os itens ativos, preservando preço, em transação.
app.post('/api/comandas/:numero/juntar', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const origem = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.params.numero, 'ABERTA', estabAtual());
  const dest = db.prepare('SELECT * FROM comandas WHERE numero=? AND status=? AND estabelecimento_id=?').get(req.body?.destinoNumero, 'ABERTA', estabAtual());
  if (!origem || !dest || dest.numero === origem.numero)
    return res.status(404).json({ erro: 'Origem ou destino inválido.' });
  const ativos = db.prepare("SELECT * FROM itens WHERE comanda_numero=? AND status='ATIVO' AND estabelecimento_id=?").all(origem.numero, estabAtual());
  if (ativos.some(i => i.pago))
    return res.status(400).json({ erro: 'Comanda com item já pago em pagamento parcial não pode ser juntada.' });
  try {
    db.transaction(() => {
      for (const i of ativos) {
        db.prepare("UPDATE itens SET status='TRANSFERIDO' WHERE id=? AND estabelecimento_id=?").run(i.id, estabAtual());
        db.prepare(`INSERT INTO itens
          (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque, rodada_id)
          VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`).run(dest.numero, i.produto_id, i.qtd, i.precoUnitCentavos,
            (i.obs ? i.obs + ' | ' : '') + `juntado da #${origem.numero}`,
            i.lancadoPor, agora(), estabAtual(), i.baixou_estoque, i.rodada_id);
      }
      db.prepare("UPDATE comandas SET status='FECHADA', fechamento=?, formaPagamento=?, totalFinalCentavos=0 WHERE numero=? AND estabelecimento_id=?")
        .run(agora(), `JUNTADA A #${dest.numero}`, origem.numero, estabAtual());
      registrar(`Comandas juntadas: #${origem.numero} -> #${dest.numero} (${ativos.length} itens) por ${req.usuario.login}`);
    })();
    res.json({ ok: true, movidos: ativos.length });
  } catch (e) {
    logErro('Falha ao juntar (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao juntar (transação revertida).' });
  }
});

}
return { pagamentosDaComanda, nomeDoLogin, comandaComItens, controlaEstoque, saldoFiadoCentavos, validarFiado, processarParcelas, gravarParcelas, calcularTaxa, descontoValido, opcoesDe, opcaoDoItem, gravarUltimaOpcao, rodadaIdValido, chaveIdempotenciaValida, operacaoJaFeita, gravarOperacaoIdempotente, registrarRotasComandas, registrarTransferirJuntar };
};
