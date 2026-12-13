// @ts-check
// src/config.js — constantes e variáveis de ambiente.
const { registrarLog } = require('./log');
// Extraído mecanicamente do server.js (modularização gradual,
// docs/PLANO-MODULARIZACAO.md): código movido como estava.
const VERSAO = '3.3.1';
const INICIO = Date.now(); // para o uptime do /api/health
const PORT = process.env.PORT || 3000;
const TAXA_SERVICO_PADRAO_PERCENTUAL = 10; // default; o valor vigente vem das configurações da casa
const ITERACOES = 120000; // PBKDF2 — igual ao Java (Seguranca.java)
const BLOQUEIO_MINUTOS = 15; // 3 senhas erradas -> bloqueia por 15 min
const SESSAO_HORAS = 12; // token de sessão vale 12h
const SENHA_MIN_ADMIN = 8;
const SENHA_MIN_OUTROS = 8; // v3.1.1: funcionário também mín. 8 (senhas antigas seguem valendo)
const LOGIN_FALHAS_MAX_IP = 30; // throttle por IP (bar compartilha Wi-Fi/NAT)
const LOGIN_JANELA_IP_MS = 10 * 60 * 1000;
const RECUPERACAO_MAX_ERROS = 3; // códigos errados -> recuperação bloqueada 1h
const RECUPERACAO_BLOQUEIO_MS = 60 * 60 * 1000;
const TERMOS_VERSAO = '1.0'; // versão dos Termos/Privacidade aceita no setup
const TRIAL_DIAS_PADRAO = 14; // provisionamento pelo super-admin
// v3: demonstração um-clique — tenant isolado que expira e é apagado.
// Limites anti-abuso ajustáveis por ambiente (testes usam valores baixos).
const DEMO_HORAS = 2;
const DEMO_MAX_ATIVAS = Math.max(1, parseInt(process.env.NOX_DEMO_MAX_ATIVAS || '30', 10) || 30);
const DEMO_MAX_POR_IP = Math.max(1, parseInt(process.env.NOX_DEMO_MAX_POR_IP || '5', 10) || 5);
const DEMO_ENTRAR_MAX_POR_IP = Math.max(1, parseInt(process.env.NOX_DEMO_ENTRAR_MAX_POR_IP || '30', 10) || 30);
const DEMO_JANELA_IP_MS = 60 * 60 * 1000; // janela de 1h por IP
const DESFAZER_JANELA_MS = 30 * 1000; // desfazer lançamento: até 30s
// Super-admin (dono do sistema): segredo longo em variável de ambiente.
// Sem a variável (ou curta demais), as rotas /api/super/* respondem 404
// como se não existissem. O token NUNCA aparece em log nem em resposta.
const SUPER_ADMIN_TOKEN = process.env.SUPER_ADMIN_TOKEN || '';
const SUPER_ADMIN_ATIVO = SUPER_ADMIN_TOKEN.length >= 16;
if (SUPER_ADMIN_TOKEN && !SUPER_ADMIN_ATIVO)
  registrarLog(
    'warn',
    'SUPER_ADMIN_TOKEN definido mas curto demais (mín. 16 caracteres): rotas /api/super/* desativadas.'
  );

module.exports = {
  VERSAO,
  INICIO,
  PORT,
  TAXA_SERVICO_PADRAO_PERCENTUAL,
  ITERACOES,
  BLOQUEIO_MINUTOS,
  SESSAO_HORAS,
  SENHA_MIN_ADMIN,
  SENHA_MIN_OUTROS,
  LOGIN_FALHAS_MAX_IP,
  LOGIN_JANELA_IP_MS,
  RECUPERACAO_MAX_ERROS,
  RECUPERACAO_BLOQUEIO_MS,
  TERMOS_VERSAO,
  TRIAL_DIAS_PADRAO,
  DEMO_HORAS,
  DEMO_MAX_ATIVAS,
  DEMO_MAX_POR_IP,
  DEMO_ENTRAR_MAX_POR_IP,
  DEMO_JANELA_IP_MS,
  DESFAZER_JANELA_MS,
  SUPER_ADMIN_TOKEN,
  SUPER_ADMIN_ATIVO,
};
