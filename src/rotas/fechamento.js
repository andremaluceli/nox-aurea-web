// src/rotas/fechamento.js — divisão, pagamento parcial e fechamento.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasFechamento(deps) {
const { agora, auth, calcularTaxa, comandaComItens, configCasa, configNfce, db, descontoValido, erroHttp, estabAtual, exigir, fmtCentavos, gravarOperacaoIdempotente, gravarParcelas, operacaoJaFeita, processarParcelas, registrar, tentarEmitirNfce, logErro } = deps;
function registrarRotasFechamento(app) {
// ---------------- Fechamento profissional (FASE 2) ----------------
// Divisão igual por pessoa: cálculo puro (não registra nada). O resto
// da divisão em centavos vai 1 centavo a mais para as primeiras
// pessoas, e os valores exatos são devolvidos/exibidos.
app.post('/api/comandas/:numero/divisao', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  const pessoas = Number(req.body?.pessoas);
  if (!Number.isInteger(pessoas) || pessoas < 1 || pessoas > 100)
    return res.status(400).json({ erro: 'Informe o número de pessoas (inteiro de 1 a 100).' });
  try {
    const { taxaCentavos, percentual } = calcularTaxa(req.body, c.subtotalRestanteCentavos);
    const descontoCentavos = descontoValido(req.body, c.subtotalRestanteCentavos + taxaCentavos);
    const totalCentavos = c.subtotalRestanteCentavos + taxaCentavos - descontoCentavos;
    const base = Math.floor(totalCentavos / pessoas);
    const resto = totalCentavos - base * pessoas;
    const valoresPorPessoaCentavos = Array.from({ length: pessoas }, (_, i) => base + (i < resto ? 1 : 0));
    res.json({
      numero: c.numero, pessoas, subtotalCentavos: c.subtotalRestanteCentavos,
      taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, totalCentavos, valoresPorPessoaCentavos,
      restoCentavos: resto,
    });
  } catch (e) { res.status(e.status || 500).json({ erro: e.message }); }
});

// Seleção de itens para divisão: valida e soma (itens ativos e ainda
// não pagos desta comanda). Compartilhado pelo cálculo e pelo
// pagamento parcial.
function selecionarItens(c, itemIds) {
  if (!Array.isArray(itemIds) || itemIds.length === 0)
    throw erroHttp(400, 'Selecione pelo menos um item.');
  const unicos = [...new Set(itemIds.map(Number))];
  const itens = unicos.map(id => c.itens.find(i => i.id === id));
  if (itens.some(i => !i || i.status !== 'ATIVO'))
    throw erroHttp(400, 'Seleção contém item que não está ativo nesta comanda.');
  if (itens.some(i => i.pago))
    throw erroHttp(400, 'Seleção contém item já pago em pagamento parcial.');
  return itens;
}
// Divisão por itens — só cálculo: subtotal da seleção + taxa
// proporcional (percentual vigente ou o informado) - desconto.
app.post('/api/comandas/:numero/divisao-itens', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  try {
    const itens = selecionarItens(c, req.body?.itemIds);
    const subtotalCentavos = itens.reduce((s2, i) => s2 + i.subtotalCentavos, 0);
    const { taxaCentavos, percentual } = calcularTaxa(req.body, subtotalCentavos);
    const descontoCentavos = descontoValido(req.body, subtotalCentavos + taxaCentavos);
    res.json({
      numero: c.numero,
      itens: itens.map(i => ({ id: i.id, produtoNome: i.produtoNome, qtd: i.qtd, precoUnitCentavos: i.precoUnitCentavos, subtotalCentavos: i.subtotalCentavos, obs: i.obs })),
      subtotalCentavos, taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, totalCentavos: subtotalCentavos + taxaCentavos - descontoCentavos,
    });
  } catch (e) { res.status(e.status || 500).json({ erro: e.message }); }
});

// Pagamento parcial da seleção (decisão FASE 2: cálculo E registro).
// Os itens selecionados ficam marcados como pagos; o fechamento
// depois cobra só o restante (subtotal/taxa dos itens não pagos).
// O totalFinal da comanda soma parciais + fechamento. Item pago não
// pode ser transferido/juntado/cancelado de novo pela seleção.
app.post('/api/comandas/:numero/pagamento-parcial', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  const op = operacaoJaFeita(req, 'PAGAMENTO_PARCIAL', req.params.numero);
  if (op.erro) return res.status(400).json({ erro: op.erro });
  if (op.erro409) return res.status(409).json({ erro: op.erro409 });
  if (op.duplicado) return res.status(200).json({ ...(op.resultado || { ok: true }), duplicado: true });
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  try {
    const itens = selecionarItens(c, req.body?.itemIds);
    const subtotalCentavos = itens.reduce((s2, i) => s2 + i.subtotalCentavos, 0);
    const { taxaCentavos } = calcularTaxa(req.body, subtotalCentavos);
    const descontoCentavos = descontoValido(req.body, subtotalCentavos + taxaCentavos);
    const totalCentavos = subtotalCentavos + taxaCentavos - descontoCentavos;
    const { parcelas, trocoCentavos, clienteId } = processarParcelas(req.body, totalCentavos);
    db.transaction(() => {
      const ids = gravarParcelas(c.numero, parcelas, 'PARCIAL_SELECAO',
        { subtotalCentavos, taxaServicoCentavos: taxaCentavos, descontoCentavos }, req.usuario.login);
      const marca = db.prepare('UPDATE itens SET pago=1, pagamentoId=? WHERE id=? AND estabelecimento_id=?');
      for (const i of itens) marca.run(ids[0] ?? null, i.id, estabAtual());
      if (clienteId) db.prepare('UPDATE comandas SET clienteId=? WHERE numero=? AND estabelecimento_id=?').run(clienteId, c.numero, estabAtual());
      registrar(`Pagamento parcial comanda #${c.numero}: ${itens.length} item(ns), total ${fmtCentavos(totalCentavos)} (${parcelas.map(pg => `${pg.forma} ${fmtCentavos(pg.valorCentavos)}`).join(' + ') || 'sem pagamento'}) por ${req.usuario.login}`);
    })();
    const resultadoParcial = {
      ok: true, subtotalCentavos, taxaServicoCentavos: taxaCentavos, descontoCentavos,
      totalCentavos, trocoCentavos, parcelas, comanda: comandaComItens(c.numero),
    };
    gravarOperacaoIdempotente(req, op.chave, 'PAGAMENTO_PARCIAL', c.numero, resultadoParcial);
    res.status(201).json(resultadoParcial);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    logErro('Falha no pagamento parcial (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha no pagamento parcial (transação revertida).' });
  }
});

// Fechar — taxa ajustável (% ou valor, padrão das configurações),
// desconto em centavos, pagamento simples ou misto (parcelas),
// fiado só com cliente e dentro do limite. Em transação.
app.post('/api/comandas/:numero/fechar', auth, exigir('CAIXA', 'ADMINISTRADOR'), async (req, res) => {
  const op = operacaoJaFeita(req, 'FECHAMENTO', req.params.numero);
  if (op.erro) return res.status(400).json({ erro: op.erro });
  if (op.erro409) return res.status(409).json({ erro: op.erro409 });
  if (op.duplicado) return res.status(200).json({ ...(op.resultado || { ok: true }), duplicado: true });
  const c = comandaComItens(Number(req.params.numero));
  if (!c || c.status !== 'ABERTA') return res.status(404).json({ erro: 'Comanda não encontrada ou fechada.' });
  // Comanda vazia (aberta por engano) ou só com itens de preço zero
  // fecha como SEM_PAGAMENTO total 0 — antes ficava presa para sempre.
  try {
    const subRestante = c.subtotalRestanteCentavos;
    const { taxaCentavos, percentual } = calcularTaxa(req.body, subRestante);
    const descontoCentavos = descontoValido(req.body, subRestante + taxaCentavos);
    const totalDevidoCentavos = subRestante + taxaCentavos - descontoCentavos;
    const { parcelas, trocoCentavos, clienteId } = processarParcelas(req.body, totalDevidoCentavos);
    const formas = [...new Set(parcelas.map(pg => pg.forma))];
    const forma = formas.length === 0 ? 'SEM_PAGAMENTO' : formas.length === 1 ? formas[0] : 'MISTO';
    const totalGeralCentavos = c.valorPagoParcialCentavos + totalDevidoCentavos;
    // Taxa/desconto totais da comanda somam parciais + fechamento.
    const taxaTotalCentavos = taxaCentavos + somaDistintaParciais(c, 'taxaServicoCentavos');
    const descontoTotalCentavos = descontoCentavos + somaDistintaParciais(c, 'descontoCentavos');
    db.transaction(() => {
      gravarParcelas(c.numero, parcelas, 'FECHAMENTO',
        { subtotalCentavos: subRestante, taxaServicoCentavos: taxaCentavos, descontoCentavos }, req.usuario.login);
      db.prepare(`UPDATE comandas SET status='FECHADA', fechamento=?, descontoCentavos=?,
        formaPagamento=?, totalFinalCentavos=?, taxaServicoCentavos=?, taxaServicoPercentual=?,
        clienteId=COALESCE(?, clienteId) WHERE numero=? AND estabelecimento_id=?`)
        .run(agora(), descontoTotalCentavos, forma, totalGeralCentavos,
          taxaTotalCentavos, percentual, clienteId ?? null, c.numero, estabAtual());
      registrar(`Comanda #${c.numero} FECHADA | Total ${fmtCentavos(totalGeralCentavos)}${c.valorPagoParcialCentavos ? ` (parcial já pago ${fmtCentavos(c.valorPagoParcialCentavos)}, agora ${fmtCentavos(totalDevidoCentavos)})` : ''} | ${parcelas.map(pg => `${pg.forma} ${fmtCentavos(pg.valorCentavos)}`).join(' + ') || forma} | Taxa ${fmtCentavos(taxaTotalCentavos)} | Desconto ${fmtCentavos(descontoTotalCentavos)} | Por: ${req.usuario.login}`);
    })();
    // NFC-e (se configurada e automática): tenta DEPOIS do fechamento
    // gravado. Falha/timeout marca erro na comanda e NÃO desfaz nada.
    let nfce = null;
    const cfgNfce = configNfce();
    if (cfgNfce.ativo && cfgNfce.emitirAutomaticoAoFechar)
      nfce = await tentarEmitirNfce(c.numero, estabAtual(), req.usuario.login);
    const resultadoFechar = {
      ok: true, nfce, totalCentavos: totalDevidoCentavos, totalGeralCentavos,
      subtotalCentavos: c.subtotalCentavos, subtotalRestanteCentavos: subRestante,
      taxaServicoCentavos: taxaCentavos, taxaServicoPercentual: percentual,
      descontoCentavos, trocoCentavos, forma, parcelas,
      imprimirAutomatico: configCasa().imprimirAutomaticoAoFechar,
      comanda: comandaComItens(c.numero),
    };
    gravarOperacaoIdempotente(req, op.chave, 'FECHAMENTO', c.numero, resultadoFechar);
    res.json(resultadoFechar);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    logErro('Falha ao fechar (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao fechar (transação revertida).' });
  }
});
// Taxa/desconto de um pagamento parcial são gravados em cada parcela
// dele; para somar sem duplicar, agrupa pelo grupo_id do ato (v3.1.0;
// legado sem grupo cai no agrupamento por data/valores).
function somaDistintaParciais(c, campo) {
  const vistos = new Set();
  let soma = 0;
  for (const pg of c.pagamentos.filter(x => x.tipo === 'PARCIAL_SELECAO')) {
    const chave = pg.grupo_id || [pg.data, pg.subtotalCentavos, pg.taxaServicoCentavos, pg.descontoCentavos].join('|');
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    soma += pg[campo] ?? 0;
  }
  return soma;
}

}
return { registrarRotasFechamento };
};
