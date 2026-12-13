// src/auth.js — middlewares auth, exigir(perfil) e superAuth.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarAuth(deps) {
const { SESSAO_HORAS, SUPER_ADMIN_ATIVO, SUPER_ADMIN_TOKEN, apagarEstabelecimentoCompleto, comEstabelecimento, crypto, db, demoExpirada, desbloquearSeExpirou, estaBloqueado, estabelecimentoPorId, estadoEstabelecimento, limparDemosExpiradas, mensagemBloqueioEstab } = deps;
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ erro: 'Não autenticado. Faça login.' });
  const s = db.prepare('SELECT * FROM sessoes WHERE token=?').get(token);
  if (!s) return res.status(401).json({ erro: 'Sessão inválida. Faça login novamente.' });
  // Sessão expira em 12h: token velho é rejeitado e apagado.
  const criadaEm = new Date(String(s.criado_em).replace(' ', 'T') + 'Z').getTime();
  if (!criadaEm || Date.now() - criadaEm > SESSAO_HORAS * 60 * 60 * 1000) {
    db.prepare('DELETE FROM sessoes WHERE token=?').run(token);
    return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
  }
  const u = db.prepare('SELECT * FROM usuarios WHERE id=?').get(s.usuario_id);
  if (u) desbloquearSeExpirou(u);
  if (!u || !u.ativo || estaBloqueado(u)) return res.status(401).json({ erro: 'Usuário inativo ou bloqueado.' });
  // FASE 4: a sessão vale só para o estabelecimento do usuário; bar
  // vencido/desativado bloqueia também quem já estava logado.
  if (s.estabelecimento_id && s.estabelecimento_id !== u.estabelecimento_id)
    return res.status(401).json({ erro: 'Sessão inválida. Faça login novamente.' });
  const estab = estabelecimentoPorId(u.estabelecimento_id);
  // v3: sessão de demonstração vencida não autentica e o tenant demo
  // é apagado na hora (limpeza preguiçosa também das outras demos).
  if (demoExpirada(estab)) {
    apagarEstabelecimentoCompleto(estab.id);
    limparDemosExpiradas();
    return res.status(401).json({ erro: mensagemBloqueioEstab('demo_expirada'), codigo: 'DEMO_EXPIRADA' });
  }
  limparDemosExpiradas();
  const estado = estadoEstabelecimento(estab);
  if (estado !== 'ativo')
    return res.status(403).json({ erro: mensagemBloqueioEstab(estado), codigo: 'ESTABELECIMENTO_INATIVO' });
  req.usuario = u;
  req.estabelecimento = estab;
  // Todo o restante da requisição roda com o estabelecimento no
  // contexto (config/histórico/caixa) — as consultas SQL também
  // filtram estabelecimento_id explicitamente em cada endpoint.
  return comEstabelecimento(u.estabelecimento_id, () => next());
}
// Guarda no servidor: cada endpoint exige o perfil aqui, não só no botão.
function exigir(...perfis) {
  return (req, res, next) => {
    if (!perfis.includes(req.usuario.perfil)) {
      return res.status(403).json({ erro: `Acesso negado: seu perfil ${req.usuario.perfil} não tem permissão para esta ação.` });
    }
    next();
  };
}
const ehGarcom = (u) => u.perfil === 'GARCOM';

const falhasSuperPorIp = new Map(); // ip -> [instantes]
function superAuth(req, res, next) {
  if (!SUPER_ADMIN_ATIVO) return res.status(404).json({ erro: 'Rota não encontrada.' });
  const ip = req.ip || 'desconhecido';
  const corte = Date.now() - 10 * 60 * 1000;
  const falhas = (falhasSuperPorIp.get(ip) || []).filter(t => t > corte);
  if (falhas.length >= 20)
    return res.status(429).json({ erro: 'Muitas tentativas de super-admin. Aguarde alguns minutos.' });
  const enviado = String(req.headers['x-super-admin-token'] || '');
  const a = crypto.createHash('sha256').update(enviado).digest();
  const b = crypto.createHash('sha256').update(SUPER_ADMIN_TOKEN).digest();
  if (!enviado || !crypto.timingSafeEqual(a, b)) {
    falhas.push(Date.now());
    falhasSuperPorIp.set(ip, falhas);
    return res.status(401).json({ erro: 'Token de super-admin inválido.' });
  }
  next();
}
return { auth, exigir, ehGarcom, falhasSuperPorIp, superAuth };
};
