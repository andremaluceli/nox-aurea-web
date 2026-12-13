// src/rotas/auth-rotas.js — health, setup, login, recuperação, me/senha + dados de demonstração.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasAuth(deps) {
const { BLOQUEIO_MINUTOS, INICIO, RECUPERACAO_BLOQUEIO_MS, RECUPERACAO_MAX_ERROS, SENHA_MIN_ADMIN, SESSAO_HORAS, TERMOS_VERSAO, VERSAO, agora, apagarEstabelecimentoCompleto, auth, configCasa, criarEstabelecimento, criarHash, crypto, db, demoExpirada, desbloquearSeExpirou, estaBloqueado, estabelecimentoPorId, estabelecimentoPublico, estadoEstabelecimento, exigir, falhasRecuperacaoPorIp, garantirConfigPadrao, getConfig, limparDemosExpiradas, loginThrottled, loginValido, mensagemBloqueioEstab, minutosRestantes, normalizarCodigo, normalizarLogin, percentualEmCentavos, publico, recuperacaoThrottled, registrar, registrarFalhaLogin, salvarCodigoRecuperacao, semearCatalogo, senhaMinima, senhaValida, setConfig, slugDe, textoCurto, verificarSenha, logErro, versaoSchemaAtual, MIGRACOES } = deps;
const qtdUsuariosReais = () => db.prepare(`SELECT count(*) c FROM usuarios u
  JOIN estabelecimentos e ON e.id=u.estabelecimento_id WHERE COALESCE(e.demo,0)=0`).get().c;
// Dados de demonstração (onboarding): cliente + comandas MARCADOS como
// demonstração (coluna demonstracao=1 e texto [DEMONSTRAÇÃO]), nunca
// misturados sem marca. Apagar devolve o estoque dos itens ativos e
// tira do caixa o pagamento da comanda fechada de exemplo.
function criarDadosDemonstracao(estabelecimentoId, loginAdmin) {
  const jaTem = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=? AND demonstracao=1')
    .get(estabelecimentoId).c;
  if (jaTem > 0) return { jaExistia: true };
  const produtos = db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? AND ativo=1 ORDER BY id LIMIT 2')
    .all(estabelecimentoId);
  const cl = db.prepare(`INSERT INTO clientes
    (nome, telefone, limiteFiadoCentavos, ativo, criado_em, estabelecimento_id, demonstracao)
    VALUES ('[DEMONSTRAÇÃO] Cliente exemplo', '', 20000, 1, ?, ?, 1)`)
    .run(agora(), estabelecimentoId);
  const clienteId = Number(cl.lastInsertRowid);
  const insComanda = db.prepare(`INSERT INTO comandas
    (tipo, cliente, responsavel, obs, abertura, status, descontoCentavos, formaPagamento,
     totalFinalCentavos, clienteId, estabelecimento_id, demonstracao)
    VALUES ('MESA', ?, ?, '[DEMONSTRAÇÃO] Pode apagar em Configurações.', ?, 'ABERTA', 0, '', 0, ?, ?, 1)`);
  const insItem = db.prepare(`INSERT INTO itens
    (comanda_numero, produto_id, qtd, precoUnitCentavos, obs, status, lancadoPor, hora, estabelecimento_id, baixou_estoque)
    VALUES (?,?,1,?,'[DEMONSTRAÇÃO]','ATIVO',?,?,?,?)`);
  const aberta = insComanda.run('[DEMONSTRAÇÃO] Mesa exemplo', loginAdmin, agora(), clienteId, estabelecimentoId);
  let subtotalFechada = 0;
  for (const pr of produtos) {
    if (pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 0)
      db.prepare('UPDATE produtos SET estoque=estoque-1 WHERE id=?').run(pr.id);
    insItem.run(Number(aberta.lastInsertRowid), pr.id, pr.precoCentavos, loginAdmin, agora(), estabelecimentoId,
      pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 0 ? 1 : 0);
  }
  const fechada = insComanda.run('[DEMONSTRAÇÃO] Conta exemplo', loginAdmin, agora(), clienteId, estabelecimentoId);
  const numeroFechada = Number(fechada.lastInsertRowid);
  for (const pr of produtos) {
    if (pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 1)
      db.prepare('UPDATE produtos SET estoque=estoque-1 WHERE id=?').run(pr.id);
    insItem.run(numeroFechada, pr.id, pr.precoCentavos, loginAdmin, agora(), estabelecimentoId,
      pr.categoria !== 'QUARTO' && pr.categoria !== 'SERVICO' && pr.estoque > 1 ? 1 : 0);
    subtotalFechada += pr.precoCentavos;
  }
  const taxa = percentualEmCentavos(subtotalFechada, configCasa(estabelecimentoId).taxaServicoPadraoPercentual);
  const total = subtotalFechada + taxa;
  if (total > 0) {
    db.prepare(`INSERT INTO pagamentos
      (comanda_numero, cliente_id, forma, valorCentavos, tipo, subtotalCentavos,
       taxaServicoCentavos, descontoCentavos, registradoPor, data, estabelecimento_id)
      VALUES (?,?, 'PIX', ?, 'FECHAMENTO', ?, ?, 0, ?, ?, ?)`)
      .run(numeroFechada, clienteId, total, subtotalFechada, taxa, loginAdmin, agora(), estabelecimentoId);
    setConfig('totalCaixaCentavos',
      String((parseInt(getConfig('totalCaixaCentavos', estabelecimentoId) || '0', 10) || 0) + total),
      estabelecimentoId);
  }
  db.prepare(`UPDATE comandas SET status='FECHADA', fechamento=?, formaPagamento='PIX',
    totalFinalCentavos=?, taxaServicoCentavos=? WHERE numero=?`)
    .run(agora(), total, taxa, numeroFechada);
  registrar('Dados de demonstração criados (cliente e comandas marcados [DEMONSTRAÇÃO]).', estabelecimentoId);
  return { jaExistia: false, clienteId };
}
function apagarDadosDemonstracao(estabelecimentoId) {
  const comandas = db.prepare('SELECT numero FROM comandas WHERE estabelecimento_id=? AND demonstracao=1')
    .all(estabelecimentoId).map(c => c.numero);
  const clientes = db.prepare('SELECT id FROM clientes WHERE estabelecimento_id=? AND demonstracao=1')
    .all(estabelecimentoId).map(c => c.id);
  if (!comandas.length && !clientes.length) return { comandas: 0, clientes: 0 };
  db.transaction(() => {
    // Devolve estoque dos itens ativos e tira do caixa o que a demo pagou.
    const itens = db.prepare(`SELECT i.*, p.categoria FROM itens i JOIN produtos p ON p.id=i.produto_id
      WHERE i.estabelecimento_id=? AND i.comanda_numero IN (${comandas.map(() => '?').join(',') || 'NULL'})
        AND i.status='ATIVO'`).all(estabelecimentoId, ...comandas);
    for (const i of itens)
      if (i.baixou_estoque === 1 || (i.baixou_estoque == null && i.categoria !== 'QUARTO' && i.categoria !== 'SERVICO'))
        db.prepare('UPDATE produtos SET estoque=estoque+? WHERE id=? AND estabelecimento_id=?')
          .run(i.qtd, i.produto_id, estabelecimentoId);
    const pagoDemo = comandas.length ? db.prepare(`SELECT COALESCE(SUM(valorCentavos),0) s FROM pagamentos
      WHERE estabelecimento_id=? AND forma<>'FIADO'
        AND comanda_numero IN (${comandas.map(() => '?').join(',')})`)
      .get(estabelecimentoId, ...comandas).s : 0;
    if (pagoDemo > 0)
      setConfig('totalCaixaCentavos',
        String(Math.max(0, (parseInt(getConfig('totalCaixaCentavos', estabelecimentoId) || '0', 10) || 0) - pagoDemo)),
        estabelecimentoId);
    if (comandas.length) {
      const ph = comandas.map(() => '?').join(',');
      db.prepare(`DELETE FROM lancamentos_idempotentes WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM fiado_baixas WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM pagamentos WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM itens WHERE estabelecimento_id=? AND comanda_numero IN (${ph})`)
        .run(estabelecimentoId, ...comandas);
      db.prepare(`DELETE FROM comandas WHERE estabelecimento_id=? AND demonstracao=1`).run(estabelecimentoId);
    }
    db.prepare('DELETE FROM fiado_baixas WHERE estabelecimento_id=? AND cliente_id IN (SELECT id FROM clientes WHERE estabelecimento_id=? AND demonstracao=1)')
      .run(estabelecimentoId, estabelecimentoId);
    db.prepare('DELETE FROM clientes WHERE estabelecimento_id=? AND demonstracao=1').run(estabelecimentoId);
    registrar(`Dados de demonstração apagados (${comandas.length} comanda(s), ${clientes.length} cliente(s)).`, estabelecimentoId);
  })();
  return { comandas: comandas.length, clientes: clientes.length };
}

// Primeira abertura (onboarding): nome do bar -> admin -> usuários
// padrão opcionais -> cardápio inicial -> demonstração opcional, com
// aceite dos Termos/Privacidade registrado (data + versão). Sem senha
// padrão. A resposta traz o código de recuperação UMA vez.
// Se o banco foi migrado e já existe o estabelecimento legado (com o
// catálogo, mas sem nenhum usuário), o setup assume ESSE
// estabelecimento em vez de criar outro órfão.
function registrarRotasAuth(app) {
// ---------------- Setup / login ----------------
// Health público (monitoramento): sem nenhum dado sensível.
app.get('/api/health', (req, res) => {
  const uptimeSegundos = Math.floor((Date.now() - INICIO) / 1000);
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, versao: VERSAO, uptimeSegundos, banco: 'ok' });
  } catch (e) {
    logErro('/api/health: banco não respondeu', e, req);
    res.status(500).json({ ok: false, versao: VERSAO, uptimeSegundos, banco: 'erro' });
  }
});

// Readiness (separado do liveness acima, que mantém o contrato
// ok/versao/banco): pronto p/ receber tráfego = banco responde E
// schema migrado até a última versão conhecida. 503 quando não.
app.get('/api/health/ready', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    const schemaVersao = versaoSchemaAtual();
    const esperada = MIGRACOES[MIGRACOES.length - 1].versao;
    if (schemaVersao < esperada)
      return res.status(503).json({ ok: false, versao: VERSAO, banco: 'ok', schemaVersao, schemaEsperada: esperada });
    return res.json({ ok: true, versao: VERSAO, banco: 'ok', schemaVersao });
  } catch (e) {
    logErro('/api/health/ready: banco não respondeu', e, req);
    return res.status(503).json({ ok: false, versao: VERSAO, banco: 'erro' });
  }
});

// Usuários de demonstração NÃO contam: criar uma demo num servidor
// novo não pode bloquear a primeira abertura do dono de verdade.
app.get('/api/setup-needed', (req, res) => {
  res.json({ setupNeeded: qtdUsuariosReais() === 0 });
});

app.post('/api/setup', (req, res) => {
  if (qtdUsuariosReais() > 0)
    return res.status(409).json({ erro: 'Já existe usuário. Faça login como admin.' });
  const nomeBar = String(req.body?.nomeBar || req.body?.nomeEstabelecimento || 'NOX AUREA').trim().slice(0, 80) || 'NOX AUREA';
  const nome = req.body?.nome;
  const login = normalizarLogin(req.body?.login);
  const senha = req.body?.senha;
  const cardapioInicial = req.body?.cardapioInicial === 'vazio' ? 'vazio' : 'padrao';
  if (!loginValido(login))
    return res.status(400).json({ erro: 'Login inválido: use só letras minúsculas, números, ponto, hífen ou underline.' });
  if (!textoCurto(nome, 80)) return res.status(400).json({ erro: 'Nome do usuário até 80 caracteres.' });
  if (!senhaValida(senha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  if (req.body?.aceiteTermos !== true)
    return res.status(400).json({ erro: 'É preciso aceitar os Termos de Uso e a Política de Privacidade para continuar.' });
  // Usuários padrão opcionais (portaria/caixa/garçom), validados ANTES
  // de criar qualquer coisa: login único global e senha mínima.
  const padrao = Array.isArray(req.body?.usuariosPadrao) ? req.body.usuariosPadrao : [];
  if (padrao.length > 10) return res.status(400).json({ erro: 'Máximo de 10 usuários padrão no onboarding.' });
  const loginsVistos = new Set([login]);
  for (const u of padrao) {
    const l = normalizarLogin(u?.login);
    if (!['PORTARIA', 'CAIXA', 'GARCOM'].includes(u?.perfil))
      return res.status(400).json({ erro: 'Usuário padrão com perfil inválido: use PORTARIA, CAIXA ou GARCOM.' });
    if (!loginValido(l) || loginsVistos.has(l))
      return res.status(400).json({ erro: `Login de usuário padrão inválido ou repetido: ${u?.login || '(vazio)'}.` });
    if (!senhaValida(u?.senha, u.perfil))
      return res.status(400).json({ erro: `Senha do usuário ${l} precisa de no mínimo ${senhaMinima(u.perfil)} caracteres.` });
    loginsVistos.add(l);
  }
  for (const l of loginsVistos)
    if (db.prepare('SELECT id FROM usuarios WHERE login=?').get(l))
      return res.status(409).json({ erro: `O login "${l}" já está em uso (pode ser de uma demonstração temporária). Escolha outro login ou tente de novo em até 2 horas.` });
  let resultado;
  try {
    resultado = db.transaction(() => {
      let estab = db.prepare('SELECT * FROM estabelecimentos WHERE COALESCE(demo,0)=0 ORDER BY id LIMIT 1').get();
      if (estab) {
        // Estabelecimento legado da migração: assume, renomeia e ajusta
        // o cardápio conforme a escolha (só apaga catálogo sem comandas).
        const slug = estab.nome === nomeBar ? estab.slug : slugDe(nomeBar, estab.id);
        db.prepare('UPDATE estabelecimentos SET nome=?, slug=? WHERE id=?').run(nomeBar, slug, estab.id);
        garantirConfigPadrao(estab.id, nomeBar);
        setConfig('nomeBar', nomeBar, estab.id);
        const qtdComandas = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(estab.id).c;
        const qtdProdutos = db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(estab.id).c;
        if (cardapioInicial === 'vazio' && qtdComandas === 0) {
          db.prepare('DELETE FROM produtos WHERE estabelecimento_id=?').run(estab.id);
          setConfig('catalogoVersao', '2', estab.id);
        } else if (cardapioInicial === 'padrao' && qtdProdutos === 0) {
          semearCatalogo(estab.id);
        }
        estab = estabelecimentoPorId(estab.id);
      } else {
        estab = criarEstabelecimento({ nome: nomeBar, trialDias: null, plano: 'principal', cardapioInicial });
      }
      db.prepare('UPDATE estabelecimentos SET termos_aceito_em=?, termos_versao=? WHERE id=?')
        .run(agora(), TERMOS_VERSAO, estab.id);
      const taxa = configCasa(estab.id).comissaoPadraoPercentual;
      const { salt, hash } = criarHash(senha);
      const r = db.prepare(`INSERT INTO usuarios
        (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
        VALUES (?,?,?,?,?,1,?,?)`)
        .run(nome || 'Administrador', login, hash, salt, 'ADMINISTRADOR', taxa, estab.id);
      const adminId = Number(r.lastInsertRowid);
      const usuariosCriados = [];
      for (const u of padrao) {
        const h = criarHash(u.senha);
        db.prepare(`INSERT INTO usuarios
          (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, trocarSenha, estabelecimento_id)
          VALUES (?,?,?,?,?,1,?,1,?)`)
          .run(u.nome || normalizarLogin(u.login), normalizarLogin(u.login), h.hash, h.salt, u.perfil, taxa, estab.id);
        usuariosCriados.push(normalizarLogin(u.login));
      }
      const codigoRecuperacao = salvarCodigoRecuperacao(estab.id);
      if (req.body?.dadosDemonstracao === true) criarDadosDemonstracao(estab.id, login);
      registrar(`Administrador criado: ${login} (código de recuperação gerado; termos v${TERMOS_VERSAO} aceitos)`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), adminId, codigoRecuperacao, usuariosCriados };
    })();
  } catch (e) {
    logErro('Falha no setup (transação revertida)', e, req);
    return res.status(500).json({ erro: 'Falha ao concluir a primeira abertura. Tente de novo.' });
  }
  res.status(201).json({
    ok: true,
    usuario: publico(db.prepare('SELECT * FROM usuarios WHERE id=?').get(resultado.adminId)),
    estabelecimento: estabelecimentoPublico(resultado.estab),
    usuariosCriados: resultado.usuariosCriados,
    codigoRecuperacao: resultado.codigoRecuperacao,
  });
});

app.post('/api/login', (req, res) => {
  const ip = req.ip || 'desconhecido';
  if (loginThrottled(ip))
    return res.status(429).json({ erro: 'Muitas tentativas de login seguidas. Aguarde alguns minutos e tente de novo.' });
  const login = normalizarLogin(req.body?.login);
  const senha = req.body?.senha;
  // Login é único GLOBAL: é ele que resolve o estabelecimento.
  const u = db.prepare('SELECT * FROM usuarios WHERE login=?').get(login);
  // v3: usuário de demonstração expirada não autentica; o tenant demo
  // é apagado (e as outras demos vencidas também, limpeza preguiçosa).
  if (u) {
    const estabDemo = estabelecimentoPorId(u.estabelecimento_id);
    if (demoExpirada(estabDemo)) {
      apagarEstabelecimentoCompleto(estabDemo.id);
      limparDemosExpiradas();
      return res.status(410).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
    }
  }
  limparDemosExpiradas();
  if (!u || !u.ativo) {
    registrarFalhaLogin(ip);
    return res.status(401).json({ erro: 'Login ou senha inválidos.' }); // idem p/ inexistente/inativo
  }
  desbloquearSeExpirou(u); // prazo passou: desbloqueia sozinho e zera tentativas
  if (estaBloqueado(u)) {
    registrarFalhaLogin(ip);
    if (u.bloqueado_ate)
      return res.status(403).json({ erro: `Conta bloqueada após 3 tentativas. Tente de novo em ${minutosRestantes(u.bloqueado_ate)} minuto(s) ou peça ao admin para desbloquear.` });
    return res.status(403).json({ erro: 'Conta bloqueada. Peça ao admin para desbloquear.' });
  }
  if (typeof senha !== 'string' || !senha || !verificarSenha(senha, u.salt, u.senhaHash)) {
    registrarFalhaLogin(ip);
    const tent = (u.tentativas || 0) + 1;
    if (tent >= 3) {
      const ate = new Date(Date.now() + BLOQUEIO_MINUTOS * 60000).toISOString();
      db.prepare('UPDATE usuarios SET tentativas=?, bloqueado=1, bloqueado_ate=? WHERE id=?').run(tent, ate, u.id);
      registrar(`Conta bloqueada por ${BLOQUEIO_MINUTOS} min após 3 senhas erradas: ${u.login}`, u.estabelecimento_id);
      return res.status(403).json({ erro: `Conta bloqueada após 3 tentativas. Tente de novo em ${BLOQUEIO_MINUTOS} minutos ou peça ao admin para desbloquear.` });
    }
    db.prepare('UPDATE usuarios SET tentativas=? WHERE id=?').run(tent, u.id);
    // Mensagem única (não revela se o login existe nem quantas faltam).
    return res.status(401).json({ erro: 'Login ou senha inválidos.' });
  }
  // Senha certa, mas o bar está vencido/desativado: bloqueia com
  // mensagem clara, sem apagar dado nenhum (super-admin reativa).
  const estab = estabelecimentoPorId(u.estabelecimento_id);
  const estado = estadoEstabelecimento(estab);
  if (estado !== 'ativo')
    return res.status(403).json({ erro: mensagemBloqueioEstab(estado), codigo: 'ESTABELECIMENTO_INATIVO' });
  db.prepare('UPDATE usuarios SET tentativas=0, bloqueado=0, bloqueado_ate=NULL WHERE id=?').run(u.id);
  // Limpeza oportunista: sessões com mais de 12h não servem mais.
  const corteSessoes = new Date(Date.now() - SESSAO_HORAS * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('DELETE FROM sessoes WHERE criado_em < ?').run(corteSessoes);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessoes (token, usuario_id, criado_em, estabelecimento_id) VALUES (?,?,?,?)')
    .run(token, u.id, agora(), u.estabelecimento_id);
  registrar(`Login: ${u.login} (${u.perfil})`, u.estabelecimento_id);
  res.json({
    token, usuario: publico(u), trocarSenha: !!u.trocarSenha,
    estabelecimento: estabelecimentoPublico(estab),
  });
});

// Recuperação do admin pelo código anotado no setup: desbloqueia,
// redefine a senha e ROTACIONA o código (o antigo morre). O código é
// POR ESTABELECIMENTO: o login do admin identifica de qual bar é o
// código (código do bar A nunca redefine o admin do bar B). Sem login,
// só funciona se houver um único bar com admin (compatível v1.x).
// Limite rígido: 3 códigos errados bloqueiam a recuperação por 1 hora.
app.post('/api/recuperar-admin', (req, res) => {
  const ipRec = req.ip || 'desconhecido';
  if (recuperacaoThrottled(ipRec))
    return res.status(429).json({ erro: 'Muitas tentativas de recuperação a partir deste endereço. Aguarde e tente de novo.' });
  const loginAdmin = normalizarLogin(req.body?.login);
  let admin = null;
  if (loginAdmin) {
    admin = db.prepare(`SELECT u.* FROM usuarios u JOIN estabelecimentos e ON e.id=u.estabelecimento_id
      WHERE u.login=? AND u.perfil='ADMINISTRADOR' AND u.ativo=1 AND COALESCE(e.demo,0)=0`).get(loginAdmin);
    if (!admin) return res.status(400).json({ erro: 'Não foi possível recuperar: confira o login do administrador.' });
  } else {
    const admins = db.prepare(`SELECT u.* FROM usuarios u JOIN estabelecimentos e ON e.id=u.estabelecimento_id
      WHERE u.perfil='ADMINISTRADOR' AND u.ativo=1 AND COALESCE(e.demo,0)=0 ORDER BY u.id`).all();
    const estabs = new Set(admins.map(a => a.estabelecimento_id));
    if (estabs.size > 1)
      return res.status(400).json({ erro: 'Informe o login do administrador para identificar o estabelecimento.' });
    admin = admins[0] || null;
    if (!admin) return res.status(400).json({ erro: 'Nenhum administrador ativo encontrado.' });
  }
  const estabId = admin.estabelecimento_id;
  const hashSalvo = getConfig('recuperacaoHash', estabId);
  const saltSalvo = getConfig('recuperacaoSalt', estabId);
  if (!hashSalvo || !saltSalvo)
    return res.status(400).json({ erro: 'Recuperação não configurada neste sistema. Fale com o suporte.' });
  const bloqueadaAte = getConfig('recuperacaoBloqueadaAte', estabId);
  if (bloqueadaAte && new Date(bloqueadaAte).getTime() > Date.now())
    return res.status(429).json({ erro: `Recuperação bloqueada por tentativas erradas. Tente de novo em ${minutosRestantes(bloqueadaAte)} minuto(s).` });
  const novaSenha = req.body?.novaSenha;
  if (!senhaValida(novaSenha, 'ADMINISTRADOR'))
    return res.status(400).json({ erro: `A nova senha do administrador precisa de no mínimo ${SENHA_MIN_ADMIN} caracteres.` });
  const codigo = normalizarCodigo(req.body?.codigo);
  if (!codigo || !verificarSenha(codigo, saltSalvo, hashSalvo)) {
    const listaRec = falhasRecuperacaoPorIp.get(ipRec) || [];
    listaRec.push(Date.now());
    falhasRecuperacaoPorIp.set(ipRec, listaRec);
    const tent = (parseInt(getConfig('recuperacaoTentativas', estabId) || '0', 10) || 0) + 1;
    if (tent >= RECUPERACAO_MAX_ERROS) {
      setConfig('recuperacaoTentativas', '0', estabId);
      setConfig('recuperacaoBloqueadaAte', new Date(Date.now() + RECUPERACAO_BLOQUEIO_MS).toISOString(), estabId);
      registrar('Recuperação do admin bloqueada por 1h: 3 códigos errados.', estabId);
      return res.status(429).json({ erro: 'Código incorreto. Recuperação bloqueada por 1 hora após 3 tentativas erradas.' });
    }
    setConfig('recuperacaoTentativas', String(tent), estabId);
    return res.status(401).json({ erro: `Código de recuperação incorreto. Tentativa ${tent} de ${RECUPERACAO_MAX_ERROS}.` });
  }
  const { salt, hash } = criarHash(novaSenha);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, tentativas=0, bloqueado=0, bloqueado_ate=NULL, trocarSenha=0 WHERE id=?')
    .run(hash, salt, admin.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(admin.id);
  const novoCodigoRecuperacao = salvarCodigoRecuperacao(estabId); // rotaciona: o código usado morre
  registrar(`Admin recuperado pelo código de recuperação: ${admin.login} (senha redefinida, código rotacionado)`, estabId);
  res.json({ ok: true, novoCodigoRecuperacao });
});

app.post('/api/logout', auth, (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  db.prepare('DELETE FROM sessoes WHERE token=?').run(token);
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => res.json({ usuario: publico(req.usuario) }));

app.post('/api/me/senha', auth, (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  if (!senhaValida(novaSenha, req.usuario.perfil))
    return res.status(400).json({ erro: `Nova senha precisa de no mínimo ${senhaMinima(req.usuario.perfil)} caracteres.` });
  if (typeof senhaAtual !== 'string' || !verificarSenha(senhaAtual, req.usuario.salt, req.usuario.senhaHash))
    return res.status(401).json({ erro: 'Senha atual incorreta.' });
  const { salt, hash } = criarHash(novaSenha);
  db.prepare('UPDATE usuarios SET senhaHash=?, salt=?, trocarSenha=0 WHERE id=?').run(hash, salt, req.usuario.id);
  // Outras sessões do usuário morrem (a atual continua).
  const tokenAtual = (req.headers.authorization || '').replace(/^Bearer /, '');
  db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token<>?').run(req.usuario.id, tokenAtual);
  registrar(`Senha alterada: ${req.usuario.login}`);
  res.json({ ok: true });
});

// FASE 3: admin LOGADO gera um novo código de recuperação (fecha a
// lacuna da Fase 1: quem perdeu o papel, ou foi criado antes da Fase 1
// e nunca teve código, não precisava esperar travar a conta). Exige a
// senha atual, invalida o código anterior na hora (só o hash novo fica
// no banco) e devolve o código novo UMA vez. Só ADMINISTRADOR.
app.post('/api/me/codigo-recuperacao', auth, exigir('ADMINISTRADOR'), (req, res) => {
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não gera código de recuperação.' });
  if (typeof req.body?.senhaAtual !== 'string' || !verificarSenha(req.body.senhaAtual, req.usuario.salt, req.usuario.senhaHash)) {
    registrar(`Tentativa de gerar código de recuperação com senha atual errada: ${req.usuario.login}`);
    return res.status(401).json({ erro: 'Senha atual incorreta. O código de recuperação não foi alterado.' });
  }
  const codigoRecuperacao = salvarCodigoRecuperacao(); // rotaciona: o anterior morre
  registrar(`Novo código de recuperação gerado pelo admin logado: ${req.usuario.login} (anterior invalidado)`);
  res.json({ ok: true, codigoRecuperacao });
});

}
return { qtdUsuariosReais, criarDadosDemonstracao, apagarDadosDemonstracao, registrarRotasAuth };
};
