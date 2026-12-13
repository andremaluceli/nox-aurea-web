// @ts-check
// src/contexto.js — AsyncLocalStorage do estabelecimento da requisição.
// Extraído mecanicamente do server.js (modularização gradual,
// docs/PLANO-MODULARIZACAO.md): código movido como estava.
// Contexto do estabelecimento da requisição (AsyncLocalStorage): o auth
// grava o estabelecimento do usuário e os helpers de config/histórico/
// caixa leem daqui. As consultas SQL filtram estabelecimento_id de
// forma EXPLÍCITA em cada endpoint — o contexto é só p/ os helpers.
const { AsyncLocalStorage } = require('async_hooks');
const contextoEstab = new AsyncLocalStorage();
/** @returns {number|null} id do estabelecimento da requisição atual */
const estabAtual = () => contextoEstab.getStore()?.estabelecimentoId ?? null;
/** Roda fn com o estabelecimento no contexto. @template T @param {number} id @param {() => T} fn @returns {T} */
const comEstabelecimento = (id, fn) => contextoEstab.run({ estabelecimentoId: id }, fn);

module.exports = { contextoEstab, estabAtual, comEstabelecimento };
