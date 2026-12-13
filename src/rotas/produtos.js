// src/rotas/produtos.js — produtos, estoque e inventário.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasProdutos(deps) {
const { auth, db, ehCentavosValido, estabAtual, exigir, fmtCentavos, registrar, textoCurto, logErro, inteiroValido } = deps;
function registrarRotasProdutos(app) {
// ---------------- Produtos / estoque ----------------
// Listar: qualquer logado (cardápio do lançador). Custo e margem são
// dados do dono: só o ADMIN recebe precoCustoCentavos/margem na API.
// Criar/editar/entrada/contagem/inventário: só ADMIN.
function produtoPublico(prod, usuario) {
  const { precoCustoCentavos, ...resto } = prod;
  if (!usuario || usuario.perfil !== 'ADMINISTRADOR') return resto;
  const margemCentavos = precoCustoCentavos === null || precoCustoCentavos === undefined
    ? null : prod.precoCentavos - precoCustoCentavos;
  return {
    ...prod, margemCentavos,
    margemPercentual: margemCentavos === null || !prod.precoCentavos ? null
      : Math.round((margemCentavos / prod.precoCentavos) * 10000) / 100,
    estoqueBaixo: prod.categoria !== 'QUARTO' && prod.categoria !== 'SERVICO' && prod.estoque <= prod.estoqueMinimo,
  };
}
const estoqueValido = (v) => Number.isInteger(v) && v >= 0 && v <= 1000000;

app.get('/api/produtos', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id')
    .all(estabAtual()).map(pr => produtoPublico(pr, req.usuario)));
});

app.post('/api/produtos', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, opcoes } = req.body || {};
  if (!nome || typeof nome !== 'string' || !textoCurto(nome, 80) || !textoCurto(categoria, 40)
      || (opcoes !== undefined && opcoes !== null && !Array.isArray(opcoes))
      || (Array.isArray(opcoes) && (opcoes.length > 12 || opcoes.some(o => typeof o !== 'string' || !o.trim() || !textoCurto(o, 60))))
      || !ehCentavosValido(precoCentavos) || !estoqueValido(estoque ?? 0) || !estoqueValido(estoqueMinimo ?? 0)
      || (precoCustoCentavos !== undefined && precoCustoCentavos !== null && !ehCentavosValido(precoCustoCentavos)))
    return res.status(400).json({ erro: 'Valores inválidos: preço e custo em centavos inteiros, estoque inteiro, nada negativo.' });
  const r = db.prepare(`INSERT INTO produtos
    (nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, opcoes, ativo, estabelecimento_id)
    VALUES (?,?,?,?,?,?,?,1,?)`)
    .run(nome, (categoria || 'OUTROS').toUpperCase(), precoCentavos, precoCustoCentavos ?? null, estoque ?? 0, estoqueMinimo ?? 0,
      Array.isArray(opcoes) && opcoes.length ? JSON.stringify(opcoes) : null, estabAtual());
  registrar(`Produto cadastrado: ${nome} ${fmtCentavos(precoCentavos)} por ${req.usuario.login}`);
  res.status(201).json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual()), req.usuario));
});

// Inventário rápido em lote: contagem de vários produtos de uma vez,
// em transação, com o histórico de cada diferença. (Rota declarada
// antes de /api/produtos/:id para não colidir.)
app.post('/api/produtos/inventario', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const contagens = req.body?.contagens;
  if (!Array.isArray(contagens) || contagens.length === 0)
    return res.status(400).json({ erro: 'Envie contagens: [{produtoId, quantidade}].' });
  const vistos = new Set();
  const linhas = [];
  for (const c of contagens) {
    const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(c?.produtoId, estabAtual());
    if (!prod) return res.status(404).json({ erro: `Produto ${c?.produtoId} não encontrado.` });
    if (vistos.has(prod.id)) return res.status(400).json({ erro: `Produto ${prod.nome} repetido na contagem.` });
    if (!estoqueValido(c.quantidade)) return res.status(400).json({ erro: `Contagem inválida para ${prod.nome}: inteiro maior ou igual a zero.` });
    vistos.add(prod.id);
    linhas.push({ prod, quantidade: c.quantidade, diferenca: c.quantidade - prod.estoque });
  }
  try {
    db.transaction(() => {
      for (const l of linhas) {
        db.prepare('UPDATE produtos SET estoque=? WHERE id=? AND estabelecimento_id=?').run(l.quantidade, l.prod.id, estabAtual());
        registrar(`Inventário: ${l.prod.nome} de ${l.prod.estoque} para ${l.quantidade} (dif ${l.diferenca >= 0 ? '+' : ''}${l.diferenca}) por ${req.usuario.login}`);
      }
    })();
    res.json({
      ok: true,
      diferencas: linhas.map(l => ({ produtoId: l.prod.id, nome: l.prod.nome, antes: l.prod.estoque, depois: l.quantidade, diferenca: l.diferenca })),
      produtos: db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id').all(estabAtual()).map(pr => produtoPublico(pr, req.usuario)),
    });
  } catch (e) {
    logErro('Falha no inventário (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao salvar o inventário (transação revertida).' });
  }
});

app.put('/api/produtos/:id', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const { nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, ativo, opcoes } = req.body || {};
  if (!textoCurto(nome, 80) || (nome !== undefined && (typeof nome !== 'string' || !nome.trim()))
      || !textoCurto(categoria, 40)
      || (opcoes !== undefined && opcoes !== null
        && (!Array.isArray(opcoes) || opcoes.length > 12
          || opcoes.some(o => typeof o !== 'string' || !o.trim() || !textoCurto(o, 60))))
      || (precoCentavos !== undefined && !ehCentavosValido(precoCentavos))
      || (precoCustoCentavos !== undefined && precoCustoCentavos !== null && !ehCentavosValido(precoCustoCentavos))
      || (estoque !== undefined && !estoqueValido(estoque))
      || (estoqueMinimo !== undefined && !estoqueValido(estoqueMinimo)))
    return res.status(400).json({ erro: 'Valores inválidos: preço e custo em centavos inteiros, estoque inteiro, nada negativo.' });
  db.prepare('UPDATE produtos SET nome=?, categoria=?, precoCentavos=?, precoCustoCentavos=?, estoque=?, estoqueMinimo=?, ativo=?, opcoes=? WHERE id=? AND estabelecimento_id=?')
    .run(nome ?? prod.nome, (categoria ?? prod.categoria).toUpperCase(),
      precoCentavos ?? prod.precoCentavos,
      precoCustoCentavos === undefined ? prod.precoCustoCentavos : precoCustoCentavos,
      estoque ?? prod.estoque, estoqueMinimo ?? prod.estoqueMinimo,
      ativo === undefined ? prod.ativo : (ativo ? 1 : 0),
      opcoes === undefined ? prod.opcoes
        : (Array.isArray(opcoes) && opcoes.length ? JSON.stringify(opcoes) : null),
      prod.id, estabAtual());
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

app.post('/api/produtos/:id/entrada', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const qtd = Number(req.body?.qtd);
  if (!inteiroValido(qtd, 1, 1000000)) return res.status(400).json({ erro: 'Quantidade deve ser um inteiro maior que zero.' });
  db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?').run(qtd, prod.id, estabAtual());
  registrar(`Entrada estoque: +${qtd}x ${prod.nome} por ${req.usuario.login}`);
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

app.post('/api/produtos/:id/contagem', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const prod = db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!prod) return res.status(404).json({ erro: 'Produto não encontrado.' });
  const real = Number(req.body?.quantidade);
  if (!estoqueValido(real)) return res.status(400).json({ erro: 'Contagem inválida: inteiro maior ou igual a zero.' });
  db.prepare('UPDATE produtos SET estoque=? WHERE id=? AND estabelecimento_id=?').run(real, prod.id, estabAtual());
  registrar(`Contagem: ${prod.nome} ajustado p/ ${real} (dif ${real - prod.estoque}) por ${req.usuario.login}`);
  res.json(produtoPublico(db.prepare('SELECT * FROM produtos WHERE id=? AND estabelecimento_id=?').get(prod.id, estabAtual()), req.usuario));
});

}
return { registrarRotasProdutos };
};
