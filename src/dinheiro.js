// @ts-check
// src/dinheiro.js — centavos inteiros: formatar, validar, percentual.
// Extraído mecanicamente do server.js (modularização gradual,
// docs/PLANO-MODULARIZACAO.md): código movido como estava.
// ---- Dinheiro em centavos (FASE 2) ----
// Toda a API fala centavos inteiros (sufixo Centavos). Reais só
// aparecem formatados em texto (histórico, CSV, recibo).
/** Centavos inteiros -> texto em reais. @param {number} c @returns {string} ex.: 2585 -> "R$ 25,85" */
const fmtCentavos = (c) => {
  const v = Math.round(Number(c || 0));
  const sinal = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sinal + 'R$ ' + inteiro + ',' + String(abs % 100).padStart(2, '0');
};
/** @param {unknown} v @returns {number} centavos */
const centavosDeReais = (v) => Math.round((Number(v) || 0) * 100);
/** @param {number} baseCentavos @param {number} percentual @returns {number} centavos */
const percentualEmCentavos = (baseCentavos, percentual) => Math.round((baseCentavos * percentual) / 100);
const CENTAVOS_MAX = 10000000000; // R$ 100 milhões: teto anti-overflow
/** @param {unknown} v @param {{permitirZero?: boolean}} [opcoes] @returns {boolean} */
const ehCentavosValido = (v, { permitirZero = true } = {}) => {
  const n = /** @type {number} */ (v); // Number.isInteger rejeita não-número
  return Number.isInteger(n) && n <= CENTAVOS_MAX && (permitirZero ? n >= 0 : n > 0);
};
/** @param {unknown} v @returns {boolean} */
const taxaComissaoValida = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

module.exports = {
  fmtCentavos,
  centavosDeReais,
  percentualEmCentavos,
  CENTAVOS_MAX,
  ehCentavosValido,
  taxaComissaoValida,
};
