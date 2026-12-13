// src/estabelecimentos.js — slug, estado/trial/demo, apagar e limpar demonstrações.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarEstabelecimentos(deps) {
const { db } = deps;
// Slug do cardápio público: nome sem acento/espaço, único (sufixo -2, -3...).
function slugDe(nome, ignorarId = null) {
  const base = String(nome || 'bar').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'bar';
  let slug = base, n = 2;
  while (db.prepare('SELECT id FROM estabelecimentos WHERE slug=? AND id IS NOT ?').get(slug, ignorarId))
    slug = `${base}-${n++}`;
  return slug;
}
// Estabelecimento utilizável? Desativado ou trial vencido bloqueia o
// login (sem apagar dado nenhum); trial_ate NULL = sem vencimento.
function demoExpirada(e) {
  return !!(e && e.demo && e.demo_expira_em
    && new Date(e.demo_expira_em).getTime() <= Date.now());
}
function estadoEstabelecimento(e) {
  if (!e) return 'inexistente';
  if (demoExpirada(e)) return 'demo_expirada';
  if (!e.ativo) return 'desativado';
  if (e.trial_ate && new Date(e.trial_ate).getTime() < Date.now()) return 'trial_vencido';
  return 'ativo';
}
const mensagemBloqueioEstab = (estado) => estado === 'trial_vencido'
  ? 'Período de teste encerrado — fale com o suporte.'
  : estado === 'demo_expirada'
    ? 'Demonstração expirada. Crie uma nova demonstração para continuar testando.'
    : 'Estabelecimento desativado — fale com o suporte.';
const estabelecimentoPorId = (id) => db.prepare('SELECT * FROM estabelecimentos WHERE id=?').get(id);
function estabelecimentoPublico(e) {
  if (!e) return null;
  return {
    id: e.id, nome: e.nome, slug: e.slug, criadoEm: e.criado_em,
    trialAte: e.trial_ate, ativo: !!e.ativo, plano: e.plano,
    estado: estadoEstabelecimento(e),
    termosAceitoEm: e.termos_aceito_em, termosVersao: e.termos_versao,
    cardapioPath: '/cardapio/' + e.slug,
    demo: !!e.demo, demoExpiraEm: e.demo_expira_em || null,
  };
}
// Apaga um estabelecimento INTEIRO e só ele (super-admin LGPD e
// limpeza de demonstração expirada compartilham este caminho).
function apagarEstabelecimentoCompleto(id) {
  db.transaction(() => {
    db.prepare('DELETE FROM sessoes WHERE estabelecimento_id=? OR usuario_id IN (SELECT id FROM usuarios WHERE estabelecimento_id=?)').run(id, id);
    for (const tabela of ['preferencias_produto', 'lancamentos_idempotentes', 'fiado_baixas',
      'pagamentos', 'itens', 'comandas', 'clientes', 'produtos', 'historico', 'backups', 'usuarios'])
      db.prepare(`DELETE FROM ${tabela} WHERE estabelecimento_id=?`).run(id);
    db.prepare('DELETE FROM config WHERE estabelecimento_id=?').run(id);
    db.prepare('DELETE FROM estabelecimentos WHERE id=?').run(id);
  })();
}
// Limpeza preguiçosa: demonstrações vencidas são apagadas ao criar/
// entrar numa demo, no login e no auth. excetoSlug preserva a demo
// alvo do /api/demo/entrar para ela responder 410 (e não 404).
function limparDemosExpiradas(excetoSlug = null) {
  const vencidas = db.prepare(
    "SELECT id, slug FROM estabelecimentos WHERE demo=1 AND demo_expira_em IS NOT NULL AND demo_expira_em<=?")
    .all(new Date().toISOString());
  let apagadas = 0;
  for (const d of vencidas) {
    if (excetoSlug && d.slug === excetoSlug) continue;
    apagarEstabelecimentoCompleto(d.id);
    apagadas++;
  }
  return apagadas;
}

return { slugDe, demoExpirada, estadoEstabelecimento, mensagemBloqueioEstab, estabelecimentoPorId, estabelecimentoPublico, apagarEstabelecimentoCompleto, limparDemosExpiradas };
};
