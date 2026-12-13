// src/backup.js — montarBackup por estabelecimento + backup automático com rotação.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarBackup(deps) {
const { Database, agora, db, estabAtual, estabelecimentoPorId, fs, path, registrarLog, logErro } = deps;
// ---------------- Backup / restauração POR ESTABELECIMENTO (só ADMIN) ----------------
// Formato v3 = centavos + estabelecimento. O backup exporta SÓ o bar
// do admin; a restauração sobrescreve SÓ o próprio bar (nunca apaga
// outro). Backup antigo v1 (reais) e v2 (centavos, pré-multi) também
// restaura, sempre DENTRO do estabelecimento atual. IDs são
// preservados quando livres; se um ID do arquivo já pertence a outro
// bar, ele é remapeado (relações acompanham). Usuário do arquivo cujo
// login já existe em OUTRO bar é ignorado (login é único global) e
// listado na resposta. Se o arquivo não tiver o login do admin atual,
// a conta dele é mantida para ninguém ficar trancado para fora.
// Cada backup gerado fica REGISTRADO e o app avisa se passar de 7 dias.
function montarBackup(estabelecimentoId = estabAtual()) {
  const estab = estabelecimentoPorId(estabelecimentoId);
  return {
    app: 'NOX AUREA', versao: 3, formato: 'centavos', data: agora(),
    estabelecimento: estab ? { id: estab.id, nome: estab.nome, slug: estab.slug } : null,
    produtos: db.prepare('SELECT * FROM produtos WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    comandas: db.prepare('SELECT * FROM comandas WHERE estabelecimento_id=? ORDER BY numero').all(estabelecimentoId),
    itens: db.prepare('SELECT * FROM itens WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    historico: db.prepare('SELECT * FROM historico WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    config: db.prepare('SELECT chave, valor FROM config WHERE estabelecimento_id=?').all(estabelecimentoId),
    usuarios: db.prepare('SELECT * FROM usuarios WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    clientes: db.prepare('SELECT * FROM clientes WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    pagamentos: db.prepare('SELECT * FROM pagamentos WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    fiadoBaixas: db.prepare('SELECT * FROM fiado_baixas WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    backups: db.prepare('SELECT * FROM backups WHERE estabelecimento_id=? ORDER BY id').all(estabelecimentoId),
    // Chaves de idempotência vão no backup para um reenvio da fila
    // offline continuar deduplicado depois de restaurar.
    lancamentosIdempotentes: db.prepare(
      'SELECT * FROM lancamentos_idempotentes WHERE estabelecimento_id=? ORDER BY criado_em, chave').all(estabelecimentoId),
    // v3: favoritos/última mistura por usuário (login acompanha p/ o
    // restore remapear; backup antigo sem o campo restaura igual).
    preferenciasGarcom: db.prepare(`SELECT pp.usuario_id, u.login AS usuario_login,
        pp.produto_id, pp.favorito, pp.ultima_opcao, pp.atualizado_em
      FROM preferencias_produto pp JOIN usuarios u ON u.id=pp.usuario_id
      WHERE pp.estabelecimento_id=? ORDER BY pp.usuario_id, pp.produto_id`).all(estabelecimentoId),
  };
}
// ---------------- v3.1.1: backup automático + persistência ----------------
// Backup automático NO PRÓPRIO APP (além do manual e do timer da
// Oracle): ligue com NOX_BACKUP_DIR=/caminho (pasta gravável; na
// Oracle, /var/backups/nox-aurea). A cada NOX_BACKUP_INTERVALO_HORAS
// (padrão 24) gera cópia consistente via db.backup() (segura com o
// app escrevendo), confere integrity_check, rotaciona mantendo
// NOX_BACKUP_MANTER arquivos (padrão 14) e, se NOX_BACKUP_COPIA_DIR
// estiver definido (ex.: pasta montada do Object Storage/rclone),
// copia o arquivo p/ lá — é a cópia FORA da máquina. Sem variável,
// fica desligado e nada muda. Envio HTTP genérico (PUT pré-assinado)
// foi avaliado e REJEITADO nesta rodada: criaria superfície SSRF/
// vazamento nova; o caminho suportado é pasta local + cópia externa
// por rclone/Object Storage (docs/BACKUP-RESPONSABILIDADES.md).
const BACKUP_DIR = process.env.NOX_BACKUP_DIR || '';
const BACKUP_COPIA_DIR = process.env.NOX_BACKUP_COPIA_DIR || '';
const BACKUP_INTERVALO_HORAS = Math.max(1, parseInt(process.env.NOX_BACKUP_INTERVALO_HORAS || '24', 10) || 24);
const BACKUP_MANTER = Math.max(1, parseInt(process.env.NOX_BACKUP_MANTER || '14', 10) || 14);
const backupAutomatico = { ativo: !!BACKUP_DIR, ultimoEm: null, ultimoArquivo: null, ultimoErro: null, ultimaCopiaExternaEm: null };
async function executarBackupAutomatico() {
  if (!BACKUP_DIR) return;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const carimbo = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const destino = path.join(BACKUP_DIR, `nox-aurea-auto-${carimbo}.db`);
    await db.backup(destino);
    const copia = new Database(destino, { readonly: true });
    const integridade = copia.pragma('integrity_check', { simple: true });
    copia.close();
    if (integridade !== 'ok') {
      fs.rmSync(destino, { force: true });
      throw new Error(`integrity_check reprovou: ${integridade}`);
    }
    try { fs.chmodSync(destino, 0o600); } catch { /* sistema sem chmod */ }
    if (BACKUP_COPIA_DIR) {
      fs.mkdirSync(BACKUP_COPIA_DIR, { recursive: true });
      fs.copyFileSync(destino, path.join(BACKUP_COPIA_DIR, path.basename(destino)));
      backupAutomatico.ultimaCopiaExternaEm = new Date().toISOString();
    }
    // Rotação: mantém os BACKUP_MANTER mais novos desta pasta.
    const arquivos = fs.readdirSync(BACKUP_DIR)
      .filter(n => n.startsWith('nox-aurea-auto-') && n.endsWith('.db')).sort();
    for (const velho of arquivos.slice(0, Math.max(0, arquivos.length - BACKUP_MANTER)))
      fs.rmSync(path.join(BACKUP_DIR, velho), { force: true });
    backupAutomatico.ultimoEm = new Date().toISOString();
    backupAutomatico.ultimoArquivo = path.basename(destino);
    backupAutomatico.ultimoErro = null;
    registrarLog('info', `Backup automático ok: ${destino}`);
  } catch (e) {
    backupAutomatico.ultimoErro = String(e.message || e);
    logErro('Backup automático falhou', e);
  }
}
function iniciarBackupAutomatico() {
if (BACKUP_DIR) {
  // Primeiro backup logo após subir (não espera 24h p/ provar que
  // funciona) e depois no intervalo. unref: não segura o processo.
  setTimeout(() => { executarBackupAutomatico(); }, 15000).unref();
  setInterval(() => { executarBackupAutomatico(); }, BACKUP_INTERVALO_HORAS * 3600000).unref();
}

// Persistência observável (só ADMIN; o /api/health público continua
// sem caminho nenhum): onde o banco está, se a pasta é gravável,
// modo do journal, tamanho e avisos honestos de ambiente efêmero.
}
return { montarBackup, BACKUP_DIR, BACKUP_COPIA_DIR, BACKUP_INTERVALO_HORAS, BACKUP_MANTER, backupAutomatico, executarBackupAutomatico, iniciarBackupAutomatico };
};
