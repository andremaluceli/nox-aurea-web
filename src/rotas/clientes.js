// src/rotas/clientes.js — clientes, fiado e baixas.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasClientes(deps) {
const { FORMAS_PAGAMENTO, agora, auth, db, ehCentavosValido, estabAtual, exigir, fmtCentavos, getConfig, nomeDoLogin, registrar, saldoFiadoCentavos, setConfig, textoCurto } = deps;
function clientePublico(cl) {
  return { ...cl, ativo: !!cl.ativo, saldoFiadoCentavos: saldoFiadoCentavos(cl.id) };
}
function registrarRotasClientes(app) {
// ---------------- Clientes e fiado (ADMIN/CAIXA) ----------------
// Garçom e portaria não acessam clientes nem fiado (403 no servidor).
app.get('/api/clientes', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  res.json(db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual()).map(clientePublico));
});
app.post('/api/clientes', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const { nome, telefone, limiteFiadoCentavos, cpf } = req.body || {};
  if (!nome || !String(nome).trim()) return res.status(400).json({ erro: 'Nome do cliente é obrigatório.' });
  if (!textoCurto(nome, 80) || !textoCurto(telefone, 30))
    return res.status(400).json({ erro: 'Nome do cliente até 80 caracteres e telefone até 30.' });
  if (limiteFiadoCentavos !== undefined && !ehCentavosValido(limiteFiadoCentavos))
    return res.status(400).json({ erro: 'limiteFiadoCentavos precisa ser inteiro maior ou igual a zero.' });
  const r = db.prepare(`INSERT INTO clientes
    (nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, cpf)
    VALUES (?,?,?,1,?,?,?)`)
    .run(String(nome).trim(), telefone || '', limiteFiadoCentavos ?? 0, agora(), estabAtual(),
      cpf ? String(cpf).replace(/\D/g, '') : null);
  registrar(`Cliente cadastrado: ${String(nome).trim()} (limite fiado ${fmtCentavos(limiteFiadoCentavos ?? 0)}) por ${req.usuario.login}`);
  res.status(201).json(clientePublico(db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual())));
});
app.put('/api/clientes/:id', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const { nome, telefone, limiteFiadoCentavos, ativo, cpf } = req.body || {};
  if (!textoCurto(nome, 80) || !textoCurto(telefone, 30))
    return res.status(400).json({ erro: 'Nome do cliente até 80 caracteres e telefone até 30.' });
  if (limiteFiadoCentavos !== undefined && !ehCentavosValido(limiteFiadoCentavos))
    return res.status(400).json({ erro: 'limiteFiadoCentavos precisa ser inteiro maior ou igual a zero.' });
  db.prepare('UPDATE clientes SET nome=?, telefone=?, limiteFiadoCentavos=?, ativo=?, cpf=? WHERE id=? AND estabelecimento_id=?')
    .run(nome ?? cl.nome, telefone ?? cl.telefone, limiteFiadoCentavos ?? cl.limiteFiadoCentavos,
      ativo === undefined ? cl.ativo : (ativo ? 1 : 0),
      cpf === undefined ? cl.cpf : (cpf ? String(cpf).replace(/\D/g, '') : null), cl.id, estabAtual());
  registrar(`Cliente atualizado: ${nome ?? cl.nome} por ${req.usuario.login}`);
  res.json(clientePublico(db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(cl.id, estabAtual())));
});
// Extrato: débitos (parcelas FIADO) e baixas, em ordem, com saldo.
app.get('/api/clientes/:id/extrato', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const debitos = db.prepare(
    "SELECT id, comanda_numero, valorCentavos, registradoPor, data FROM pagamentos WHERE cliente_id=? AND forma='FIADO' AND estabelecimento_id=? ORDER BY data, id").all(cl.id, estabAtual())
    .map(d => ({ tipo: 'DEBITO', ...d }));
  const baixas = db.prepare(
    'SELECT id, comanda_numero, forma, valorCentavos, registradoPor, data, obs FROM fiado_baixas WHERE cliente_id=? AND estabelecimento_id=? ORDER BY data, id').all(cl.id, estabAtual())
    .map(b => ({ tipo: 'BAIXA', ...b }));
  const movimentos = [...debitos, ...baixas].sort((a, b) => String(a.data).localeCompare(String(b.data)) || a.id - b.id);
  let saldo = 0;
  for (const m of movimentos) {
    saldo += m.tipo === 'DEBITO' ? m.valorCentavos : -m.valorCentavos;
    m.saldoAposCentavos = saldo;
    m.registradoPorNome = nomeDoLogin(m.registradoPor);
  }
  res.json({ cliente: clientePublico(cl), saldoFiadoCentavos: saldo, movimentos });
});
// Baixa de fiado: pagamento parcial ou total do saldo, com forma
// (fiado não baixa fiado), registro e quem registrou. Entra no caixa.
app.post('/api/clientes/:id/baixas', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const cl = db.prepare('SELECT * FROM clientes WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!cl) return res.status(404).json({ erro: 'Cliente não encontrado.' });
  const { valorCentavos, comandaNumero, obs } = req.body || {};
  if (!textoCurto(obs, 200))
    return res.status(400).json({ erro: 'Observação da baixa até 200 caracteres.' });
  const forma = String(req.body?.forma || '').toUpperCase();
  if (!FORMAS_PAGAMENTO.includes(forma) || forma === 'FIADO')
    return res.status(400).json({ erro: 'Forma da baixa inválida: use DINHEIRO, PIX, DEBITO ou CREDITO.' });
  if (!ehCentavosValido(valorCentavos, { permitirZero: false }))
    return res.status(400).json({ erro: 'valorCentavos da baixa precisa ser inteiro maior que zero.' });
  const saldo = saldoFiadoCentavos(cl.id);
  if (valorCentavos > saldo)
    return res.status(400).json({ erro: `Baixa de ${fmtCentavos(valorCentavos)} maior que o fiado em aberto de ${cl.nome} (${fmtCentavos(saldo)}).` });
  if (comandaNumero !== undefined && comandaNumero !== null
      && !db.prepare('SELECT numero FROM comandas WHERE numero=? AND estabelecimento_id=?').get(comandaNumero, estabAtual()))
    return res.status(404).json({ erro: 'Comanda informada não encontrada.' });
  const r = db.transaction(() => {
    const ins = db.prepare(`INSERT INTO fiado_baixas
      (cliente_id, comanda_numero, forma, valorCentavos, registradoPor, data, obs, estabelecimento_id)
      VALUES (?,?,?,?,?,?,?,?)`).run(cl.id, comandaNumero ?? null, forma, valorCentavos, req.usuario.login, agora(), obs || '', estabAtual());
    setConfig('totalCaixaCentavos', String((parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0) + valorCentavos));
    registrar(`Baixa de fiado: ${cl.nome} pagou ${fmtCentavos(valorCentavos)} (${forma}) — saldo ${fmtCentavos(saldo - valorCentavos)} | Por: ${req.usuario.login}`);
    return ins;
  })();
  res.status(201).json({
    ok: true, baixaId: Number(r.lastInsertRowid),
    saldoFiadoCentavos: saldoFiadoCentavos(cl.id), cliente: clientePublico(cl),
  });
});
// Relatório de fiado em aberto por cliente (só quem deve).
app.get('/api/fiado', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const clientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .map(clientePublico).filter(cl => cl.saldoFiadoCentavos > 0);
  res.json({
    clientes,
    totalAbertoCentavos: clientes.reduce((s2, cl) => s2 + cl.saldoFiadoCentavos, 0),
  });
});

}
return { registrarRotasClientes, clientePublico };
};
