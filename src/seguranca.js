// src/seguranca.js — PBKDF2, código de recuperação, bloqueio e throttles.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarSeguranca(deps) {
const { ITERACOES, LOGIN_FALHAS_MAX_IP, LOGIN_JANELA_IP_MS, SENHA_MIN_ADMIN, SENHA_MIN_OUTROS, crypto, db, estabAtual, setConfig } = deps;
// ---------------- Segurança: PBKDF2 igual ao Java ----------------
function criarHash(senha) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = crypto.pbkdf2Sync(senha, Buffer.from(salt, 'base64'), ITERACOES, 32, 'sha256').toString('base64');
  return { salt, hash };
}
function verificarSenha(senha, salt, hashArmazenado) {
  const calc = crypto.pbkdf2Sync(senha, Buffer.from(salt, 'base64'), ITERACOES, 32, 'sha256');
  return crypto.timingSafeEqual(calc, Buffer.from(hashArmazenado, 'base64'));
}
// (FASE 2) dinheiro não é mais double: centavos inteiros em tudo — ver fmtCentavos/percentualEmCentavos.

// Política de senha (FASE 1): admin mín. 8; demais perfis mín. 4
// (velocidade no bar — garçom digita a senha toda hora no turno).
const senhaMinima = (perfil) => perfil === 'ADMINISTRADOR' ? SENHA_MIN_ADMIN : SENHA_MIN_OUTROS;
const senhaValida = (senha, perfil) => typeof senha === 'string' && senha.length >= senhaMinima(perfil);

// Bloqueio com prazo: bloqueado_ate no futuro = conta bloqueada.
// bloqueado=1 sem bloqueado_ate é bloqueio antigo (antes da FASE 1):
// só o admin desbloqueia, como era.
const minutosRestantes = (ateIso) => Math.max(1, Math.ceil((new Date(ateIso).getTime() - Date.now()) / 60000));
function estaBloqueado(u) {
  if (u.bloqueado_ate) return new Date(u.bloqueado_ate).getTime() > Date.now();
  return !!u.bloqueado;
}
// Se o prazo do bloqueio já passou, limpa o bloqueio e as tentativas
// (desbloqueio automático). Devolve true se desbloqueou agora.
function desbloquearSeExpirou(u) {
  if (u.bloqueado_ate && new Date(u.bloqueado_ate).getTime() <= Date.now()) {
    db.prepare('UPDATE usuarios SET bloqueado=0, bloqueado_ate=NULL, tentativas=0 WHERE id=?').run(u.id);
    u.bloqueado = 0; u.bloqueado_ate = null; u.tentativas = 0;
    return true;
  }
  return false;
}

// Código de recuperação do admin: XXXX-XXXX-XXXX, alfabeto sem
// caracteres ambíguos (sem I, L, O, 0, 1 — não confunde ao anotar).
// O código em texto puro aparece UMA vez (setup/recuperação); no
// banco fica só hash PBKDF2 + salt na tabela config.
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 31 símbolos
function gerarCodigoRecuperacao() {
  let s = '';
  while (s.length < 12) {
    for (const b of crypto.randomBytes(24)) {
      if (b < 248 && s.length < 12) s += ALFABETO_CODIGO[b % ALFABETO_CODIGO.length]; // 248 = 31*8, sem viés
    }
  }
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
// Aceita o código com ou sem hífens/espaços, maiúsculas ou minúsculas.
const normalizarCodigo = (codigo) => String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function salvarCodigoRecuperacao(estabelecimentoId = estabAtual()) {
  const codigo = gerarCodigoRecuperacao();
  const { salt, hash } = criarHash(normalizarCodigo(codigo));
  setConfig('recuperacaoHash', hash, estabelecimentoId);
  setConfig('recuperacaoSalt', salt, estabelecimentoId);
  setConfig('recuperacaoTentativas', '0', estabelecimentoId);
  setConfig('recuperacaoBloqueadaAte', '', estabelecimentoId);
  return codigo;
}

function publico(u) {
  if (!u) return null;
  return { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil, ativo: !!u.ativo, taxaComissao: u.taxaComissao, bloqueado: estaBloqueado(u), trocarSenha: !!u.trocarSenha, estabelecimentoId: u.estabelecimento_id };
}

// Throttle de login por IP: no máximo 30 falhas em 10 minutos por
// IP. Limite alto de propósito — o bar inteiro compartilha o mesmo
// Wi-Fi/NAT. v3.1.1: PERSISTIDO no banco (login_falhas_ip): restart
// do processo não zera mais a contagem de um ataque em andamento.
// O IP é o req.ip do Express — com trust proxy só atrás de proxy
// conhecido (regra acima), X-Forwarded-For forjado não fura.
function falhasRecentes(ip) {
  const corte = Date.now() - LOGIN_JANELA_IP_MS;
  db.prepare('DELETE FROM login_falhas_ip WHERE instante_ms<=?').run(corte);
  return db.prepare('SELECT instante_ms FROM login_falhas_ip WHERE ip=? AND instante_ms>?')
    .all(String(ip || ''), corte).map(r => r.instante_ms);
}
const loginThrottled = (ip) => falhasRecentes(ip).length >= LOGIN_FALHAS_MAX_IP;
function registrarFalhaLogin(ip) {
  db.prepare('INSERT INTO login_falhas_ip (ip, instante_ms) VALUES (?,?)')
    .run(String(ip || ''), Date.now());
}

const falhasRecuperacaoPorIp = new Map(); // ip -> [instantes]
function recuperacaoThrottled(ip) {
  const corte = Date.now() - 60 * 60 * 1000;
  const lista = (falhasRecuperacaoPorIp.get(ip) || []).filter(t => t > corte);
  if (lista.length) falhasRecuperacaoPorIp.set(ip, lista); else falhasRecuperacaoPorIp.delete(ip);
  return lista.length >= 10;
}
return { criarHash, verificarSenha, senhaMinima, senhaValida, minutosRestantes, estaBloqueado, desbloquearSeExpirou, ALFABETO_CODIGO, gerarCodigoRecuperacao, normalizarCodigo, salvarCodigoRecuperacao, publico, falhasRecentes, loginThrottled, registrarFalhaLogin, falhasRecuperacaoPorIp, recuperacaoThrottled };
};
