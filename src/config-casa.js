// src/config-casa.js — config por estabelecimento, defaults, histórico, config vigente.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarConfigCasa(deps) {
const { TAXA_SERVICO_PADRAO_PERCENTUAL, agora, db, estabAtual, taxaComissaoValida } = deps;
// Config POR ESTABELECIMENTO. Sem estabelecimento no contexto (ex.:
// boot, super-admin), getConfig devolve null e setConfig não grava —
// quem precisa passa o id explicitamente.
const getConfig = (chave, estabelecimentoId = estabAtual()) => {
  if (!estabelecimentoId) return null;
  const r = db.prepare('SELECT valor FROM config WHERE estabelecimento_id=? AND chave=?')
    .get(estabelecimentoId, chave);
  return r ? r.valor : null;
};
const setConfig = (chave, valor, estabelecimentoId = estabAtual()) => {
  if (!estabelecimentoId) throw new Error('setConfig sem estabelecimento no contexto: ' + chave);
  db.prepare(`INSERT INTO config (estabelecimento_id, chave, valor) VALUES (?, ?, ?)
    ON CONFLICT(estabelecimento_id, chave) DO UPDATE SET valor=excluded.valor`)
    .run(estabelecimentoId, chave, valor);
};
// Defaults da casa de UM estabelecimento (só preenche o que falta).
// Inclui a conversão antiga totalCaixa (reais) -> totalCaixaCentavos.
function garantirConfigPadrao(estabelecimentoId, nomeBar) {
  const get = (chave) => getConfig(chave, estabelecimentoId);
  const set = (chave, valor) => setConfig(chave, valor, estabelecimentoId);
  if (get('taxaComissao') === null) set('taxaComissao', '6.0');
  if (get('totalCaixaCentavos') === null) {
    const antigo = get('totalCaixa');
    set('totalCaixaCentavos', String(antigo === null ? 0 : Math.round((parseFloat(antigo) || 0) * 100)));
  }
  if (get('totalCaixa') !== null)
    db.prepare("DELETE FROM config WHERE estabelecimento_id=? AND chave='totalCaixa'").run(estabelecimentoId);
  if (get('nomeBar') === null) set('nomeBar', nomeBar || 'NOX AUREA');
  if (get('taxaServicoPadraoPercentual') === null) set('taxaServicoPadraoPercentual', String(TAXA_SERVICO_PADRAO_PERCENTUAL));
  if (get('comissaoPadraoPercentual') === null) set('comissaoPadraoPercentual', get('taxaComissao') || '6.0');
  if (get('textoRecibo') === null) set('textoRecibo', 'Obrigado pela preferência!');
  if (get('imprimirAutomaticoAoFechar') === null) set('imprimirAutomaticoAoFechar', '0');
}
// Histórico/auditoria POR ESTABELECIMENTO.
const registrar = (texto, estabelecimentoId = estabAtual()) =>
  db.prepare('INSERT INTO historico (data, texto, estabelecimento_id) VALUES (?,?,?)')
    .run(agora(), texto, estabelecimentoId);
const taxaDoUsuario = (u) => taxaComissaoValida(u?.taxaComissao)
  ? u.taxaComissao : configCasa().comissaoPadraoPercentual;
// Configurações vigentes da casa (defaults seguros se algo faltar).
function configCasa(estabelecimentoId = estabAtual()) {
  const taxa = parseFloat(getConfig('taxaServicoPadraoPercentual', estabelecimentoId));
  const comissao = parseFloat(getConfig('comissaoPadraoPercentual', estabelecimentoId));
  return {
    nomeBar: getConfig('nomeBar', estabelecimentoId) || 'NOX AUREA',
    taxaServicoPadraoPercentual: Number.isFinite(taxa) ? taxa : TAXA_SERVICO_PADRAO_PERCENTUAL,
    comissaoPadraoPercentual: Number.isFinite(comissao) ? comissao : 6,
    textoRecibo: getConfig('textoRecibo', estabelecimentoId) || '',
    imprimirAutomaticoAoFechar: getConfig('imprimirAutomaticoAoFechar', estabelecimentoId) === '1',
  };
}
return { getConfig, setConfig, garantirConfigPadrao, registrar, taxaDoUsuario, configCasa };
};
