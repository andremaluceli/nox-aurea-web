// @ts-check
// src/tempo.js — agora/fuso/datas locais do relógio do bar.
// Extraído mecanicamente do server.js (modularização gradual,
// docs/PLANO-MODULARIZACAO.md): código movido como estava.
/** Instante atual UTC no formato do banco. @returns {string} "AAAA-MM-DD HH:MM:SS" */
const agora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
// v3.1.0: os instantes são gravados em UTC, mas dia/mês de relatório,
// dashboard e comissão são os do RELÓGIO DO BAR (padrão America/
// Sao_Paulo = UTC-3, sem horário de verão desde 2019). Antes, venda
// das 21h-23h59 de Curitiba caía no dia/mês seguinte. Ajustável por
// NOX_FUSO_HORAS (inteiro de -12 a 14) p/ bar em outro fuso.
const FUSO_HORAS = (() => {
  const v = parseInt(process.env.NOX_FUSO_HORAS ?? '-3', 10);
  return Number.isInteger(v) && v >= -12 && v <= 14 ? v : -3;
})();
const FUSO_SQL = `${FUSO_HORAS >= 0 ? '+' : ''}${FUSO_HORAS} hours`; // p/ datetime(x, ?)
/** Dia local (relógio do bar) de um instante UTC gravado. @param {string} dataHoraUtc @returns {string} "AAAA-MM-DD" ou '' */
const dataLocalDe = (dataHoraUtc) => {
  const t = new Date(String(dataHoraUtc || '').replace(' ', 'T') + 'Z').getTime();
  if (!t) return '';
  return new Date(t + FUSO_HORAS * 3600000).toISOString().slice(0, 10);
};
const hojeLocal = () => dataLocalDe(agora());
const mesLocalAtual = () => hojeLocal().slice(0, 7);

module.exports = { agora, FUSO_HORAS, FUSO_SQL, dataLocalDe, hojeLocal, mesLocalAtual };
