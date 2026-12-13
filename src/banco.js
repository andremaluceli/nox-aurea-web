// src/banco.js — abertura da conexão SQLite única (DB_PATH e fallback).
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const { registrarLog } = require('./log');
module.exports = function criarBanco() {
let DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'nox-aurea.db');
// No plano gratuito do Render não há disco em /var/data: a pasta não
// existe e o processo não tem permissão para criá-la (EACCES). Nesse
// caso usa a pasta local data/ do app — os dados somem no restart,
// igual a qualquer caminho sem disco no plano gratuito. Com disco pago
// montado em /var/data, o DB_PATH original funciona normalmente.
try {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
} catch (e) {
  registrarLog('warn', `Não foi possível criar ${path.dirname(DB_PATH)} (${e.code}); usando pasta local data/`);
  DB_PATH = path.join(__dirname, '..', 'data', 'nox-aurea.db');
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}
const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');
// v3.1.1 confiabilidade: WAL (leitura não trava escrita, backup
// consistente com o app rodando), espera em vez de "database is
// locked" sob concorrência e fsync completo (dinheiro não se perde
// num desligamento). journal_mode devolve o modo efetivo.
const JOURNAL_MODE = db.pragma('journal_mode = WAL', { simple: true });
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = FULL');

return { db, DB_PATH, JOURNAL_MODE };
};
