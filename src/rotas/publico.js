// src/rotas/publico.js — cardápio público (API), demonstração um-clique e ajuda (API).
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarRotasPublico(deps) {
const { AJUDA, DEMO_ENTRAR_MAX_POR_IP, DEMO_HORAS, DEMO_JANELA_IP_MS, DEMO_MAX_ATIVAS, DEMO_MAX_POR_IP, agora, apagarEstabelecimentoCompleto, auth, cardapioPublico, configCasa, criarDadosDemonstracao, criarEstabelecimento, criarHash, crypto, db, demoExpirada, estabelecimentoPorId, estabelecimentoPublico, limparDemosExpiradas, mensagemBloqueioEstab, publico, registrar, resolverCardapio, logErro } = deps;
function registrarCardapioApi(app) {
// ---------------- Cardápio público por estabelecimento (sem login) ----------------
// /cardapio/:slug (link/QR do bar) e /api/cardapio/:slug. A rota antiga
// /cardapio aponta para o estabelecimento 1 (ou o primeiro que existir).
// Bar vencido/desativado: cardápio sai do ar (404). Só produtos ativos,
// nome/categoria/preço — SEM estoque, SEM custo, sem dado interno.
app.get('/api/cardapio/:slug', (req, res) => {
  const estab = resolverCardapio(req.params.slug);
  if (!estab) return res.status(404).json({ erro: 'Cardápio indisponível.' });
  res.json(cardapioPublico(estab));
});
app.get('/api/cardapio', (req, res) => {
  const estab = resolverCardapio(req.query.e);
  if (!estab) return res.status(404).json({ erro: 'Cardápio indisponível.' });
  res.json(cardapioPublico(estab));
});
}
function registrarDemoAjuda(app) {
// ---------------- v3: demonstração um-clique (tenant isolado, 2h) ----------------
// POST /api/demo cria um estabelecimento demo COMPLETO e isolado
// (catálogo padrão de 52, usuários dos 4 perfis com logins únicos e
// senhas aleatórias nunca expostas, dados de exemplo marcados) e já
// devolve sessão de GARCOM. Expira em 2h: depois disso o tenant é
// apagado (limpeza preguiçosa no criar/entrar/login/auth). Demo não
// é caminho p/ super-admin (token continua exigido) nem p/ recuperação
// de admin (rotas de recuperação ignoram tenant demo). Anti-abuso:
// limite por IP em memória + teto de demos ativas, 429 claro.
const demoTentativasPorIp = new Map(); // "criar|ip"/"entrar|ip" -> [instantes]
function demoRateLimit(chave, maximo) {
  const corte = Date.now() - DEMO_JANELA_IP_MS;
  const lista = (demoTentativasPorIp.get(chave) || []).filter(t => t > corte);
  if (lista.length >= maximo) { demoTentativasPorIp.set(chave, lista); return false; }
  lista.push(Date.now());
  demoTentativasPorIp.set(chave, lista);
  return true;
}
const PERFIS_DEMO = [
  ['GARCOM', 'Garçom (demonstração)'],
  ['CAIXA', 'Caixa (demonstração)'],
  ['PORTARIA', 'Portaria (demonstração)'],
  ['ADMINISTRADOR', 'Administrador (demonstração)'],
];
function sessaoDemo(usuario, estab) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessoes (token, usuario_id, criado_em, estabelecimento_id) VALUES (?,?,?,?)')
    .run(token, usuario.id, agora(), estab.id);
  return {
    ok: true, token, usuario: publico(usuario),
    demo: { slug: estab.slug, expiraEm: estab.demo_expira_em },
    estabelecimento: estabelecimentoPublico(estab),
  };
}
app.post('/api/demo', (req, res) => {
  limparDemosExpiradas();
  if (!demoRateLimit('criar|' + (req.ip || 'desconhecido'), DEMO_MAX_POR_IP))
    return res.status(429).json({ erro: 'Muitas demonstrações criadas a partir deste endereço. Aguarde um pouco e tente de novo.' });
  const ativas = db.prepare('SELECT count(*) c FROM estabelecimentos WHERE demo=1').get().c;
  if (ativas >= DEMO_MAX_ATIVAS)
    return res.status(429).json({ erro: 'Muitas demonstrações ativas no momento. Tente de novo em alguns minutos.' });
  try {
    const resultado = db.transaction(() => {
      let sufixo = crypto.randomBytes(4).toString('hex');
      while (db.prepare('SELECT id FROM estabelecimentos WHERE slug=?').get('demo-' + sufixo))
        sufixo = crypto.randomBytes(4).toString('hex');
      const expiraEm = new Date(Date.now() + DEMO_HORAS * 60 * 60 * 1000).toISOString();
      const estab = criarEstabelecimento({
        nome: 'Bar Demonstração NOX AUREA', plano: 'demo',
        slug: 'demo-' + sufixo, demo: true, demoExpiraEm: expiraEm,
      });
      const taxa = configCasa(estab.id).comissaoPadraoPercentual;
      const usuarios = {};
      for (const [perfil, nome] of PERFIS_DEMO) {
        const login = `demo.${perfil.toLowerCase()}.${sufixo}`;
        const { salt, hash } = criarHash(crypto.randomBytes(24).toString('hex'));
        const r = db.prepare(`INSERT INTO usuarios
          (nome, login, senhaHash, salt, perfil, ativo, taxaComissao, estabelecimento_id)
          VALUES (?,?,?,?,?,1,?,?)`).run(nome, login, hash, salt, perfil, taxa, estab.id);
        usuarios[perfil] = db.prepare('SELECT * FROM usuarios WHERE id=?').get(Number(r.lastInsertRowid));
      }
      criarDadosDemonstracao(estab.id, usuarios.GARCOM.login);
      registrar(`Demonstração criada (expira em ${expiraEm}).`, estab.id);
      return { estab: estabelecimentoPorId(estab.id), garcom: usuarios.GARCOM };
    })();
    res.status(201).json(sessaoDemo(resultado.garcom, resultado.estab));
  } catch (e) {
    logErro('Falha ao criar demonstração (transação revertida)', e, req);
    res.status(500).json({ erro: 'Falha ao criar a demonstração. Tente de novo.' });
  }
});
app.post('/api/demo/entrar', (req, res) => {
  if (!demoRateLimit('entrar|' + (req.ip || 'desconhecido'), DEMO_ENTRAR_MAX_POR_IP))
    return res.status(429).json({ erro: 'Muitas tentativas de entrar na demonstração. Aguarde um pouco e tente de novo.' });
  const slug = String(req.body?.slug || '').trim().toLowerCase();
  const perfil = String(req.body?.perfil || '').toUpperCase();
  if (!PERFIS_DEMO.some(([p]) => p === perfil))
    return res.status(400).json({ erro: 'Perfil inválido: use GARCOM, CAIXA, PORTARIA ou ADMINISTRADOR.' });
  const estab = db.prepare('SELECT * FROM estabelecimentos WHERE slug=? AND demo=1').get(slug);
  if (!estab) {
    limparDemosExpiradas();
    return res.status(404).json({ erro: 'Demonstração não encontrada. Crie uma nova demonstração.' });
  }
  if (demoExpirada(estab)) {
    apagarEstabelecimentoCompleto(estab.id);
    limparDemosExpiradas();
    return res.status(410).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
  }
  limparDemosExpiradas(slug);
  const usuario = db.prepare(
    'SELECT * FROM usuarios WHERE estabelecimento_id=? AND perfil=? AND ativo=1 ORDER BY id LIMIT 1')
    .get(estab.id, perfil);
  if (!usuario) return res.status(404).json({ erro: 'Usuário de demonstração não encontrado.' });
  res.json(sessaoDemo(usuario, estab));
});

app.get('/api/ajuda', auth, (req, res) => {
  const ajuda = AJUDA[req.usuario.perfil] || AJUDA.GARCOM;
  res.json({ perfil: req.usuario.perfil, passos: ajuda.passos, atalhos: ajuda.atalhos });
});
}
return { registrarCardapioApi, registrarDemoAjuda };
};
