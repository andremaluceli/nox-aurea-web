// src/rotas/admin-sistema.js — estabelecimento/exportação, super-admin, backup/restore e persistência.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasAdminSistema(deps) {
const { BACKUP_COPIA_DIR, BACKUP_DIR, BACKUP_INTERVALO_HORAS, BACKUP_MANTER, DB_PATH, JOURNAL_MODE, SENHA_MIN_ADMIN, TERMOS_VERSAO, TRIAL_DIAS_PADRAO, VERSAO, agora, apagarDadosDemonstracao, apagarEstabelecimentoCompleto, auth, backupAutomatico, centavosDeReais, chaveIdempotenciaValida, configCasa, criarDadosDemonstracao, criarEstabelecimento, criarHash, db, estabAtual, estabelecimentoPorId, estabelecimentoPublico, exigir, fs, garantirConfigPadrao, getConfig, loginValido, montarBackup, normalizarLogin, path, publico, registrar, salvarCodigoRecuperacao, senhaValida, setConfig, superAuth, registrarLog, logErro } = deps;
function registrarAdminSistema(app) {
// ---------------- Estabelecimento: info, QR, exportação, demonstração ----------------
app.get('/api/estabelecimento', auth, (req, res) => {
  res.json({ estabelecimento: estabelecimentoPublico(req.estabelecimento) });
});
// Link + QR do cardápio público do bar (p/ imprimir e colar na mesa).
app.get('/api/estabelecimento/cardapio-qr', auth, exigir('ADMINISTRADOR'), async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/cardapio/${req.estabelecimento.slug}`;
  try {
    const QRCode = require('qrcode');
    const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 320 });
    res.json({ url, qrSvg });
  } catch (e) {
    logErro('Falha ao gerar QR do cardápio', e, req);
    res.json({ url, qrSvg: null });
  }
});
// Exportação completa dos dados do estabelecimento (LGPD): é o backup
// + metadados. Só ADMIN, só o próprio bar. Guarde o arquivo: contém
// hashes de senha e segredos de configuração (ex.: token de NFC-e).
app.get('/api/estabelecimento/exportacao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const dados = montarBackup(estabAtual());
  registrar(`Exportação completa dos dados gerada por ${req.usuario.login} (LGPD)`);
  res.setHeader('Content-Disposition', 'attachment; filename="nox-aurea-exportacao.json"');
  res.json({
    ...dados,
    exportacao: {
      geradoEm: agora(), geradoPor: req.usuario.login,
      estabelecimento: estabelecimentoPublico(req.estabelecimento),
      termosVersao: TERMOS_VERSAO,
    },
  });
});
app.post('/api/demonstracao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const r = db.transaction(() => criarDadosDemonstracao(estabAtual(), req.usuario.login))();
  res.status(201).json({ ok: true, ...r });
});
app.delete('/api/demonstracao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const r = apagarDadosDemonstracao(estabAtual());
  res.json({ ok: true, apagados: r });
});

// ---------------- Super-admin (dono do sistema) ----------------
// Sem SUPER_ADMIN_TOKEN válido no ambiente, estas rotas respondem 404
// como se não existissem. Com token (header X-Super-Admin-Token,
// comparação em tempo constante): provisionar/listar/ativar/desativar/
// estender trial/excluir estabelecimentos. O token nunca é registrado.
app.post('/api/super/estabelecimentos', superAuth, (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 80);
  const adminLogin = normalizarLogin(req.body?.adminLogin);
  const adminSenha = req.body?.adminSenha;
  const trialDias = req.body?.trialDias === undefined ? TRIAL_DIAS_PADRAO : req.body.trialDias;
  const cardapioInicial = req.body?.cardapioInicial === 'vazio' ? 'vazio' : 'padrao';
  if (!nome) return res.status(400).json({ erro: 'Nome do estabelecimento é obrigatório.' });
  if (!loginValido(adminLogin))
    return res.status(400).json({ erro: 'Login do admin inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!senhaValida(adminSenha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  if (!Number.isInteger(trialDias) || trialDias < 0 || trialDias > 365)
    return res.status(400).json({ erro: 'trialDias inválido: inteiro de 0 (sem vencimento) a 365.' });
  if (req.body?.aceiteTermos !== true)
    return res.status(400).json({ erro: 'Confirme o aceite dos Termos/Privacidade pelo estabelecimento (aceiteTermos: true).' });
  if (db.prepare('SELECT id FROM usuarios WHERE login=?').get(adminLogin))
    return res.status(409).json({ erro: 'Login já existe (login é único entre todos os estabelecimentos).' });
  let resultado;
  try {
    resultado = db.transaction(() => {
      const estab = criarEstabelecimento({
        nome, trialDias: trialDias === 0 ? null : trialDias,
        plano: typeof req.body?.plano === 'string' && req.body.plano.trim()
          ? req.body.plano.trim().slice(0, 40) : undefined,
        cardapioInicial,
      });
      db.prepare('UPDATE estabelecimentos SET termos_aceito_em=?, termos_versao=? WHERE id=?')
        .run(agora(), TERMOS_VERSAO, estab.id);
      const { salt, hash } = criarHash(adminSenha);
      const r = db.prepare(`INSERT INTO usuarios
        (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
        VALUES (?,?,?,?,?,1,?,?)`)
        .run(req.body?.adminNome || 'Administrador', adminLogin, hash, salt,
          'ADMINISTRADOR', configCasa(estab.id).comissaoPadraoPercentual, estab.id);
      const codigoRecuperacao = salvarCodigoRecuperacao(estab.id);
      if (req.body?.dadosDemonstracao === true) criarDadosDemonstracao(estab.id, adminLogin);
      registrar(`Estabelecimento provisionado pelo suporte (admin ${adminLogin}, trial ${trialDias} dia(s))`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), adminId: Number(r.lastInsertRowid), codigoRecuperacao };
    })();
  } catch (e) {
    logErro('Falha ao provisionar estabelecimento (transação revertida)', e, req);
    return res.status(500).json({ erro: 'Falha ao provisionar o estabelecimento.' });
  }
  registrarLog('info', `Super-admin provisionou o estabelecimento ${resultado.estab.id} (${resultado.estab.nome}).`);
  res.status(201).json({
    ok: true,
    estabelecimento: estabelecimentoPublico(resultado.estab),
    admin: publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(resultado.adminId)),
    codigoRecuperacao: resultado.codigoRecuperacao,
  });
});
app.get('/api/super/estabelecimentos', superAuth, (req, res) => {
  const lista = db.prepare('SELECT * FROM estabelecimentos ORDER BY id').all().map(e => ({
    ...estabelecimentoPublico(e),
    contagens: {
      usuarios: db.prepare('SELECT count(*) c FROM usuarios WHERE estabelecimento_id=?').get(e.id).c,
      produtos: db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(e.id).c,
      comandas: db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(e.id).c,
      clientes: db.prepare('SELECT count(*) c FROM clientes WHERE estabelecimento_id=?').get(e.id).c,
    },
  }));
  res.json(lista);
});
function superEstabelecimento(req, res) {
  const e = estabelecimentoPorId(Number(req.params.id));
  if (!e) { res.status(404).json({ erro: 'Estabelecimento não encontrado.' }); return null; }
  return e;
}
app.post('/api/super/estabelecimentos/:id/ativar', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  db.prepare('UPDATE estabelecimentos SET ativo=1 WHERE id=?').run(e.id);
  registrar('Estabelecimento ativado pelo suporte.', e.id);
  registrarLog('info', `Super-admin ativou o estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
app.post('/api/super/estabelecimentos/:id/desativar', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  db.prepare('UPDATE estabelecimentos SET ativo=0 WHERE id=?').run(e.id);
  registrar('Estabelecimento desativado pelo suporte (dados preservados).', e.id);
  registrarLog('info', `Super-admin desativou o estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
app.post('/api/super/estabelecimentos/:id/trial', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  let trialAte;
  if (req.body?.trialAte === null) trialAte = null; // sem vencimento
  else if (typeof req.body?.trialAte === 'string' && !Number.isNaN(Date.parse(req.body.trialAte)))
    trialAte = new Date(req.body.trialAte).toISOString();
  else if (Number.isInteger(req.body?.dias) && req.body.dias > 0 && req.body.dias <= 365) {
    const base = Math.max(Date.now(), e.trial_ate ? new Date(e.trial_ate).getTime() : 0);
    trialAte = new Date(base + req.body.dias * 86400000).toISOString();
  } else return res.status(400).json({ erro: 'Informe dias (1 a 365) para estender, trialAte (data ISO) ou trialAte: null (sem vencimento).' });
  db.prepare('UPDATE estabelecimentos SET trial_ate=? WHERE id=?').run(trialAte, e.id);
  registrar(`Trial ajustado pelo suporte: ${trialAte ? 'até ' + trialAte : 'sem vencimento'}.`, e.id);
  registrarLog('info', `Super-admin ajustou o trial do estabelecimento ${e.id} (${e.nome}).`);
  res.json({ ok: true, estabelecimento: estabelecimentoPublico(estabelecimentoPorId(e.id)) });
});
// Exclusão definitiva do estabelecimento (LGPD): apaga TODOS os dados
// dele e só dele. Exige confirmação explícita no corpo e registra no
// log do servidor. Sem volta — exporte antes se precisar.
app.delete('/api/super/estabelecimentos/:id', superAuth, (req, res) => {
  const e = superEstabelecimento(req, res); if (!e) return;
  if (req.body?.confirmar !== true)
    return res.status(400).json({ erro: 'Exclusão exige confirmação explícita: envie {"confirmar": true}.' });
  apagarEstabelecimentoCompleto(e.id);
  registrarLog('info', `Super-admin EXCLUIU o estabelecimento ${e.id} (${e.nome}) e todos os dados dele.`);
  res.json({ ok: true, excluido: { id: e.id, nome: e.nome } });
});

app.get('/api/admin/persistencia', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const dir = path.dirname(DB_PATH);
  let diretorioGravavel = false;
  try { fs.accessSync(dir, fs.constants.W_OK); diretorioGravavel = true; } catch { /* sem escrita */ }
  let tamanhoBytes = null;
  try { tamanhoBytes = fs.statSync(DB_PATH).size; } catch { /* arquivo ainda não criado */ }
  const naRender = process.env.RENDER === 'true';
  const avisos = [];
  if (naRender && !DB_PATH.startsWith('/var/data'))
    avisos.push('Render sem disco persistente montado em /var/data: os dados somem em restart/redeploy. Use disco pago ou a hospedagem Oracle.');
  if (!diretorioGravavel) avisos.push('Pasta do banco NÃO é gravável pelo processo.');
  if (!BACKUP_DIR) avisos.push('Backup automático desligado (defina NOX_BACKUP_DIR). Resta o backup manual do admin.');
  if (BACKUP_DIR && !BACKUP_COPIA_DIR) avisos.push('Backup automático só local (defina NOX_BACKUP_COPIA_DIR p/ cópia fora da máquina).');
  res.json({
    versao: VERSAO,
    banco: { caminho: DB_PATH, diretorio: dir, diretorioGravavel, tamanhoBytes, journalMode: JOURNAL_MODE },
    ambiente: naRender ? 'render' : (process.env.NOX_AMBIENTE || 'local-ou-vm'),
    backupAutomatico: {
      ativo: backupAutomatico.ativo,
      intervaloHoras: BACKUP_DIR ? BACKUP_INTERVALO_HORAS : null,
      manter: BACKUP_DIR ? BACKUP_MANTER : null,
      copiaExternaConfigurada: !!BACKUP_COPIA_DIR,
      ultimoEm: backupAutomatico.ultimoEm,
      ultimoArquivo: backupAutomatico.ultimoArquivo,
      ultimaCopiaExternaEm: backupAutomatico.ultimaCopiaExternaEm,
      ultimoErro: backupAutomatico.ultimoErro,
    },
    avisos,
  });
});

app.get('/api/backup', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const backup = montarBackup();
  const tamanhoBytes = Buffer.byteLength(JSON.stringify(backup), 'utf8');
  const r = db.prepare('INSERT INTO backups (data, quem, tamanhoBytes, versao, estabelecimento_id) VALUES (?,?,?,3,?)')
    .run(agora(), req.usuario.login, tamanhoBytes, estabAtual());
  registrar(`Backup gerado por ${req.usuario.login} (${tamanhoBytes} bytes)`);
  res.json({ ...backup, backupRegistro: { id: Number(r.lastInsertRowid), tamanhoBytes } });
});
// Status p/ o banner do ADMIN: último backup e se está vencido (>7d).
app.get('/api/backup/status', auth, exigir('ADMINISTRADOR'), (req, res) => {
  const ultimo = db.prepare('SELECT * FROM backups WHERE estabelecimento_id=? ORDER BY id DESC LIMIT 1')
    .get(estabAtual()) || null;
  let diasDesdeUltimo = null;
  if (ultimo) {
    const quando = new Date(String(ultimo.data).replace(' ', 'T') + 'Z').getTime();
    diasDesdeUltimo = Math.floor((Date.now() - quando) / 86400000);
  }
  res.json({
    ultimo, diasDesdeUltimo,
    alerta: !ultimo || diasDesdeUltimo > 7,
    totalBackups: db.prepare('SELECT count(*) c FROM backups WHERE estabelecimento_id=?').get(estabAtual()).c,
  });
});
// Comportamento definido (RC1): restaurar é uma transação atômica
// que SUBSTITUI os dados atuais do bar pelos do arquivo (rollback
// p/ o ponto do backup). Requisições que chegam durante esperam a
// transação e depois recebem erro claro (401: sessões dos outros
// usuários são derrubadas; só a do admin que restaurou sobrevive) —
// nunca 500 nem escrita parcial. Venda feita DEPOIS do backup e
// antes da restauração sai dos dados restaurados: por isso, com
// NOX_BACKUP_DIR ligado, um snapshot pré-restore é gravado antes
// (recuperável), e a resposta avisa. Sem backup automático, baixe
// um backup manual antes de restaurar (MANUAL.md).
app.post('/api/restore', auth, exigir('ADMINISTRADOR'), async (req, res) => {
  const b = req.body || {};
  if (b.app !== 'NOX AUREA' || !Array.isArray(b.produtos) || !Array.isArray(b.comandas) || !Array.isArray(b.itens) || !Array.isArray(b.usuarios))
    return res.status(400).json({ erro: 'Arquivo de backup inválido.' });
  for (const campo of ['clientes', 'pagamentos', 'fiadoBaixas', 'historico', 'config',
      'backups', 'lancamentosIdempotentes', 'preferenciasGarcom'])
    if (b[campo] !== undefined && b[campo] !== null && !Array.isArray(b[campo]))
      return res.status(400).json({ erro: `Arquivo de backup inválido: ${campo} precisa ser uma lista.` });
  if (Array.isArray(b.config)) {
    const chaves = new Set();
    for (const cf of b.config) {
      if (!cf || typeof cf.chave !== 'string' || chaves.has(cf.chave))
        return res.status(400).json({ erro: 'Arquivo de backup inválido: config com chave repetida ou inválida.' });
      chaves.add(cf.chave);
    }
  }
  const estabId = estabAtual();
  const tokenAtual = (req.headers.authorization || '').replace(/^Bearer /, '');
  const emCentavos = (obj, campoCentavos, campoReais) =>
    obj[campoCentavos] !== undefined && obj[campoCentavos] !== null
      ? Math.round(obj[campoCentavos]) : centavosDeReais(obj[campoReais]);
  let backupPrevio = null;
  if (BACKUP_DIR) {
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const destinoPrevio = path.join(BACKUP_DIR,
        `nox-aurea-pre-restore-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
      await db.backup(destinoPrevio);
      try { fs.chmodSync(destinoPrevio, 0o600); } catch { /* sem chmod */ }
      backupPrevio = path.basename(destinoPrevio);
    } catch (e) {
      return res.status(500).json({ erro: 'Não foi possível gravar o snapshot pré-restauração; restauração cancelada sem alterar nada.' });
    }
  }
  const usuariosIgnorados = [];
  try {
    db.transaction(() => {
      // Apaga SÓ os dados do próprio estabelecimento.
      const manterAdminAtual = !b.usuarios.some(u => normalizarLogin(u.login) === req.usuario.login);
      db.prepare('DELETE FROM sessoes WHERE estabelecimento_id=? AND token<>?').run(estabId, tokenAtual);
      for (const tabela of ['preferencias_produto', 'lancamentos_idempotentes', 'operacoes_idempotentes', 'fiado_baixas', 'pagamentos', 'itens',
        'comandas', 'clientes', 'produtos', 'historico', 'backups'])
        db.prepare(`DELETE FROM ${tabela} WHERE estabelecimento_id=?`).run(estabId);
      db.prepare('DELETE FROM config WHERE estabelecimento_id=?').run(estabId);
      if (manterAdminAtual)
        db.prepare('DELETE FROM usuarios WHERE estabelecimento_id=? AND id<>?').run(estabId, req.usuario.id);
      else
        db.prepare('DELETE FROM usuarios WHERE estabelecimento_id=?').run(estabId);
      // ID do arquivo é preservado se estiver livre; senão remapeia.
      const livre = (tabela, coluna, valor) => valor !== null && valor !== undefined
        && !db.prepare(`SELECT 1 FROM ${tabela} WHERE ${coluna}=?`).get(valor);
      const mapaProdutos = new Map(), mapaClientes = new Map(), mapaComandas = new Map(),
        mapaPagamentos = new Map(), mapaItens = new Map();
      const insProduto = db.prepare(`INSERT INTO produtos
        (id, nome, categoria, precoCentavos, precoCustoCentavos, estoque, estoqueMinimo, ativo, opcoes, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const pr of b.produtos) {
        const r = insProduto.run(livre('produtos', 'id', pr.id) ? pr.id : null, pr.nome, pr.categoria,
          emCentavos(pr, 'precoCentavos', 'preco'), pr.precoCustoCentavos ?? null,
          pr.estoque, pr.estoqueMinimo, pr.ativo ?? 1, pr.opcoes ?? null, estabId);
        mapaProdutos.set(pr.id, Number(r.lastInsertRowid));
      }
      const insCliente = db.prepare(`INSERT INTO clientes
        (id, nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, demonstracao, cpf)
        VALUES (?,?,?,?,?,?,?,?,?)`);
      for (const cl of (b.clientes || [])) {
        const r = insCliente.run(livre('clientes', 'id', cl.id) ? cl.id : null, cl.nome, cl.telefone ?? '',
          cl.limiteFiadoCentavos ?? centavosDeReais(cl.limiteFiado), cl.ativo ?? 1, cl.criado_em ?? null,
          estabId, cl.demonstracao ? 1 : 0, cl.cpf ?? null);
        mapaClientes.set(cl.id, Number(r.lastInsertRowid));
      }
      const insComanda = db.prepare(`INSERT INTO comandas
        (numero, tipo, cliente, responsavel, obs, abertura, fechamento, status,
         descontoCentavos, formaPagamento, totalFinalCentavos, taxaServicoCentavos,
         taxaServicoPercentual, clienteId, estabelecimento_id, demonstracao,
         nfce_status, nfce_chave, nfce_protocolo, nfce_url, nfce_erro, nfce_emitida_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const c of b.comandas) {
        const r = insComanda.run(livre('comandas', 'numero', c.numero) ? c.numero : null,
          c.tipo, c.cliente, c.responsavel, c.obs, c.abertura, c.fechamento, c.status,
          emCentavos(c, 'descontoCentavos', 'desconto'), c.formaPagamento,
          emCentavos(c, 'totalFinalCentavos', 'totalFinal'),
          c.taxaServicoCentavos ?? 0, c.taxaServicoPercentual ?? null,
          c.clienteId != null ? (mapaClientes.get(c.clienteId) ?? null) : null, estabId,
          c.demonstracao ? 1 : 0, c.nfce_status ?? null, c.nfce_chave ?? null,
          c.nfce_protocolo ?? null, c.nfce_url ?? null, c.nfce_erro ?? null, c.nfce_emitida_em ?? null);
        mapaComandas.set(c.numero, Number(r.lastInsertRowid));
      }
      const insPagamento = db.prepare(`INSERT INTO pagamentos
        (id, comanda_numero, cliente_id, forma, valorCentavos, recebidoCentavos, trocoCentavos,
         tipo, subtotalCentavos, taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id, grupo_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const pg of (b.pagamentos || [])) {
        if (!mapaComandas.has(pg.comanda_numero)) continue;
        const r = insPagamento.run(livre('pagamentos', 'id', pg.id) ? pg.id : null,
          mapaComandas.get(pg.comanda_numero),
          pg.cliente_id != null ? (mapaClientes.get(pg.cliente_id) ?? null) : null, pg.forma,
          pg.valorCentavos, pg.recebidoCentavos ?? null, pg.trocoCentavos ?? 0, pg.tipo || 'FECHAMENTO',
          pg.subtotalCentavos ?? null, pg.taxaServicoCentavos ?? null, pg.descontoCentavos ?? null,
          pg.registradoPor ?? null, pg.data ?? null, estabId,
          typeof pg.grupo_id === 'string' ? pg.grupo_id : null);
        mapaPagamentos.set(pg.id, Number(r.lastInsertRowid));
      }
      const insItem = db.prepare(`INSERT INTO itens
        (id, comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, pago, pagamentoId, estabelecimento_id, rodada_id, baixou_estoque, cancelado_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const i of b.itens) {
        if (!mapaComandas.has(i.comanda_numero) || !mapaProdutos.has(i.produto_id)) continue;
        const r = insItem.run(livre('itens', 'id', i.id) ? i.id : null,
          mapaComandas.get(i.comanda_numero), mapaProdutos.get(i.produto_id), i.qtd,
          emCentavos(i, 'precoUnitCentavos', 'precoUnit'), i.obs, i.status, i.lancadoPor, i.hora,
          i.pago ? 1 : 0, i.pagamentoId != null ? (mapaPagamentos.get(i.pagamentoId) ?? null) : null, estabId,
          typeof i.rodada_id === 'string' ? i.rodada_id : null,
          i.baixou_estoque === 0 || i.baixou_estoque === 1 ? i.baixou_estoque : null,
          typeof i.cancelado_em === 'string' ? i.cancelado_em : null);
        mapaItens.set(i.id, Number(r.lastInsertRowid));
      }
      const insBaixa = db.prepare(`INSERT INTO fiado_baixas
        (id, cliente_id, comanda_numero, forma, valorCentavos, registradoPor, data, obs, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?)`);
      for (const bx of (b.fiadoBaixas || [])) {
        if (!mapaClientes.has(bx.cliente_id)) continue;
        insBaixa.run(livre('fiado_baixas', 'id', bx.id) ? bx.id : null, mapaClientes.get(bx.cliente_id),
          bx.comanda_numero != null ? (mapaComandas.get(bx.comanda_numero) ?? null) : null, bx.forma,
          bx.valorCentavos, bx.registradoPor ?? null, bx.data ?? null, bx.obs ?? '', estabId);
      }
      const insHistorico = db.prepare('INSERT INTO historico (id, data, texto, estabelecimento_id) VALUES (?,?,?,?)');
      for (const h of (b.historico || []))
        insHistorico.run(livre('historico', 'id', h.id) ? h.id : null, h.data, h.texto, estabId);
      const insConfig = db.prepare('INSERT INTO config (estabelecimento_id, chave, valor) VALUES (?,?,?)');
      for (const cf of (b.config || [])) {
        if (cf.chave === 'totalCaixa') // backup v1: reais -> centavos
          insConfig.run(estabId, 'totalCaixaCentavos', String(centavosDeReais(parseFloat(cf.valor) || 0)));
        else insConfig.run(estabId, cf.chave, cf.valor);
      }
      garantirConfigPadrao(estabId, req.estabelecimento.nome);
      if (getConfig('catalogoVersao', estabId) === null) setConfig('catalogoVersao', '2', estabId);
      const insUsuario = db.prepare(`INSERT INTO usuarios
        (id, nome, login, senhaHash, salt, perfil, ativo, taxaComissao, tentativas, bloqueado,
         trocarSenha, bloqueado_ate, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      const loginsRestaurados = new Set();
      for (const u of b.usuarios) {
        const login = normalizarLogin(u.login);
        // Login que já existe em outro bar (ou repetido no arquivo):
        // ignora e avisa — nunca rouba a conta de outro estabelecimento.
        if (!loginValido(login) || loginsRestaurados.has(login)
            || db.prepare('SELECT id FROM usuarios WHERE login=?').get(login)) {
          usuariosIgnorados.push(u.login);
          continue;
        }
        insUsuario.run(livre('usuarios', 'id', u.id) ? u.id : null, u.nome, login, u.senhaHash, u.salt,
          u.perfil, u.ativo ?? 1, u.taxaComissao, u.tentativas || 0, u.bloqueado || 0,
          u.trocarSenha || 0, u.bloqueado_ate ?? null, estabId);
        loginsRestaurados.add(login);
      }
      const insBackup = db.prepare(
        'INSERT INTO backups (id, data, quem, tamanhoBytes, versao, estabelecimento_id) VALUES (?,?,?,?,?,?)');
      for (const bk of (b.backups || []))
        insBackup.run(livre('backups', 'id', bk.id) ? bk.id : null, bk.data, bk.quem,
          bk.tamanhoBytes, bk.versao ?? 2, estabId);
      const insIdempotente = db.prepare(`INSERT OR IGNORE INTO lancamentos_idempotentes
        (usuario_login, chave, item_id, comanda_numero, produto_id, criado_em, estabelecimento_id)
        VALUES (?,?,?,?,?,?,?)`);
      for (const l of (b.lancamentosIdempotentes || [])) {
        const login = normalizarLogin(l.usuario_login);
        if (!loginsRestaurados.has(login) && login !== req.usuario.login) continue;
        if (l.usuario_login && chaveIdempotenciaValida(l.chave))
          insIdempotente.run(login, l.chave,
            l.item_id != null ? (mapaItens.get(l.item_id) ?? null) : null,
            l.comanda_numero != null ? (mapaComandas.get(l.comanda_numero) ?? null) : null,
            l.produto_id != null ? (mapaProdutos.get(l.produto_id) ?? null) : null,
            l.criado_em ?? null, estabId);
      }
      // v3: preferências do garçom — remapeia usuário (pelo login,
      // só quem foi restaurado ou é o admin atual) e produto; login
      // que existe em outro bar nunca recebe preferência aqui.
      const insPreferencia = db.prepare(`INSERT OR REPLACE INTO preferencias_produto
        (usuario_id, estabelecimento_id, produto_id, favorito, ultima_opcao, atualizado_em)
        VALUES (?,?,?,?,?,?)`);
      for (const pf of (b.preferenciasGarcom || b.preferencias || [])) {
        const loginPf = normalizarLogin(pf.usuario_login || pf.login);
        if (!loginsRestaurados.has(loginPf) && loginPf !== req.usuario.login) continue;
        const dono = db.prepare('SELECT id FROM usuarios WHERE login=? AND estabelecimento_id=?')
          .get(loginPf, estabId);
        const produtoId = mapaProdutos.get(pf.produto_id ?? pf.produtoId);
        if (!dono || !produtoId) continue;
        insPreferencia.run(dono.id, estabId, produtoId, pf.favorito ? 1 : 0,
          pf.ultima_opcao ?? pf.ultimaOpcao ?? null, pf.atualizado_em ?? null);
      }
      // A sessão atual continua válida, apontando p/ o admin restaurado
      // (ou mantido, se o arquivo não tinha o login dele).
      const adminAgora = db.prepare('SELECT id FROM usuarios WHERE login=? AND estabelecimento_id=?')
        .get(req.usuario.login, estabId);
      if (adminAgora)
        db.prepare('UPDATE sessoes SET usuario_id=?, estabelecimento_id=? WHERE token=?')
          .run(adminAgora.id, estabId, tokenAtual);
      registrar('Backup restaurado por ' + req.usuario.login
        + (usuariosIgnorados.length ? ` (usuários ignorados por login já existente: ${usuariosIgnorados.join(', ')})` : ''), estabId);
    })();
    res.json({ ok: true, usuariosIgnorados, backupPrevio, aviso: 'Dados substituídos pelos do arquivo; sessões dos outros usuários foram encerradas.' });
  } catch (e) {
    logErro('Falha ao restaurar backup', e, req);
    res.status(500).json({ erro: 'Falha ao restaurar backup. Confira se o arquivo é um backup válido do NOX AUREA.' });
  }
});

}
return { registrarAdminSistema };
};
