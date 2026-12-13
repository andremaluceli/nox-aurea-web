// ============================================================================
// NOX AUREA — v3.3.1: lógica pura da busca de comanda (número/nome/QR).
//
// Este arquivo NÃO fala com rede nem com o DOM: só extrai o número da
// comanda de um texto (digitado ou lido do QR code) e filtra a lista de
// comandas abertas por nome/número. Assim a mesma lógica roda no
// navegador (window.BuscaComanda) e nos testes em Node (require) —
// ver test-busca-comanda.js. Quem abre a comanda é o app.js, chamando
// GET /api/comandas/:numero; quem decide permissão e isolamento entre
// estabelecimentos é o servidor, nunca esta busca.
// ============================================================================
(function (global) {
  'use strict';

  // Remove acentos e baixa a caixa p/ comparar nomes ("João" ~ "joao").
  function normalizar(texto) {
    return String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  }

  // Extrai o número da comanda de um texto livre. Formatos aceitos:
  //   "12"                          (só o número — QR impresso simples)
  //   "#12"                         (com cerquilha)
  //   "comanda 12" / "Comanda #12"  (rótulo + número)
  //   "https://.../comanda/12"      (URL com o número no caminho)
  //   "https://.../comandas/12"     (idem, plural)
  //   "https://.../?comanda=12"     (URL com o número na query)
  // Devolve inteiro positivo ou null. Texto com vários números soltos
  // ("mesa 5 comanda 12") NÃO adivinha: só aceita quando o formato é
  // inequívoco, para nunca abrir a comanda errada no meio do turno.
  function extrairNumeroComanda(texto) {
    const t = String(texto ?? '').trim();
    if (!t) return null;
    let m = t.match(/^#?\s*(\d{1,9})$/);
    if (m) return numeroValido(m[1]);
    m = t.match(/comandas?[/=:#\s]+#?(\d{1,9})\b/i);
    if (m) return numeroValido(m[1]);
    m = t.match(/[?&]comanda=(\d{1,9})\b/i);
    if (m) return numeroValido(m[1]);
    return null;
  }
  function numeroValido(digitos) {
    const n = Number(digitos);
    return Number.isInteger(n) && n > 0 ? n : null;
  }

  // O termo digitado é um número puro? ("12", "#12") — nesse caso o
  // confirmar abre direto; texto filtra a lista por nome.
  function termoEhNumero(termo) {
    return /^#?\s*\d+$/.test(String(termo ?? '').trim());
  }

  // Filtra comandas abertas pelo termo: número casa com o número da
  // comanda (prefixo, p/ ir estreitando enquanto digita) e texto casa
  // com nome do cliente ou tipo, sem acento/caixa. Termo vazio = tudo.
  function filtrarComandas(lista, termo) {
    const t = normalizar(termo);
    if (!t) return lista.slice();
    const digitos = t.replace(/^#/, '');
    return lista.filter(c => {
      if (/^\d+$/.test(digitos) && String(c.numero).startsWith(digitos)) return true;
      return normalizar(c.cliente).includes(t) || normalizar(c.tipo).includes(t);
    });
  }

  // Traduz o erro do getUserMedia (pelo nome) numa explicação acionável
  // em pt-BR: título curto + passos para liberar. Função pura p/ testar
  // sem câmera (test-busca-comanda.js); quem mostra é o app.js.
  function mensagemErroCamera(nomeErro) {
    switch (String(nomeErro || '')) {
      case 'NotAllowedError':
      case 'SecurityError':
        return {
          titulo: 'A câmera está bloqueada para este site',
          passos: [
            'Abra o NOX AUREA no Chrome e toque no cadeado (ou ícone) ao lado do endereço.',
            'Toque em Permissões > Câmera > Permitir.',
            'Se usa o app instalado: Configurações do Android > Apps > Chrome (ou o app NOX AUREA) > Permissões > Câmera > Permitir.',
            'Volte aqui e toque em "Tentar de novo".',
          ],
        };
      case 'NotFoundError':
      case 'OverconstrainedError':
        return {
          titulo: 'Não achei uma câmera neste aparelho',
          passos: [
            'Este aparelho/navegador não ofereceu câmera traseira para leitura ao vivo.',
            'Use "Fotografar o QR" abaixo, ou digite o número da comanda na barra de busca.',
          ],
        };
      case 'NotReadableError':
      case 'AbortError':
        return {
          titulo: 'A câmera está ocupada ou travou',
          passos: [
            'Feche outros apps que estejam usando a câmera e toque em "Tentar de novo".',
            'Se continuar, use "Fotografar o QR" ou digite o número da comanda.',
          ],
        };
      default:
        return {
          titulo: 'Não consegui ligar a câmera',
          passos: [
            'Toque em "Tentar de novo". Se o celular pedir permissão de câmera, aceite.',
            'Se continuar falhando, use "Fotografar o QR" ou digite o número da comanda.',
          ],
        };
    }
  }

  const api = { normalizar, extrairNumeroComanda, termoEhNumero, filtrarComandas, mensagemErroCamera };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BuscaComanda = api;
})(typeof window !== 'undefined' ? window : globalThis);
