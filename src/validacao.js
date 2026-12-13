// @ts-check
// src/validacao.js — validações puras reutilizáveis (login, texto, período, erro HTTP).
// Extraído mecanicamente do server.js (modularização gradual,
// docs/PLANO-MODULARIZACAO.md): código movido como estava.
const { dataLocalDe } = require('./tempo');
/** @param {unknown} login @returns {string} login normalizado (minúsculas, sem espaços nas pontas) */
const normalizarLogin = (login) =>
  String(login || '')
    .trim()
    .toLowerCase();
/** @param {string} login já normalizado @returns {boolean} */
const loginValido = (login) => /^[a-z0-9._-]{1,30}$/.test(login);

// v3.0.1: teto generoso p/ texto que vira tela (nome/obs/motivo sem
// limite viravam token gigante e cortavam o layout no celular).
// Dado legado maior continua exibido com defesa no CSS do frontend.
/** @param {unknown} v @param {number} max @returns {boolean} */
const textoCurto = (v, max) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
/** Erro esperado com status HTTP (middleware central devolve {erro}). @param {number} status @param {string} mensagem @returns {Error & {status: number}} */
function erroHttp(status, mensagem) {
  const e = /** @type {Error & {status: number}} */ (new Error(mensagem));
  e.status = status;
  return e;
}
const FORMAS_PAGAMENTO = ['DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'FIADO'];
// Período yyyy-MM-dd validado (de/ate opcionais). Lança erroHttp 400.
/** Valida período AAAA-MM-DD (opcional). @param {string} [de] @param {string} [ate] @returns {{de: string|null, ate: string|null}} @throws erroHttp 400 */
function validarPeriodo(de, ate) {
  /** @param {string} d @returns {boolean} */
  const okData = (d) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const [a, m, dia] = d.split('-').map(Number);
    const dt = new Date(Date.UTC(a, m - 1, dia)); // 2026-02-30 rola p/ março: rejeita
    return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === dia;
  };
  if (de && !okData(de)) throw erroHttp(400, 'Data inicial inválida: use o formato AAAA-MM-DD.');
  if (ate && !okData(ate)) throw erroHttp(400, 'Data final inválida: use o formato AAAA-MM-DD.');
  if (de && ate && de > ate) throw erroHttp(400, 'Período inválido: a data inicial é depois da final.');
  return { de: de || null, ate: ate || null };
}
/** @param {string} dataHora UTC gravada @param {string|null} [de] @param {string|null} [ate] @returns {boolean} */
const noPeriodo = (dataHora, de, ate) => {
  const dia = dataLocalDe(dataHora); // dia do relógio do bar, não UTC
  if (!dia) return false;
  if (de && dia < de) return false;
  if (ate && dia > ate) return false;
  return true;
};

// Inteiro dentro de [min, max] (quantidades, ids, limites).
/** @param {unknown} v @param {number} min @param {number} max @returns {boolean} */
const inteiroValido = (v, min, max) => {
  const n = /** @type {number} */ (v); // Number.isInteger rejeita não-número
  return Number.isInteger(n) && n >= min && n <= max;
};

module.exports = {
  inteiroValido,
  normalizarLogin,
  loginValido,
  textoCurto,
  erroHttp,
  FORMAS_PAGAMENTO,
  validarPeriodo,
  noPeriodo,
};
