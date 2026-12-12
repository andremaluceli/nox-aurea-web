// ============================================================================
// NOX AUREA — FASE 3 (v1.3.0): lógica pura da fila offline de lançamentos.
//
// Este arquivo NÃO fala com rede nem com o DOM: só decide o que entra
// na fila, em que ordem sai, o que é falha de negócio e o que é só
// falta de rede. Assim a mesma lógica roda no navegador (index.html,
// via window.FilaOffline) e nos testes em Node (require) — ver
// test-fase3.js. Quem persiste (IndexedDB/localStorage) e quem envia
// (fetch) é o index.html; quem deduplica de verdade é o servidor,
// pela chaveIdempotencia (tabela lancamentos_idempotentes).
//
// Um lançamento pendente guarda: chave (UUID gerado no aparelho),
// comanda, produto (id + nome p/ exibição), qtd, mistura/opção,
// observação, login de quem lançou, instante e status:
//   AGUARDANDO — ainda não confirmado pelo servidor (sem rede ou
//                ainda não tentou); sai na ordem em que entrou.
//   FALHA      — o servidor recusou por regra de negócio (comanda
//                fechada/juntada/cancelada, produto inativo, sem
//                estoque, permissão). Fica VISÍVEL com o motivo até
//                o usuário tentar de novo ou descartar na mão.
//                Nunca some sozinho.
// Segurança: a fila é do aparelho, mas cada lançamento é do login que
// o criou. Só sincroniza com o MESMO login logado — outro usuário no
// mesmo celular nunca envia lançamento alheio como se fosse dele
// (a comissão e o lancadoPor seriam do outro, e isso seria errado).
// ============================================================================
(function (global) {
  'use strict';

  // UUID v4. Usa crypto.randomUUID quando existe (navegador moderno e
  // Node 24); senão monta um a partir de bytes aleatórios.
  function gerarChaveIdempotencia() {
    const c = global.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    const bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // versão 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
    const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Monta o lançamento pendente. `agoraIso` é injetável p/ teste.
  function criarLancamentoPendente(dados) {
    return {
      chave: dados.chave || gerarChaveIdempotencia(),
      comandaNumero: Number(dados.comandaNumero),
      produtoId: Number(dados.produtoId),
      produtoNome: String(dados.produtoNome || ''),
      qtd: Number(dados.qtd) || 1,
      opcao: dados.opcao || '',
      obs: dados.obs || '',
      // v3: rodada da visita à comanda (repetir rodada agrupa por ela)
      // e preço unitário p/ o total otimista offline. Filas antigas
      // sem esses campos continuam válidas (undefined/null).
      rodadaId: dados.rodadaId || null,
      precoUnitCentavos: Number.isFinite(dados.precoUnitCentavos) ? dados.precoUnitCentavos : null,
      login: String(dados.login || ''),
      criadoEm: dados.agoraIso || new Date().toISOString(),
      ordem: 0, // preenchido pelo enfileirar (posição na fila do aparelho)
      status: 'AGUARDANDO',
      erro: null,
      tentativas: 0,
    };
  }

  const ordenar = (fila) => [...fila].sort((a, b) => (a.ordem - b.ordem) || String(a.criadoEm).localeCompare(String(b.criadoEm)));

  // Entra no fim da fila. Dedupe local: a mesma chave nunca entra duas
  // vezes (ex.: tocar duas vezes em confirmar sem rede). Devolve
  // { fila, adicionado } sem mutar a fila original.
  function enfileirar(fila, lancamento) {
    if (fila.some(l => l.chave === lancamento.chave))
      return { fila: ordenar(fila), adicionado: false };
    const maiorOrdem = fila.reduce((m, l) => Math.max(m, l.ordem || 0), 0);
    const novo = { ...lancamento, ordem: maiorOrdem + 1 };
    return { fila: ordenar([...fila, novo]), adicionado: true, lancamento: novo };
  }

  const doUsuario = (fila, login) => ordenar(fila).filter(l => l.login === login);
  const deOutros = (fila, login) => ordenar(fila).filter(l => l.login !== login);

  // Próximo a enviar: o AGUARDANDO mais antigo DO USUÁRIO LOGADO.
  // FALHA não bloqueia a fila (espera decisão manual) e lançamento de
  // outro login nunca é enviado por quem está logado agora.
  function proximoParaEnviar(fila, login) {
    return doUsuario(fila, login).find(l => l.status === 'AGUARDANDO') || null;
  }

  function substituir(fila, chave, mudancas) {
    return ordenar(fila.map(l => (l.chave === chave ? { ...l, ...mudancas } : l)));
  }
  // Servidor recusou por negócio: marca FALHA visível com o motivo.
  const marcarFalha = (fila, chave, erro) =>
    substituir(fila, chave, { status: 'FALHA', erro: String(erro || 'Recusado pelo servidor.') });
  // Usuário pediu "tentar de novo" numa falha: volta a AGUARDANDO.
  const marcarAguardando = (fila, chave) =>
    substituir(fila, chave, { status: 'AGUARDANDO', erro: null });
  // Rede caiu no meio do envio: continua AGUARDANDO, só conta a tentativa.
  const registrarTentativaSemRede = (fila, chave) => {
    const atual = fila.find(l => l.chave === chave);
    return substituir(fila, chave, { tentativas: (atual ? atual.tentativas || 0 : 0) + 1 });
  };
  // Confirmado pelo servidor (ou descartado na mão pelo usuário).
  const removerDaFila = (fila, chave) => ordenar(fila.filter(l => l.chave !== chave));

  // Classifica o erro de um envio para decidir o destino do item:
  //   REDE    — fetch falhou/timeout/sem resposta: mantém AGUARDANDO
  //             e para a sincronização (os próximos também falhariam).
  //   SESSAO  — 401: sessão expirou; mantém AGUARDANDO e para. Depois
  //             de logar de novo (mesmo login) a fila anda.
  //   SERVIDOR— 5xx: erro interno transitório; mantém AGUARDANDO e para.
  //   NEGOCIO — 400/403/404/409: o servidor entendeu e recusou pela
  //             regra (comanda fechada, sem estoque, permissão...).
  //             Marca FALHA visível e segue para o próximo da fila.
  function classificarErroEnvio(erro) {
    if (!erro || erro.rede) return 'REDE';
    const status = Number(erro.status) || 0;
    if (!status) return 'REDE';
    if (status === 401) return 'SESSAO';
    // 408/425/429 = "tente de novo ja" (timeout/limite), nao recusa
    // de negocio: continua AGUARDANDO e o retry automatico reenvia.
    if (status >= 500 || status === 408 || status === 425 || status === 429) return 'SERVIDOR';
    return 'NEGOCIO';
  }

  const api = {
    gerarChaveIdempotencia, criarLancamentoPendente, enfileirar, ordenar,
    doUsuario, deOutros, proximoParaEnviar, marcarFalha, marcarAguardando,
    registrarTentativaSemRede, removerDaFila, classificarErroEnvio,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FilaOffline = api;
})(typeof window !== 'undefined' ? window : globalThis);
