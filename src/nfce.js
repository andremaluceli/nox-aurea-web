// src/nfce.js — config e emissão NFC-e via provedor (desativada sem credenciais).
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarNfce(deps) {
const { agora, auth, comandaComItens, configCasa, db, estabAtual, estabelecimentoPorId, exigir, getConfig, registrar, setConfig } = deps;
// ---------------- NFC-e (estrutura pronta, desativada sem credenciais) ----------------
// Configuração POR ESTABELECIMENTO (só ADMIN), guardada na config da
// casa. Token e CSC nunca voltam inteiros na leitura (mascarados).
// Sem configuração ativa, o fechamento é normal, sem nota. Com
// configuração, a emissão é tentada DEPOIS do fechamento gravado:
// sucesso grava chave/protocolo/URL na comanda; falha/timeout marca
// nfce_status='erro' com o motivo e NUNCA impede o fechamento —
// caixa/admin pode tentar de novo pelo botão/endpoint de retry.
// O emissor fala JSON com o provedor (POST {urlBase}/nfce, Bearer
// token) — adaptador genérico p/ Focus NFe/PlugNotas/outro; o payload
// e o que o dono precisa contratar estão no VENDA.md.
function configNfce(estabelecimentoId = estabAtual()) {
  const get = (chave) => getConfig(chave, estabelecimentoId);
  return {
    ativo: get('nfceAtivo') === '1',
    provedor: get('nfceProvedor') || '',
    urlBase: get('nfceUrlBase') || '',
    token: get('nfceToken') || '',
    csc: get('nfceCsc') || '',
    idCsc: get('nfceIdCsc') || '',
    serie: parseInt(get('nfceSerie') || '1', 10) || 1,
    ambiente: get('nfceAmbiente') === 'producao' ? 'producao' : 'homologacao',
    emitirAutomaticoAoFechar: get('nfceEmitirAutomatico') === '1',
  };
}
const mascararSegredo = (v) => v ? '••••' + String(v).slice(-4) : '';
function configNfcePublica(estabelecimentoId = estabAtual()) {
  const c = configNfce(estabelecimentoId);
  return {
    ativo: c.ativo, provedor: c.provedor, urlBase: c.urlBase,
    tokenConfigurado: !!c.token, tokenMascarado: mascararSegredo(c.token),
    cscConfigurado: !!c.csc, cscMascarado: mascararSegredo(c.csc),
    idCsc: c.idCsc, serie: c.serie, ambiente: c.ambiente,
    emitirAutomaticoAoFechar: c.emitirAutomaticoAoFechar,
    configurada: !!(c.ativo && c.urlBase && c.token),
  };
}
function urlNfceSegura(u) {
  // Sem SSRF: só https e host público. http/endereço interno só com
  // NOX_NFCE_URL_LOCAL=1 (testes com provedor fake local).
  if (process.env.NOX_NFCE_URL_LOCAL === '1') return ['http:', 'https:'].includes(u.protocol);
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127))
      return false;
  }
  return true;
}
async function tentarEmitirNfce(numero, estabelecimentoId, login) {
  const cfg = configNfce(estabelecimentoId);
  if (!cfg.ativo || !cfg.urlBase || !cfg.token)
    return { tentou: false, status: null, erro: 'NFC-e não configurada.' };
  const c = comandaComItens(numero, estabelecimentoId);
  if (!c || c.status !== 'FECHADA' || String(c.formaPagamento || '').startsWith('JUNTADA'))
    return { tentou: false, status: c ? c.nfce_status : null, erro: 'Comanda não fechada.' };
  if (c.nfce_status === 'emitida')
    return { tentou: false, status: 'emitida', chave: c.nfce_chave, protocolo: c.nfce_protocolo, url: c.nfce_url };
  const estab = estabelecimentoPorId(estabelecimentoId);
  const cliente = c.clienteId
    ? db.prepare('SELECT nome, telefone, cpf FROM clientes WHERE id=? AND estabelecimento_id=?')
        .get(c.clienteId, estabelecimentoId) : null;
  const reais = (centavos) => Math.round(Number(centavos || 0)) / 100;
  const payload = {
    referencia: `nox-aurea-${estabelecimentoId}-${c.numero}`,
    ambiente: cfg.ambiente, serie: cfg.serie,
    id_csc: cfg.idCsc || null, csc: cfg.csc || null,
    estabelecimento: { nome: estab ? estab.nome : configCasa(estabelecimentoId).nomeBar, slug: estab ? estab.slug : null },
    comanda: {
      numero: c.numero, abertura: c.abertura, fechamento: c.fechamento,
      subtotal: reais(c.subtotalCentavos), subtotalCentavos: c.subtotalCentavos,
      taxaServico: reais(c.taxaServicoCentavos), taxaServicoCentavos: c.taxaServicoCentavos,
      desconto: reais(c.descontoCentavos), descontoCentavos: c.descontoCentavos,
      total: reais(c.totalFinalCentavos), totalCentavos: c.totalFinalCentavos,
    },
    itens: c.itens.filter(i => i.status === 'ATIVO').map(i => ({
      nome: i.produtoNome, categoria: i.categoria, quantidade: i.qtd,
      valorUnitario: reais(i.precoUnitCentavos), valorUnitarioCentavos: i.precoUnitCentavos,
      subtotal: reais(i.subtotalCentavos), subtotalCentavos: i.subtotalCentavos, obs: i.obs,
    })),
    pagamentos: c.pagamentos.map(pg => ({
      forma: pg.forma, valor: reais(pg.valorCentavos), valorCentavos: pg.valorCentavos,
    })),
    cliente: cliente ? { nome: cliente.nome, telefone: cliente.telefone, cpf: cliente.cpf || null } : null,
  };
  // Trava atômica anti dupla emissão: só quem muda o status para
  // 'pendente' chama o provedor. 'pendente' velho (>60s, processo
  // morreu no meio) pode ser retomado.
  const limitePendente = new Date(Date.now() - 60000).toISOString().slice(0, 19).replace('T', ' ');
  const trava = db.prepare(`UPDATE comandas SET nfce_status='pendente', nfce_erro=NULL, nfce_tentativa_em=?
    WHERE numero=? AND estabelecimento_id=?
      AND (nfce_status IS NULL OR nfce_status='erro'
        OR (nfce_status='pendente' AND (nfce_tentativa_em IS NULL OR nfce_tentativa_em<?)))`)
    .run(agora(), numero, estabelecimentoId, limitePendente);
  if (trava.changes === 0) {
    const atual = db.prepare('SELECT nfce_status, nfce_chave, nfce_protocolo, nfce_url FROM comandas WHERE numero=? AND estabelecimento_id=?')
      .get(numero, estabelecimentoId);
    return { tentou: false, status: atual ? atual.nfce_status : null,
      chave: atual?.nfce_chave || null, protocolo: atual?.nfce_protocolo || null, url: atual?.nfce_url || null,
      erro: 'Emissão de NFC-e já em andamento ou concluída.' };
  }
  try {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), 8000);
    let resposta;
    try {
      resposta = await fetch(cfg.urlBase.replace(/\/+$/, '') + '/nfce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.token },
        body: JSON.stringify(payload), signal: controle.signal,
      });
    } finally { clearTimeout(timer); }
    const corpo = await resposta.json().catch(() => ({}));
    if (resposta.ok && (corpo.chave || corpo.protocolo || corpo.url)) {
      db.prepare(`UPDATE comandas SET nfce_status='emitida', nfce_chave=?, nfce_protocolo=?,
        nfce_url=?, nfce_erro=NULL, nfce_emitida_em=? WHERE numero=? AND estabelecimento_id=?`)
        .run(corpo.chave || null, corpo.protocolo || null, corpo.url || null, agora(), numero, estabelecimentoId);
      registrar(`NFC-e emitida da comanda #${numero} (chave ${corpo.chave || '-'}) por ${login}`, estabelecimentoId);
      return { tentou: true, status: 'emitida', chave: corpo.chave || null, protocolo: corpo.protocolo || null, url: corpo.url || null };
    }
    const motivo = String(corpo.erro || corpo.mensagem || `Provedor de NFC-e respondeu HTTP ${resposta.status}.`).slice(0, 300);
    throw new Error(motivo);
  } catch (e) {
    const motivo = (e.name === 'AbortError' ? 'Tempo esgotado falando com o provedor de NFC-e.' : e.message || 'Falha ao emitir NFC-e.').slice(0, 300);
    db.prepare("UPDATE comandas SET nfce_status='erro', nfce_erro=? WHERE numero=? AND estabelecimento_id=?")
      .run(motivo, numero, estabelecimentoId);
    registrar(`NFC-e da comanda #${numero} NÃO emitida: ${motivo} (fechamento mantido; tentar de novo depois)`, estabelecimentoId);
    return { tentou: true, status: 'erro', erro: motivo };
  }
}
// Botão "tentar emitir de novo" (CAIXA/ADMIN). Erro do provedor volta
// 200 com status 'erro' e o motivo — a comanda continua fechada.
function registrarRotasNfce(app) {
app.get('/api/configuracoes/nfce', auth, exigir('ADMINISTRADOR'), (req, res) => {
  res.json(configNfcePublica());
});
app.put('/api/configuracoes/nfce', auth, exigir('ADMINISTRADOR'), (req, res) => {
  if (req.estabelecimento.demo)
    return res.status(403).json({ erro: 'Demonstração não configura NFC-e.' });
  const b = req.body || {};
  if (b.provedor !== undefined && !['', 'focusnfe', 'plugnotas', 'outro'].includes(String(b.provedor).toLowerCase()))
    return res.status(400).json({ erro: 'Provedor de NFC-e inválido: use focusnfe, plugnotas ou outro.' });
  if (b.urlBase !== undefined && b.urlBase !== '') {
    let u; try { u = new URL(String(b.urlBase)); } catch { u = null; }
    if (!u || !urlNfceSegura(u))
      return res.status(400).json({ erro: 'URL base do provedor de NFC-e inválida: use https:// público do provedor.' });
  }
  if (b.ambiente !== undefined && !['homologacao', 'producao'].includes(b.ambiente))
    return res.status(400).json({ erro: 'Ambiente de NFC-e inválido: homologacao ou producao.' });
  if (b.serie !== undefined && (!Number.isInteger(b.serie) || b.serie < 1 || b.serie > 999))
    return res.status(400).json({ erro: 'Série da NFC-e inválida: inteiro de 1 a 999.' });
  for (const campo of ['ativo', 'emitirAutomaticoAoFechar'])
    if (b[campo] !== undefined && typeof b[campo] !== 'boolean')
      return res.status(400).json({ erro: `${campo} deve ser true ou false.` });
  db.transaction(() => {
    if (b.ativo !== undefined) setConfig('nfceAtivo', b.ativo ? '1' : '0');
    if (b.provedor !== undefined) setConfig('nfceProvedor', String(b.provedor).toLowerCase());
    if (b.urlBase !== undefined) setConfig('nfceUrlBase', String(b.urlBase).replace(/\/+$/, ''));
    // Token/CSC: texto novo substitui; null limpa; vazio/ausente mantém
    // (a tela só mostra o mascarado, não pode apagar sem querer).
    if (b.token === null) setConfig('nfceToken', '');
    else if (typeof b.token === 'string' && b.token.trim()) setConfig('nfceToken', b.token.trim());
    if (b.csc === null) setConfig('nfceCsc', '');
    else if (typeof b.csc === 'string' && b.csc.trim()) setConfig('nfceCsc', b.csc.trim());
    if (b.idCsc !== undefined) setConfig('nfceIdCsc', String(b.idCsc || ''));
    if (b.serie !== undefined) setConfig('nfceSerie', String(b.serie));
    if (b.ambiente !== undefined) setConfig('nfceAmbiente', b.ambiente);
    if (b.emitirAutomaticoAoFechar !== undefined)
      setConfig('nfceEmitirAutomatico', b.emitirAutomaticoAoFechar ? '1' : '0');
    registrar(`Configuração de NFC-e atualizada por ${req.usuario.login} (token/CSC não registrados)`);
  })();
  res.json(configNfcePublica());
});
// Tenta emitir a NFC-e de uma comanda fechada. Nunca lança exceção:
// devolve {tentou, status, chave, protocolo, url, erro}.
app.post('/api/comandas/:numero/nfce/emitir', auth, exigir('CAIXA', 'ADMINISTRADOR'), async (req, res) => {
  const c = comandaComItens(Number(req.params.numero));
  if (!c) return res.status(404).json({ erro: 'Comanda não encontrada.' });
  if (c.status !== 'FECHADA' || String(c.formaPagamento || '').startsWith('JUNTADA'))
    return res.status(400).json({ erro: 'NFC-e só pode ser emitida de comanda fechada.' });
  const cfg = configNfcePublica();
  if (!cfg.configurada)
    return res.status(400).json({ erro: 'NFC-e não configurada ou desativada neste estabelecimento.' });
  const nfce = await tentarEmitirNfce(c.numero, estabAtual(), req.usuario.login);
  res.json({ ok: nfce.status === 'emitida', nfce, comanda: comandaComItens(c.numero) });
});

}
return { configNfce, mascararSegredo, configNfcePublica, urlNfceSegura, tentarEmitirNfce, registrarRotasNfce };
};
