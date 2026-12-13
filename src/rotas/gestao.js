// src/rotas/gestao.js — relatórios, usuários, caixa, config, dashboard, CSV, auditoria, recibo/ticket.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasGestao(deps) {
const { FUSO_SQL, agora, auth, clientePublico, comandaComItens, configCasa, controlaEstoque, criarHash, db, ehGarcom, estabAtual, estabelecimentoPublico, exigir, getConfig, hojeLocal, loginValido, noPeriodo, nomeDoLogin, normalizarLogin, pagamentosDaComanda, percentualEmCentavos, publico, registrar, saldoFiadoCentavos, senhaMinima, senhaValida, setConfig, taxaComissaoValida, taxaDoUsuario, textoCurto, validarPeriodo } = deps;
function registrarGestaoBase(app) {
// ---------------- Relatórios (CAIXA/ADMIN) ----------------
app.get('/api/relatorios', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const funcionario = req.query.funcionario;
  let comandas = db.prepare('SELECT * FROM comandas WHERE estabelecimento_id=? ORDER BY numero').all(estabAtual());
  if (funcionario) comandas = comandas.filter(c => c.responsavel === funcionario);
  // Período (dias locais do bar): abertas pela abertura, fechadas SÓ
  // pelo fechamento — somar dias não dobra a receita.
  const temPeriodo = periodo.de || periodo.ate;
  const abertas = comandas.filter(c => c.status === 'ABERTA'
    && (!temPeriodo || noPeriodo(c.abertura, periodo.de, periodo.ate)));
  const fechadas = comandas.filter(c => c.status === 'FECHADA'
    && !String(c.formaPagamento || '').startsWith('JUNTADA')
    && (!temPeriodo || noPeriodo(c.fechamento, periodo.de, periodo.ate)));
  // Por forma: soma das PARCELAS (pagamento misto entra dividido).
  // Comanda antiga sem parcelas (migrada) usa forma/total da comanda.
  const porFormaCentavos = {};
  for (const c of fechadas) {
    const parcelas = pagamentosDaComanda(c.numero);
    if (parcelas.length) {
      for (const pg of parcelas) porFormaCentavos[pg.forma] = (porFormaCentavos[pg.forma] || 0) + pg.valorCentavos;
    } else if (c.formaPagamento) {
      porFormaCentavos[c.formaPagamento] = (porFormaCentavos[c.formaPagamento] || 0) + c.totalFinalCentavos;
    }
  }
  const cancelados = db.prepare(`SELECT i.*, p.nome AS produtoNome FROM itens i
    JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='CANCELADO' AND i.estabelecimento_id=?`).all(estabAtual())
    .filter(i => !funcionario || i.lancadoPor === funcionario)
    .filter(i => !temPeriodo || noPeriodo(i.cancelado_em, periodo.de, periodo.ate))
    .map(i => ({ ...i, pago: !!i.pago, subtotalCentavos: i.qtd * i.precoUnitCentavos }));
  res.json({
    abertas: { qtd: abertas.length, totalParcialCentavos: abertas.reduce((s2, c) => s2 + comandaComItens(c.numero).subtotalRestanteCentavos, 0) },
    fechadas: { qtd: fechadas.length, totalCentavos: fechadas.reduce((s2, c) => s2 + c.totalFinalCentavos, 0), porFormaCentavos },
    cancelados: { qtd: cancelados.length, valorCentavos: cancelados.reduce((s2, i) => s2 + i.subtotalCentavos, 0), itens: cancelados },
    caixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0,
  });
});

app.get('/api/historico', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id DESC LIMIT 200').all(estabAtual()));
});

// ---------------- Usuários (só ADMIN) ----------------
app.get('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json(db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY id').all(estabAtual()).map(publico));
});

app.post('/api/usuarios', auth, exigir('ADMINISTRADOR'), (req, res) => {
  // Login é único global: admin de demonstração não pode reservar
  // logins (nem travar o setup do dono) — a demo já tem os 4 perfis.
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não cria usuários. Entre com os perfis de demonstração.' });
  const { nome, senha, perfil, taxaComissao } = req.body || {};
  if (!textoCurto(nome, 80) || (nome !== undefined && nome !== null && typeof nome !== 'string'))
    return res.status(400).json({ erro: 'Nome do usuário até 80 caracteres.' });
  if (taxaComissao !== undefined && taxaComissao !== null && !taxaComissaoValida(taxaComissao))
    return res.status(400).json({ erro: 'taxaComissao inválida: percentual entre 0 e 100.' });
  const login = normalizarLogin(req.body?.login);
  if (!['GARCOM', 'CAIXA', 'ADMINISTRADOR', 'PORTARIA'].includes(perfil)) return res.status(400).json({ erro: 'Perfil inválido.' });
  if (!loginValido(login))
    return res.status(400).json({ erro: 'Login inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!senhaValida(senha, perfil))
    return res.status(400).json({ erro: `Senha precisa de no mínimo ${senhaMinima(perfil)} caracteres para o perfil ${perfil}.` });
  if (db.prepare('SELECT * FROM usuarios WHERE login=?').get(login)) return res.status(409).json({ erro: 'Login já existe.' });
  const { salt, hash } = criarHash(senha);
  const taxa = taxaComissao ?? configCasa().comissaoPadraoPercentual; // 0% é válido
  const r = db.prepare(`INSERT INTO usuarios
    (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, trocarSenha, estabelecimento_id)
    VALUES (?,?,?,?,?,1,?,1,?)`)
    .run(nome || login, login, hash, salt, perfil, taxa, estabAtual());
  registrar(`Usuário criado: ${login} (${perfil}) por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.status(201).json(publico(db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(r.lastInsertRowid, estabAtual())));
});

app.put('/api/usuarios/:id/ativo', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  if (u.id === req.usuario.id) return res.status(400).json({ erro: 'Você não pode desativar a si mesmo.' });
  db.prepare('UPDATE usuarios SET ativo=? WHERE id=? AND estabelecimento_id=?').run(req.body?.ativo ? 1 : 0, u.id, estabAtual());
  registrar(`Usuário ${u.login} ${req.body?.ativo ? 'ativado' : 'desativado'} por ${req.usuario.login}`);
  res.json(publico(db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(u.id, estabAtual())));
});

app.post('/api/usuarios/:id/desbloquear', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  db.prepare('UPDATE usuarios SET bloqueado=0, bloqueado_ate=NULL, tentativas=0 WHERE id=?').run(u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id);
  registrar(`Usuário ${u.login} desbloqueado por ${req.usuario.login}`);
  res.json({ ok: true });
});

app.post('/api/usuarios/:id/redefinir-senha', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const u = db.prepare('SELECT * FROM usuarios WHERE id=? AND estabelecimento_id=?').get(req.params.id, estabAtual());
  if (!u) return res.status(404).json({ erro: 'Usuário não encontrado.' });
  const nova = req.body?.novaSenha;
  if (!senhaValida(nova, u.perfil))
    return res.status(400).json({ erro: `Nova senha precisa de no mínimo ${senhaMinima(u.perfil)} caracteres para o perfil ${u.perfil}.` });
  const { salt, hash } = criarHash(nova);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, tentativas=0, bloqueado=0, bloqueado_ate=NULL, trocarSenha=1 WHERE id=?').run(hash, salt, u.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id); // expulsa sessão antiga
  registrar(`Senha redefinida: ${u.login} por ${req.usuario.login} — deve trocar a senha no primeiro acesso`);
  res.json({ ok: true });
});

app.get('/api/caixa', auth, exigir('CAIXA', 'ADMINISTRADOR'), (req, res) => {
  res.json({ totalCaixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0 });
});

// ---------------- Configurações da casa (só ADMIN) ----------------
// Ler/editar é só do ADMIN. O efeito (taxa padrão, nome/texto do
// recibo, imprimir automático) chega às outras telas pela
// configEfetiva da comanda e pelo recibo — sem abrir esta rota.
app.get('/api/configuracoes', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json({ ...configCasa(), estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});
app.put('/api/configuracoes', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const { nomeBar, taxaServicoPadraoPercentual, comissaoPadraoPercentual, textoRecibo, imprimirAutomaticoAoFechar } = req.body || {};
  const pctValido = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
  if (nomeBar !== undefined && (typeof nomeBar !== 'string' || !nomeBar.trim() || nomeBar.length > 80))
    return res.status(400).json({ erro: 'Nome do bar inválido.' });
  if (taxaServicoPadraoPercentual !== undefined && !pctValido(taxaServicoPadraoPercentual))
    return res.status(400).json({ erro: 'Taxa de serviço padrão inválida: percentual entre 0 e 100.' });
  if (comissaoPadraoPercentual !== undefined && !pctValido(comissaoPadraoPercentual))
    return res.status(400).json({ erro: 'Comissão padrão inválida: percentual entre 0 e 100.' });
  if (textoRecibo !== undefined && (typeof textoRecibo !== 'string' || textoRecibo.length > 300))
    return res.status(400).json({ erro: 'Texto do recibo inválido (máx. 300 caracteres).' });
  if (imprimirAutomaticoAoFechar !== undefined && typeof imprimirAutomaticoAoFechar !== 'boolean')
    return res.status(400).json({ erro: 'imprimirAutomaticoAoFechar deve ser true ou false.' });
  db.transaction(() => {
    if (nomeBar !== undefined) setConfig('nomeBar', nomeBar.trim());
    if (taxaServicoPadraoPercentual !== undefined) setConfig('taxaServicoPadraoPercentual', String(taxaServicoPadraoPercentual));
    if (comissaoPadraoPercentual !== undefined) {
      setConfig('comissaoPadraoPercentual', String(comissaoPadraoPercentual));
      setConfig('taxaComissao', String(comissaoPadraoPercentual)); // chave antiga em sincronia
    }
    if (textoRecibo !== undefined) setConfig('textoRecibo', textoRecibo);
    if (imprimirAutomaticoAoFechar !== undefined) setConfig('imprimirAutomaticoAoFechar', imprimirAutomaticoAoFechar ? '1' : '0');
    registrar(`Configurações da casa atualizadas por ${req.usuario.login}`);
  })();
  res.json({ ...configCasa(), estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});

}
function registrarGestaoDashboard(app) {
// ---------------- Dashboard (ADMIN/CAIXA) ----------------
// Vendas = totalFinalCentavos das comandas FECHADAS no período
// (exclui JUNTADA). Fiado CONTA como venda pelo total fechado e é
// mostrado separado (fiado no período e fiado em aberto), porque a
// venda aconteceu — o que falta é receber.
function vendasNoPeriodo(de, ate) {
  const fechadas = db.prepare(`SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' ORDER BY fechamento`).all(estabAtual())
    .filter(c => noPeriodo(c.fechamento, de, ate));
  const totalCentavos = fechadas.reduce((s2, c) => s2 + c.totalFinalCentavos, 0);
  return {
    comandas: fechadas.length, totalCentavos,
    ticketMedioCentavos: fechadas.length ? Math.round(totalCentavos / fechadas.length) : 0,
    lista: fechadas,
  };
}
app.get('/api/dashboard', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const hoje = hojeLocal(); // dia do relógio do bar
  const dHoje = new Date(hoje + 'T00:00:00Z');
  const diaSemana = (dHoje.getUTCDay() + 6) % 7; // segunda = 0
  const segunda = new Date(dHoje.getTime() - diaSemana * 86400000).toISOString().slice(0, 10);
  const domingo = new Date(dHoje.getTime() + (6 - diaSemana) * 86400000).toISOString().slice(0, 10);
  const mes = hoje.slice(0, 7);
  const vHoje = vendasNoPeriodo(hoje, hoje);
  const vSemana = vendasNoPeriodo(segunda, domingo);
  const vMes = vendasNoPeriodo(mes + '-01', mes + '-31');
  const abertas = db.prepare("SELECT * FROM comandas WHERE status='ABERTA' AND estabelecimento_id=?").all(estabAtual())
    .map(c => comandaComItens(c.numero));
  // Top 5 produtos do mês (itens ativos de comandas fechadas no mês).
  const topProdutos = db.prepare(`
    SELECT p.id, p.nome, p.categoria, SUM(i.qtd) AS qtd,
           SUM(i.qtd * i.precoUnitCentavos) AS receitaCentavos
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA'
      AND c.formaPagamento NOT LIKE 'JUNTADA%' AND substr(datetime(c.fechamento, ?),1,7)=?
    GROUP BY p.id ORDER BY receitaCentavos DESC LIMIT 5`).all(estabAtual(), FUSO_SQL, mes);
  // Vendas por forma no mês, das parcelas (misto dividido).
  const porFormaCentavos = {};
  for (const c of vMes.lista) {
    const parcelas = pagamentosDaComanda(c.numero);
    if (parcelas.length) for (const pg of parcelas) porFormaCentavos[pg.forma] = (porFormaCentavos[pg.forma] || 0) + pg.valorCentavos;
    else if (c.formaPagamento) porFormaCentavos[c.formaPagamento] = (porFormaCentavos[c.formaPagamento] || 0) + c.totalFinalCentavos;
  }
  // Vendas/comissão por garçom no mês (mesma base do Minhas Vendas:
  // itens lançados, sem juntada e sem comanda com fiado).
  const garcons = db.prepare("SELECT * FROM usuarios WHERE perfil='GARCOM' AND estabelecimento_id=?").all(estabAtual());
  const porGarcom = garcons.map(g => {
    const baseCentavos = db.prepare(`
      SELECT COALESCE(SUM(i.qtd * i.precoUnitCentavos),0) AS s
      FROM itens i JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
      WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND i.lancadoPor=?
        AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
        AND c.formaPagamento <> 'FIADO'
        AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=c.numero
          AND pg.estabelecimento_id=c.estabelecimento_id AND pg.forma='FIADO')
        AND substr(datetime(c.fechamento, ?),1,7)=?`).get(estabAtual(), g.login, FUSO_SQL, mes).s;
    const taxa = taxaDoUsuario(g);
    return {
      login: g.login, nome: g.nome, vendasCentavos: baseCentavos,
      taxaComissao: taxa, comissaoCentavos: percentualEmCentavos(baseCentavos, taxa),
    };
  }).filter(g => g.vendasCentavos > 0).sort((a, b) => b.vendasCentavos - a.vendasCentavos);
  // v3: série diária dos últimos 7 dias (hoje incluso) p/ o gráfico.
  const vendasUltimos7Dias = [];
  {
    const porDia = new Map(db.prepare(`SELECT substr(datetime(fechamento, ?),1,10) AS dia,
        COALESCE(SUM(totalFinalCentavos),0) AS totalCentavos
      FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
        AND formaPagamento NOT LIKE 'JUNTADA%' AND substr(datetime(fechamento, ?),1,10)>=?
      GROUP BY dia`).all(FUSO_SQL, estabAtual(), FUSO_SQL,
        new Date(dHoje.getTime() - 6 * 86400000).toISOString().slice(0, 10))
      .map(r => [r.dia, r.totalCentavos]));
    for (let i = 6; i >= 0; i--) {
      const dia = new Date(dHoje.getTime() - i * 86400000).toISOString().slice(0, 10);
      vendasUltimos7Dias.push({ dia, totalCentavos: porDia.get(dia) || 0 });
    }
  }
  const estoqueBaixo = db.prepare('SELECT * FROM produtos WHERE ativo=1 AND estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .filter(pr => controlaEstoque(pr) && pr.estoque <= pr.estoqueMinimo)
    .map(pr => ({ id: pr.id, nome: pr.nome, categoria: pr.categoria, estoque: pr.estoque, estoqueMinimo: pr.estoqueMinimo }));
  const fiadoClientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=?').all(estabAtual())
    .map(cl => saldoFiadoCentavos(cl.id)).filter(v => v > 0);
  res.json({
    hoje: { data: hoje, comandas: vHoje.comandas, totalCentavos: vHoje.totalCentavos, ticketMedioCentavos: vHoje.ticketMedioCentavos },
    semana: { de: segunda, ate: domingo, comandas: vSemana.comandas, totalCentavos: vSemana.totalCentavos, ticketMedioCentavos: vSemana.ticketMedioCentavos },
    mes: { mes, comandas: vMes.comandas, totalCentavos: vMes.totalCentavos, ticketMedioCentavos: vMes.ticketMedioCentavos },
    abertas: {
      qtd: abertas.length,
      valorParcialCentavos: abertas.reduce((s2, c) => s2 + c.subtotalRestanteCentavos, 0),
    },
    topProdutos, porFormaCentavos, porGarcom, vendasUltimos7Dias,
    estoqueBaixo: { qtd: estoqueBaixo.length, produtos: estoqueBaixo },
    fiado: {
      abertoCentavos: fiadoClientes.reduce((s2, v) => s2 + v, 0),
      clientesDevendo: fiadoClientes.length,
      vendidoNoMesCentavos: porFormaCentavos.FIADO || 0,
    },
    caixaCentavos: parseInt(getConfig('totalCaixaCentavos') || '0', 10) || 0,
  });
});

// Relatório de margem (só ADMIN — envolve custo): produtos vendidos
// no período, receita, custo estimado pelo custo atual e margem.
app.get('/api/relatorios/margem', auth, exigir('ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const linhas = db.prepare(`
    SELECT p.id, p.nome, p.categoria, p.precoCentavos, p.precoCustoCentavos,
           SUM(i.qtd) AS qtd, SUM(i.qtd * i.precoUnitCentavos) AS receitaCentavos, c.fechamento
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
    GROUP BY p.id, c.numero`).all(estabAtual())
    .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
  const porProduto = new Map();
  for (const l of linhas) {
    const atual = porProduto.get(l.id) || {
      produtoId: l.id, nome: l.nome, categoria: l.categoria,
      precoCentavos: l.precoCentavos, precoCustoCentavos: l.precoCustoCentavos,
      qtd: 0, receitaCentavos: 0,
    };
    atual.qtd += l.qtd; atual.receitaCentavos += l.receitaCentavos;
    porProduto.set(l.id, atual);
  }
  const produtos = [...porProduto.values()].map(pr => {
    const custoCentavos = pr.precoCustoCentavos === null ? null : pr.qtd * pr.precoCustoCentavos;
    const margemCentavos = custoCentavos === null ? null : pr.receitaCentavos - custoCentavos;
    return {
      ...pr, custoCentavos, margemCentavos,
      margemPercentual: margemCentavos === null || !pr.receitaCentavos ? null
        : Math.round((margemCentavos / pr.receitaCentavos) * 10000) / 100,
      semCusto: custoCentavos === null,
    };
  }).sort((a, b) => b.receitaCentavos - a.receitaCentavos);
  const comCusto = produtos.filter(pr => !pr.semCusto);
  res.json({
    periodo, produtos,
    totais: {
      receitaCentavos: produtos.reduce((s2, pr) => s2 + pr.receitaCentavos, 0),
      custoCentavos: comCusto.reduce((s2, pr) => s2 + pr.custoCentavos, 0),
      margemCentavos: comCusto.reduce((s2, pr) => s2 + pr.margemCentavos, 0),
      produtosSemCusto: produtos.filter(pr => pr.semCusto).length,
    },
  });
});

// ---------------- Exportação CSV (ADMIN/CAIXA) ----------------
// Separador ; e BOM UTF-8 para abrir certo no Excel pt-BR. Valores
// em reais com vírgula decimal + coluna em centavos para conferência.
const csvCelula = (v) => {
  let t = String(v ?? '');
  // Nome começando com = + - @ viraria fórmula no Excel/LibreOffice.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
const csvReais = (centavos) => (Number(centavos || 0) / 100).toFixed(2).replace('.', ',');
function enviarCsv(res, nomeArquivo, cabecalho, linhas) {
  const conteudo = '\ufeff' + [cabecalho, ...linhas].map(l => l.map(csvCelula).join(';')).join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
  res.send(conteudo);
}
function periodoQuery(req, res) {
  try { return validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { res.status(e.status).json({ erro: e.message }); return null; }
}
app.get('/api/export/comandas.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const fechadas = db.prepare(`SELECT * FROM comandas WHERE status='FECHADA' AND estabelecimento_id=?
    AND formaPagamento NOT LIKE 'JUNTADA%' ORDER BY fechamento`).all(estabAtual())
    .filter(c => noPeriodo(c.fechamento, periodo.de, periodo.ate));
  enviarCsv(res, 'nox-aurea-comandas-fechadas.csv',
    ['numero', 'tipo', 'cliente', 'responsavel', 'abertura', 'fechamento', 'forma_pagamento',
     'taxa_servico_reais', 'desconto_reais', 'total_reais', 'total_centavos', 'parcelas'],
    fechadas.map(c => [c.numero, c.tipo, c.cliente, c.responsavel, c.abertura, c.fechamento,
      c.formaPagamento, csvReais(c.taxaServicoCentavos), csvReais(c.descontoCentavos),
      csvReais(c.totalFinalCentavos), c.totalFinalCentavos,
      pagamentosDaComanda(c.numero).map(pg => `${pg.forma} ${csvReais(pg.valorCentavos)}`).join(' + ')]));
});
// Por funcionário usa a mesma base da comissão (sem juntada/fiado).
app.get('/api/export/funcionarios.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const usuarios = db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY login').all(estabAtual());
  const linhas = usuarios.map(u => {
    const itens = db.prepare(`
      SELECT i.qtd, i.precoUnitCentavos, c.fechamento, c.formaPagamento, c.numero
      FROM itens i JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
      WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND i.lancadoPor=?
        AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'
        AND c.formaPagamento <> 'FIADO'
        AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.comanda_numero=c.numero
          AND pg.estabelecimento_id=c.estabelecimento_id AND pg.forma='FIADO')`).all(estabAtual(), u.login)
      .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
    const vendasCentavos = itens.reduce((s2, l) => s2 + l.qtd * l.precoUnitCentavos, 0);
    const taxa = taxaDoUsuario(u);
    return [u.login, u.nome, u.perfil, new Set(itens.map(l => l.numero)).size,
      csvReais(vendasCentavos), vendasCentavos, taxa,
      csvReais(percentualEmCentavos(vendasCentavos, taxa))];
  }).filter(l => l[5] > 0);
  enviarCsv(res, 'nox-aurea-funcionarios.csv',
    ['login', 'nome', 'perfil', 'comandas_com_itens', 'vendas_reais', 'vendas_centavos', 'taxa_comissao_percentual', 'comissao_reais'],
    linhas);
});
app.get('/api/export/produtos.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const periodo = periodoQuery(req, res); if (!periodo) return;
  const linhas = db.prepare(`
    SELECT p.nome, p.categoria, i.qtd, i.precoUnitCentavos, c.fechamento
    FROM itens i JOIN produtos p ON p.id=i.produto_id AND p.estabelecimento_id=i.estabelecimento_id
    JOIN comandas c ON c.numero=i.comanda_numero AND c.estabelecimento_id=i.estabelecimento_id
    WHERE i.status='ATIVO' AND i.estabelecimento_id=? AND c.status='FECHADA' AND c.formaPagamento NOT LIKE 'JUNTADA%'`).all(estabAtual())
    .filter(l => noPeriodo(l.fechamento, periodo.de, periodo.ate));
  const mapa = new Map();
  for (const l of linhas) {
    const chave = l.nome + '|' + l.categoria;
    const atual = mapa.get(chave) || { nome: l.nome, categoria: l.categoria, qtd: 0, receitaCentavos: 0 };
    atual.qtd += l.qtd; atual.receitaCentavos += l.qtd * l.precoUnitCentavos;
    mapa.set(chave, atual);
  }
  enviarCsv(res, 'nox-aurea-produtos-vendidos.csv',
    ['produto', 'categoria', 'quantidade', 'receita_reais', 'receita_centavos'],
    [...mapa.values()].sort((a, b) => b.receitaCentavos - a.receitaCentavos)
      .map(pr => [pr.nome, pr.categoria, pr.qtd, csvReais(pr.receitaCentavos), pr.receitaCentavos]));
});
app.get('/api/export/fiado.csv', auth, exigir('ADMINISTRADOR', 'CAIXA'), (req, res) => {
  const clientes = db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY nome').all(estabAtual())
    .map(clientePublico).filter(cl => cl.saldoFiadoCentavos > 0);
  enviarCsv(res, 'nox-aurea-fiado-em-aberto.csv',
    ['cliente', 'telefone', 'limite_reais', 'em_aberto_reais', 'em_aberto_centavos'],
    clientes.map(cl => [cl.nome, cl.telefone, csvReais(cl.limiteFiadoCentavos),
      csvReais(cl.saldoFiadoCentavos), cl.saldoFiadoCentavos]));
});

// ---------------- Auditoria (só ADMIN) ----------------
app.get('/api/auditoria', auth, exigir('ADMINISTRADOR'), (req, res) => {
  let periodo;
  try { periodo = validarPeriodo(req.query.de, req.query.ate); }
  catch (e) { return res.status(e.status).json({ erro: e.message }); }
  const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const porPagina = Math.min(100, Math.max(1, parseInt(req.query.porPagina, 10) || 50));
  let eventos = db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id DESC').all(estabAtual());
  if (periodo.de || periodo.ate) eventos = eventos.filter(e => noPeriodo(e.data, periodo.de, periodo.ate));
  if (req.query.usuario) {
    const u = String(req.query.usuario).toLowerCase();
    eventos = eventos.filter(e => e.texto.toLowerCase().includes(u));
  }
  if (req.query.texto) {
    const t = String(req.query.texto).toLowerCase();
    eventos = eventos.filter(e => e.texto.toLowerCase().includes(t));
  }
  const total = eventos.length;
  res.json({
    total, pagina, porPagina,
    totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
    itens: eventos.slice((pagina - 1) * porPagina, pagina * porPagina),
  });
});

// ---------------- Recibo e ticket (impressão 80mm) ----------------
// Dados para a impressão pelo navegador (@media print no frontend).
// Impressora térmica de rede/USB direta fica para a implantação com
// hardware — ver README.
function podeVerComanda(usuario, c) {
  if (usuario.perfil === 'PORTARIA') return c.status === 'ABERTA';
  if (!(ehGarcom(usuario) && c.status === 'FECHADA')) return true;
  const lancei = db.prepare('SELECT count(*) n FROM itens WHERE comanda_numero=? AND estabelecimento_id=? AND lancadoPor=?')
    .get(c.numero, estabAtual(), usuario.login).n > 0;
  return c.responsavel === usuario.login || lancei;
}
app.get('/api/comandas/:numero/recibo', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (!podeVerComanda(req.usuario, c))
    return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  const cfg = configCasa();
  const clienteFiado = c.clienteId
    ? db.prepare('SELECT nome FROM clientes WHERE id=? AND estabelecimento_id=?').get(c.clienteId, estabAtual()) : null;
  res.json({
    nomeBar: cfg.nomeBar, textoRecibo: cfg.textoRecibo,
    numero: c.numero, tipo: c.tipo, cliente: c.cliente, responsavel: c.responsavel,
    responsavelNome: c.responsavelNome || nomeDoLogin(c.responsavel),
    clienteFiado: clienteFiado ? clienteFiado.nome : null,
    abertura: c.abertura, fechamento: c.fechamento, status: c.status,
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      qtd: i.qtd, produtoNome: i.produtoNome, obs: i.obs, lancadoPor: i.lancadoPor,
      lancadoPorNome: i.lancadoPorNome || nomeDoLogin(i.lancadoPor),
      precoUnitCentavos: i.precoUnitCentavos, subtotalCentavos: i.subtotalCentavos, pago: i.pago,
    })),
    subtotalCentavos: c.subtotalCentavos,
    taxaServicoCentavos: c.taxaServicoCentavos,
    taxaServicoPercentual: c.taxaServicoPercentual,
    descontoCentavos: c.descontoCentavos,
    totalFinalCentavos: c.status === 'FECHADA' ? c.totalFinalCentavos : null,
    valorPagoParcialCentavos: c.valorPagoParcialCentavos,
    formaPagamento: c.formaPagamento, parcelas: c.pagamentos,
    nfce: {
      status: c.nfce_status, chave: c.nfce_chave, protocolo: c.nfce_protocolo,
      url: c.nfce_url, erro: c.nfce_erro, emitidaEm: c.nfce_emitida_em,
    },
    emitidoEm: agora(), emitidoPor: req.usuario.login, emitidoPorNome: req.usuario.nome,
  });
});
// Ticket de pedido p/ cozinha-bar: itens ativos, SEM preços.
app.get('/api/comandas/:numero/ticket-pedido', auth, (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (!podeVerComanda(req.usuario, c))
    return res.status(403).json({ erro: 'Acesso negado: essa comanda fechada não é sua.' });
  res.json({
    nomeBar: configCasa().nomeBar, numero: c.numero, tipo: c.tipo, cliente: c.cliente,
    responsavel: c.responsavel, responsavelNome: c.responsavelNome || nomeDoLogin(c.responsavel),
    abertura: c.abertura, emitidoEm: agora(),
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      qtd: i.qtd, produtoNome: i.produtoNome, obs: i.obs, lancadoPor: i.lancadoPor,
      lancadoPorNome: i.lancadoPorNome || nomeDoLogin(i.lancadoPor), hora: i.hora,
    })),
  });
});

}
return { registrarGestaoBase, registrarGestaoDashboard };
};
