// @ts-check
// src/log.js — observabilidade: logs estruturados em JSON (uma linha
// por evento, fácil de filtrar no Render/Oracle/journald) e
// request-id por requisição. NUNCA registrar corpo, headers de
// autenticação, senhas, tokens ou segredos: só método, rota (sem
// query), status, duração e, quando autenticado, estabelecimento e
// login. Stack de erro vai só para o log do servidor, nunca p/ cliente.
const crypto = require('crypto');

/**
 * @param {'debug'|'info'|'warn'|'error'} nivel
 * @param {string} mensagem
 * @param {Record<string, unknown>} [campos]
 */
function registrarLog(nivel, mensagem, campos = {}) {
  const linha = JSON.stringify({
    ts: new Date().toISOString(),
    nivel,
    mensagem,
    ...campos,
  });
  if (nivel === 'error' || nivel === 'warn') console.error(linha);
  else console.log(linha);
}

/**
 * Erro com stack no log do servidor (cliente recebe JSON sem stack).
 * @param {string} mensagem
 * @param {unknown} erro
 * @param {{ requestId?: string }} [req]
 */
function logErro(mensagem, erro, req) {
  const e = erro instanceof Error ? erro : new Error(String(erro));
  registrarLog('error', mensagem, {
    erro: e.message,
    stack: e.stack,
    ...(req && req.requestId ? { requestId: req.requestId } : {}),
  });
}

const REQUEST_ID_VALIDO = /^[A-Za-z0-9._-]{1,64}$/;

// Middleware: gera/propaga x-request-id e registra o acesso ao fim
// da resposta (status e duração reais). Id vindo do cliente só é
// aceito se for curto e sem caracteres estranhos (anti log-injection).
/** @param {{headers: Record<string, string|string[]|undefined>, requestId?: string,
 *   originalUrl?: string, url?: string, method?: string,
 *   usuario?: {estabelecimento_id: number, login: string}}} req
 * @param {{setHeader: (nome: string, valor: string) => void,
 *   on: (evento: string, cb: () => void) => void, statusCode: number}} res
 * @param {() => void} next */
function middlewareObservabilidade(req, res, next) {
  const recebido = req.headers['x-request-id'];
  req.requestId = typeof recebido === 'string' && REQUEST_ID_VALIDO.test(recebido) ? recebido : crypto.randomUUID();
  res.setHeader('x-request-id', req.requestId);
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    const duracaoMs = Number(process.hrtime.bigint() - inicio) / 1e6;
    const rota = String(req.originalUrl || req.url || '').split('?')[0];
    if (res.statusCode < 400 && /\.(?:js|css|png|jpe?g|svg|ico|webmanifest|woff2?)$/.test(rota)) return;
    const nivel =
      res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : rota === '/api/health' ? 'debug' : 'info';
    registrarLog(nivel, 'http', {
      requestId: req.requestId,
      metodo: req.method,
      rota,
      status: res.statusCode,
      duracaoMs: Math.round(duracaoMs * 10) / 10,
      ...(req.usuario
        ? {
            estabelecimentoId: req.usuario.estabelecimento_id,
            usuario: req.usuario.login,
          }
        : {}),
    });
  });
  next();
}

module.exports = { registrarLog, logErro, middlewareObservabilidade };
