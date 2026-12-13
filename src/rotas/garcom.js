// src/rotas/garcom.js — atalhos, rodada, desfazer e minhas vendas.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasGarcom(deps) {
const { DESFAZER_JANELA_MS, FUSO_SQL, agora, auth, chaveIdempotenciaValida, comandaComItens, controlaEstoque, crypto, dataLocalDe, db, erroHttp, estabAtual, exigir, fmtCentavos, gravarUltimaOpcao, mesLocalAtual, opcaoDoItem, percentualEmCentavos, registrar, taxaDoUsuario, logErro } = deps;
function registrarRotasGarcom(app) {
// ---------------- v3: atalhos do garçom (favoritos/recentes/mistura) ----------------
// Preferências POR USUÁRIO e POR ESTABELECIMENTO: favorito e última
// mistura de um garçom nunca aparecem para outro, nem em outro bar.
app.get('/api/garcom/atalhos', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const estabId = estabAtual();
  const favoritos = db.prepare(`SELECT pp.produto_id AS produtoId, p.nome AS produtoNome,
      p.categoria, p.precoCentavos, pp.ultima_opcao AS opcao
    FROM preferencias_produto pp
    JOIN produtos p ON p.id=pp.produto_id AND p.estabelecimento_id=pp.estabelecimento_id
    WHERE pp.usuario_id=? AND pp.estabelecimento_id=? AND pp.favorito=1 AND p.ativo=1
    ORDER BY pp.atualizado_em DESC, p.nome`).all(req.usuario.id, estabId);
  // Recentes reais: últimos itens ATIVOS lançados pelo próprio usuário
  // (cancelado/transferido fora), agrupados por produto+opção, máx. 8.
  // qtd = quantidade do lançamento mais recente daquele produto+opção.
  const recentes = [];
  const vistos = new Set();
  const ultimos = db.prepare(`SELECT i.produto_id, i.qtd, i.obs, i.hora, p.nome AS produtoNome
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.estabelecimento_id=? AND i.lancadoPor=? AND i.status='ATIVO' AND p.ativo=1
    ORDER BY i.id DESC LIMIT 200`).all(estabId, req.usuario.login);
  for (const i of ultimos) {
    const opcao = opcaoDoItem(i);
    const chaveGrupo = i.produto_id + '|' + opcao;
    if (vistos.has(chaveGrupo)) continue;
    vistos.add(chaveGrupo);
    recentes.push({ produtoId: i.produto_id, produtoNome: i.produtoNome, opcao, qtd: i.qtd, ultimaEm: i.hora });
    if (recentes.length >= 8) break;
  }
  const ultimasMisturas = {};
  for (const r of db.prepare(`SELECT pp.produto_id, pp.ultima_opcao FROM preferencias_produto pp
      JOIN produtos p ON p.id=pp.produto_id AND p.estabelecimento_id=pp.estabelecimento_id
      WHERE pp.usuario_id=? AND pp.estabelecimento_id=? AND pp.ultima_opcao IS NOT NULL
        AND pp.ultima_opcao<>'' AND p.ativo=1`).all(req.usuario.id, estabId))
    ultimasMisturas[r.produto_id] = r.ultima_opcao;
  res.json({ favoritos, recentes, ultimasMisturas });
});
app.post('/api/garcom/favoritos/:produtoId', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const produto = db.prepare('SELECT * FROM produtos WHERE id=? AND ativo=1 AND estabelecimento_id=?')
    .get(Number(req.params.produtoId), estabAtual());
  if (!produto) return res.status(404).json({ erro: 'Produto não encontrado.' });
  let favorito;
  if (req.body?.favorito === undefined) {
    const atual = db.prepare('SELECT favorito FROM preferencias_produto WHERE usuario_id=? AND produto_id=?')
      .get(req.usuario.id, produto.id);
    favorito = !(atual && atual.favorito);
  } else if (typeof req.body.favorito === 'boolean') favorito = req.body.favorito;
  else return res.status(400).json({ erro: 'Informe favorito como true ou false (ou omita para alternar).' });
  db.prepare(`INSERT INTO preferencias_produto
      (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
      VALUES (?,?,?,?,NULL,?)
    ON CONFLICT(usuario_id, produto_id) DO UPDATE SET
      estabelecimento_id=excluded.estabelecimento_id,
      favorito=excluded.favorito, atualizado_em=excluded.atualizado_em`)
    .run(req.usuario.id, estabAtual(), produto.id, favorito ? 1 : 0, agora());
  res.json({ ok: true, produtoId: produto.id, favorito });
});

// ---------------- v3: última rodada / repetir rodada ----------------
// Última rodada ATIVA lançada pelo próprio usuário na comanda:
// agrupa por rodada_id; item legado (sem rodada_id) agrupa pela
// mesma hora do lançamento mais recente. Preços são os ATUAIS do
// catálogo (repetir relança pelo preço de hoje).
function ultimaRodadaDoAutor(numero, login, estabelecimentoId) {
  const itens = db.prepare(`SELECT i.*, p.nome AS produtoNome, p.precoCentavos AS precoAtualCentavos,
      p.ativo AS produtoAtivo, p.opcoes AS produtoOpcoes, p.estoque AS produtoEstoque, p.categoria
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.comanda_numero=? AND i.estabelecimento_id=? AND i.status='ATIVO' AND i.lancadoPor=?
    ORDER BY i.id DESC`).all(numero, estabelecimentoId, login);
  if (!itens.length) return null;
  const topo = itens[0];
  const grupo = topo.rodada_id
    ? itens.filter(i => i.rodada_id === topo.rodada_id)
    : itens.filter(i => !i.rodada_id && i.hora === topo.hora);
  const agregados = new Map();
  for (const i of grupo) {
    const opcao = opcaoDoItem(i);
    const k = i.produto_id + '|' + opcao;
    if (!agregados.has(k)) agregados.set(k, {
      produtoId: i.produto_id, produtoNome: i.produtoNome, opcao, qtd: 0,
      precoUnitCentavos: i.precoAtualCentavos, produtoAtivo: !!i.produtoAtivo,
      produtoOpcoes: i.produtoOpcoes, produtoEstoque: i.produtoEstoque, categoria: i.categoria,
    });
    agregados.get(k).qtd += i.qtd;
  }
  const lista = [...agregados.values()].map(a => ({
    ...a, subtotalCentavos: a.qtd * a.precoUnitCentavos,
  }));
  return {
    rodadaId: topo.rodada_id || null, ultimaEm: topo.hora, itens: lista,
    totalCentavos: lista.reduce((s2, a) => s2 + a.subtotalCentavos, 0),
  };
}
app.get('/api/comandas/:numero/ultima-rodada', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const numero = Number(req.params.numero);
  const c = db.prepare('SELECT numero FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabAtual());
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  const rodada = ultimaRodadaDoAutor(numero, req.usuario.login, estabAtual());
  if (!rodada)
    return res.status(404).json({ erro: 'Você ainda não lançou nenhuma rodada ativa nesta comanda.' });
  res.json({
    ok: true, comandaNumero: numero, rodadaId: rodada.rodadaId, ultimaEm: rodada.ultimaEm,
    itens: rodada.itens.map(({ produtoAtivo, produtoOpcoes, produtoEstoque, categoria, ...resto }) => resto),
    totalCentavos: rodada.totalCentavos,
  });
});
app.post('/api/comandas/:numero/repetir-rodada', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const chave = req.body?.chaveIdempotencia;
  if (!chaveIdempotenciaValida(chave))
    return res.status(400).json({ erro: 'chaveIdempotencia é obrigatória para repetir a rodada.' });
  const numero = Number(req.params.numero);
  // Dedupe antes das validações: reenvio devolve a rodada já lançada.
  const ja = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
    .get(req.usuario.login, chave, estabAtual());
  if (ja) {
    if (ja.comanda_numero !== numero)
      return res.status(409).json({ erro: 'Chave de idempotência já usada em outra comanda. Gere uma nova chave.' });
    const primeiro = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
      .get(ja.item_id, estabAtual());
    if (!primeiro || primeiro.status !== 'ATIVO')
      return res.status(409).json({ erro: 'Esta rodada já foi desfeita ou cancelada.' });
    const itensRodada = primeiro && primeiro.rodada_id
      ? db.prepare(`SELECT * FROM itens WHERE rodada_id=? AND lancadoPor=? AND estabelecimento_id=? ORDER BY id`)
          .all(primeiro.rodada_id, req.usuario.login, estabAtual())
      : (primeiro ? [primeiro] : []);
    return res.json({
      ok: true, duplicado: true, rodadaId: primeiro?.rodada_id || null,
      itens: itensRodada.map(i => ({ itemId: i.id, produtoId: i.produto_id, qtd: i.qtd, opcao: opcaoDoItem(i) })),
      totalCentavos: itensRodada.reduce((s2, i) => s2 + i.qtd * i.precoUnitCentavos, 0),
      comanda: comandaComItens(ja.comanda_numero),
    });
  }
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(numero, estabAtual());
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (c.status !== 'ABERTA')
    return res.status(409).json({ erro: `Comanda #${c.numero} não está aberta (status ${c.status}). A rodada não foi repetida.` });
  const rodada = ultimaRodadaDoAutor(numero, req.usuario.login, estabAtual());
  if (!rodada)
    return res.status(404).json({ erro: 'Você ainda não lançou nenhuma rodada ativa nesta comanda.' });
  // Valida TUDO antes de gravar (tudo ou nada): produto ativo, opção
  // ainda válida e estoque total por produto.
  const estoqueNecessario = new Map();
  for (const a of rodada.itens) {
    if (!a.produtoAtivo)
      return res.status(409).json({ erro: `${a.produtoNome} está inativo e a rodada não foi repetida.` });
    const opcoes = (() => { try { return a.produtoOpcoes ? JSON.parse(a.produtoOpcoes) : []; } catch { return []; } })();
    if (opcoes.length > 0 && !opcoes.includes(a.opcao))
      return res.status(409).json({ erro: `A opção "${a.opcao}" não existe mais para ${a.produtoNome}. A rodada não foi repetida.` });
    if (a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO')
      estoqueNecessario.set(a.produtoId, (estoqueNecessario.get(a.produtoId) || 0) + a.qtd);
  }
  for (const [produtoId, qtd] of estoqueNecessario) {
    const a = rodada.itens.find(x => x.produtoId === produtoId);
    if (a.produtoEstoque < qtd)
      return res.status(400).json({ erro: `Estoque insuficiente para repetir a rodada: ${a.produtoNome} tem ${a.produtoEstoque} em estoque e a rodada precisa de ${qtd}. Nada foi lançado.` });
  }
  try {
    const resultado = db.transaction(() => {
      const jaTx = db.prepare('SELECT * FROM lancamentos_idempotentes WHERE usuario_login=? AND chave=? AND estabelecimento_id=?')
        .get(req.usuario.login, chave, estabAtual());
      if (jaTx) return { duplicado: true, itemId: jaTx.item_id, comandaNumero: jaTx.comanda_numero };
      const novoRodadaId = crypto.randomUUID();
      const lancados = [];
      for (const a of rodada.itens) {
        if (a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO')
          db.prepare('UPDATE produtos SET estoque=estoque-? WHERE id=? AND estabelecimento_id=?')
            .run(a.qtd, a.produtoId, estabAtual());
        const obs = a.opcao ? `Opção: ${a.opcao}` : '';
        const r = db.prepare(`INSERT INTO itens
          (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, rodada_id, baixou_estoque)
          VALUES (?,?,?,?,?,'ATIVO',?,?,?,?,?)`)
          .run(numero, a.produtoId, a.qtd, a.precoUnitCentavos, obs, req.usuario.login, agora(), estabAtual(), novoRodadaId,
            a.categoria !== 'QUARTO' && a.categoria !== 'SERVICO' ? 1 : 0);
        lancados.push({ itemId: Number(r.lastInsertRowid), produtoId: a.produtoId, qtd: a.qtd, opcao: a.opcao });
        gravarUltimaOpcao(req.usuario.id, estabAtual(), a.produtoId, a.opcao);
      }
      db.prepare(`INSERT INTO lancamentos_idempotentes
        (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?)`)
        .run(req.usuario.login, chave, lancados[0].itemId, numero, lancados[0].produtoId, agora(), estabAtual());
      registrar(`Rodada repetida na comanda #${numero} por ${req.usuario.login}: ${lancados.map(l => `${l.qtd}x produto ${l.produtoId}`).join(', ')} | Total ${fmtCentavos(rodada.totalCentavos)}`);
      return { duplicado: false, rodadaId: novoRodadaId, itens: lancados };
    })();
    if (resultado.duplicado) {
      const primeiro = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
        .get(resultado.itemId, estabAtual());
      const itensRodada = primeiro && primeiro.rodada_id
        ? db.prepare('SELECT * FROM itens WHERE rodada_id=? AND lancadoPor=? AND estabelecimento_id=? ORDER BY id')
            .all(primeiro.rodada_id, req.usuario.login, estabAtual())
        : (primeiro ? [primeiro] : []);
      return res.json({
        ok: true, duplicado: true, rodadaId: primeiro?.rodada_id || null,
        itens: itensRodada.map(i => ({ itemId: i.id, produtoId: i.produto_id, qtd: i.qtd, opcao: opcaoDoItem(i) })),
        totalCentavos: itensRodada.reduce((s2, i) => s2 + i.qtd * i.precoUnitCentavos, 0),
        comanda: comandaComItens(resultado.comandaNumero),
      });
    }
    res.status(201).json({
      ok: true, duplicado: false, rodadaId: resultado.rodadaId, itens: resultado.itens,
      totalCentavos: rodada.totalCentavos, comanda: comandaComItens(numero),
    });
  } catch (e) {
    logErro('Falha ao repetir rodada (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao repetir a rodada (transação revertida).' });
  }
});

// ---------------- v3: desfazer lançamento (até 30s, só o autor) ----------------
// hora é gravada por agora() em UTC sem Z ("AAAA-MM-DD HH:MM:SS");
// a comparação recoloca o Z — mesma convenção das sessões.
app.post('/api/itens/:id/desfazer', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const item = db.prepare('SELECT * FROM itens WHERE id=? AND estabelecimento_id=?')
    .get(Number(req.params.id), estabAtual());
  if (!item) return res.status(404).json({ erro: 'Item não encontrado.' });
  if (item.lancadoPor !== req.usuario.login)
    return res.status(403).json({ erro: 'Só quem lançou o item pode desfazer o lançamento.' });
  if (item.status !== 'ATIVO')
    return res.status(409).json({ erro: 'Este item já foi cancelado ou transferido e não pode ser desfeito.' });
  if (item.pago)
    return res.status(409).json({ erro: 'Item já pago em pagamento parcial não pode ser desfeito.' });
  const c = db.prepare('SELECT * FROM comandas WHERE numero=? AND estabelecimento_id=?')
    .get(item.comanda_numero, estabAtual());
  if (!c || c.status !== 'ABERTA')
    return res.status(409).json({ erro: 'A comanda não está aberta e o lançamento não pode ser desfeito.' });
  const lancadoEm = new Date(String(item.hora).replace(' ', 'T') + 'Z').getTime();
  if (!lancadoEm || Date.now() - lancadoEm > DESFAZER_JANELA_MS)
    return res.status(409).json({ erro: 'Passou da janela de 30 segundos para desfazer. Peça o cancelamento ao caixa.' });
  const p = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?')
    .get(item.produto_id, estabAtual());
  try {
    db.transaction(() => {
      const upd = db.prepare(`UPDATE itens SET status='CANCELADO', cancelado_em=?,
          obs=COALESCE(obs,'') || ' | desfeito pelo autor em até 30s'
        WHERE id=? AND estabelecimento_id=? AND status='ATIVO' AND pago=0`)
        .run(agora(), item.id, estabAtual());
      if (upd.changes === 0) throw erroHttp(409, 'Este item não pode mais ser desfeito.');
      if (p && (item.baixou_estoque === 1 || (item.baixou_estoque == null && controlaEstoque(p))))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?')
          .run(item.qtd, p.id, estabAtual());
      registrar(`Item #${item.id} ${item.qtd}x ${p ? p.nome : 'produto ' + item.produto_id} DESFEITO na comanda #${item.comanda_numero} por ${req.usuario.login} (janela de 30s, estoque devolvido)`);
    })();
    res.json({ ok: true, itemId: item.id, comanda: comandaComItens(item.comanda_numero) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    logErro('Falha ao desfazer (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao desfazer o lançamento (transação revertida).' });
  }
});

// Transferir — preserva o precoUnitCentavos ORIGINAL, em transação.
}
function registrarMinhasVendas(app) {
// ---------------- MINHAS VENDAS (só as suas) ----------------
// BASE DA COMISSÃO (mudou com a regra da portaria):
// antes era o totalFinal das comandas cujo responsavel era o garçom.
// Agora quem abre a comanda é a portaria, então o responsavel NÃO é
// mais o garçom. A comissão é sobre a soma dos SUBTOTAIS (qtd x
// precoUnitCentavos) dos itens ATIVOS lançados por este garçom (lancadoPor =
// login) nas comandas FECHADAS no mês, excluindo JUNTADA e FIADO.
// NÃO há rateio do totalFinal: a taxa de 10% e o desconto NÃO entram
// na base. Isso é uma mudança comercial real — se o dono quiser outra
// base, é decisão dele. Limitação conhecida: item transferido fica com
// lancadoPor de quem transferiu (caixa/admin) e sai da base do garçom;
// na junção o autor original é preservado. Itens CANCELADOS e
// TRANSFERIDOS não entram. Comandas atendidas = fechadas no mês em que
// ele lançou pelo menos 1 item ATIVO. O histórico mostra, por comanda,
// o subtotal dos itens dele e o total final da comanda.
app.get('/api/minhas-vendas', auth, exigir('GARCOM', 'ADMINISTRADOR'), (req, res) => {
  const u = req.usuario;
  const taxa = taxaDoUsuario(u);
  const mes = mesLocalAtual(); // mês do relógio do bar
  // Exclui JUNTADA e qualquer comanda com parcela FIADO (mesmo mista):
  // decisão FASE 2 — se parte foi fiado, a comanda inteira sai da base.
  const fechadas = db.prepare(`
    SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' AND formaPagamento <> 'FIADO'
    AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=comandas.numero
      AND pg.estabelecimento_id=comandas.estabelecimento_id AND pg.forma='FIADO')
    AND substr(datetime(fechamento, ?),1,7)=?
    ORDER BY fechamento`).all(estabAtual(), FUSO_SQL, mes);
  const historico = [];
  let totalCentavos = 0;
  const porDia = {};
  for (const c of fechadas) {
    const sub = db.prepare(`
      SELECT COALESCE(SUM(qtd * precoUnitCentavos), 0) AS sub
      FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND status='ATIVO' AND lancadoPor=?`)
      .get(c.numero, estabAtual(), u.login).sub;
    if (!sub || sub <= 0) continue;
    totalCentavos += sub;
    const dia = dataLocalDe(c.fechamento);
    porDia[dia] = (porDia[dia] || 0) + sub;
    historico.push({ ...c, subtotalGarcomCentavos: sub });
  }
  res.json({
    garcom: u.login, mes, taxaComissao: taxa, totalVendidoCentavos: totalCentavos,
    comandasAtendidas: historico.length,
    comissaoCentavos: percentualEmCentavos(totalCentavos, taxa),
    vendasPorDiaCentavos: porDia, historico,
    base: 'Soma dos subtotais dos itens ATIVOS lançados pelo garçom nas comandas FECHADAS no mês atual, excluindo juntadas e comandas com pagamento fiado (mesmo misto). Taxa de serviço e desconto NÃO entram na base (sem rateio do total final).',
  });
});

}
return { registrarRotasGarcom, registrarMinhasVendas };
};
