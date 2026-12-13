// src/erros.js — tratamento central de erros e 404 de API.
// Contrato com o cliente: sempre JSON { erro, requestId }, sem stack
// trace e sem detalhe interno. Erros esperados (erroHttp com status)
// mantêm código e mensagem; o resto vira 500 genérico e o stack vai
// só para o log estruturado do servidor (src/log.js).
const { registrarLog, logErro } = require('./log');

// Rota de API que não existe: 404 em JSON (nunca HTML de erro).
function rotaApiNaoEncontrada(req, res) {
  res.status(404).json({ erro: 'Rota não encontrada.', requestId: req.requestId });
}

// Handler global (último middleware): JSON malformado vira 400
// amigável, corpo grande demais 413, erroHttp mantém status/mensagem.
function middlewareErros(err, req, res, next) {
  if (res.headersSent) return next(err);
  const requestId = req.requestId;
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    registrarLog('warn', 'corpo JSON inválido', { requestId, metodo: req.method, rota: req.path });
    return res.status(400).json({ erro: 'Dados inválidos enviados ao servidor.', requestId });
  }
  if (err.type === 'entity.too.large') {
    registrarLog('warn', 'corpo grande demais', { requestId, metodo: req.method, rota: req.path });
    return res.status(413).json({ erro: 'Arquivo ou dados grandes demais.', requestId });
  }
  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 600 && err.message) {
    if (err.status >= 500) logErro('erro HTTP ' + err.status, err, req);
    else registrarLog('warn', 'erro HTTP ' + err.status, { requestId, erro: err.message });
    return res.status(err.status).json({ erro: err.message, requestId });
  }
  logErro(`Erro em ${req.method} ${req.path}`, err, req);
  return res.status(500).json({ erro: 'Erro interno do servidor. Tente de novo.', requestId });
}

module.exports = { rotaApiNaoEncontrada, middlewareErros };
