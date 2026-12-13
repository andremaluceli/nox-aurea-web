// src/catalogo.js — catálogo padrão v2, semeadura e criação de estabelecimento.
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarCatalogo(deps) {
const { agora, centavosDeReais, db, estabelecimentoPorId, garantirConfigPadrao, getConfig, registrar, setConfig, slugDe, registrarLog } = deps;
// Seed: catálogo v2 (07/12/2026) — os mesmos 52 produtos do Java
// (Main.inicializarProdutos). [nome, categoria, preço, estoque,
// estoque mínimo, opções em JSON ou null]
// COQUETEL = preço que o cliente paga para as garotas beberem.
// Estoque inicial dos itens novos: 50 (mín. 10) drinks/doses/coquetéis,
// 96 (mín. 24) cervejas, 80 (mín. 20) não alcoólicos — ponto de partida,
// o admin confere pela contagem do bar (ver README).
const OP_GIN = JSON.stringify(['Energético melancia', 'Energético tropical', 'Energético', 'Tônica', 'Água de côco']);
const OP_DEST = JSON.stringify(['Energético', 'Água de côco', 'Tônica', 'Coca', 'Suco']);
const OP_CAIPIRA = JSON.stringify(['Morango', 'Vodka']);
const PRODUTOS_INICIAIS = [
  // Coquetel Brasil
  ['Heinikita', 'COQUETEL BRASIL', 50, 50, 10, null],
  ['Heiniken 0', 'COQUETEL BRASIL', 50, 50, 10, null],
  // Coquetel Tropical (doses e drinks)
  ['Gin', 'COQUETEL TROPICAL', 80, 50, 10, OP_GIN],
  ['Aperol', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Whisky', 'COQUETEL TROPICAL', 80, 50, 10, OP_DEST],
  ['Vodka', 'COQUETEL TROPICAL', 80, 50, 10, OP_DEST],
  ['Lagoa azul', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Sex on the bitch', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Cabaré', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Dama da noite', 'COQUETEL TROPICAL', 80, 50, 10, null],
  ['Coquetel', 'COQUETEL TROPICAL', 60, 50, 10, null],
  ['Tequila', 'COQUETEL TROPICAL', 60, 50, 10, null],
  ['Caipira', 'COQUETEL TROPICAL', 60, 50, 10, OP_CAIPIRA],
  ['Campari', 'COQUETEL TROPICAL', 60, 50, 10, null],
  // Coquetel Sunset (sem álcool)
  ['Energético', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Coca', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Água de côco', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Suco', 'COQUETEL SUNSET', 80, 50, 10, null],
  ['Tônica', 'COQUETEL SUNSET', 80, 50, 10, null],
  // Cliente — Cervejas
  ['Heiniken', 'CERVEJA', 23.5, 96, 24, null],
  ['Budweiser', 'CERVEJA', 22, 96, 24, null],
  ['Corona', 'CERVEJA', 23.5, 96, 24, null],
  ['Stella', 'CERVEJA', 23, 96, 24, null],
  ['Stella gold', 'CERVEJA', 23, 96, 24, null],
  // Cliente — Doses
  ['Jack Daniels', 'DOSE', 42, 50, 10, null],
  ['Old par', 'DOSE', 42, 50, 10, null],
  ['Red label', 'DOSE', 37, 50, 10, null],
  ['Black label', 'DOSE', 42, 50, 10, null],
  ['Chivas', 'DOSE', 42, 50, 10, null],
  ['Buchanas', 'DOSE', 42, 50, 10, null],
  ['Smirnoff', 'DOSE', 32, 50, 10, null],
  ['Absolut', 'DOSE', 42, 50, 10, null],
  ['Belvedere', 'DOSE', 42, 50, 10, null],
  ['43', 'DOSE', 42, 50, 10, null],
  ['Jagamaster', 'DOSE', 42, 50, 10, null],
  ['Gin tropical', 'DOSE', 55, 50, 10, null],
  ['Gin tônica', 'DOSE', 55, 50, 10, null],
  ['Negroni', 'DOSE', 55, 50, 10, null],
  // Cliente — Não alcoólico
  ['Coca', 'SEM ALCOOL', 10, 80, 20, null],
  ['Citrus', 'SEM ALCOOL', 10, 80, 20, null],
  ['Tônica', 'SEM ALCOOL', 15, 80, 20, null],
  ['Água de côco', 'SEM ALCOOL', 15, 80, 20, null],
  ['Suco - pêssego/uva', 'SEM ALCOOL', 15, 80, 20, null],
  // Comida (mantidos do catálogo antigo)
  ['Porcao Batata Frita', 'COMIDA', 28, 40, 5, null],
  ['Porcao Frango a Passarinho', 'COMIDA', 35, 30, 5, null],
  ['Porcao Calabresa', 'COMIDA', 32, 30, 5, null],
  // Quarto / Serviço (mantidos do catálogo antigo)
  ['Quarto - 1 hora', 'QUARTO', 80, 999, 0, null],
  ['Quarto - Pernoite', 'QUARTO', 200, 999, 0, null],
  ['Servico - 30 min', 'SERVICO', 150, 999, 0, null],
  ['Servico - 1 hora', 'SERVICO', 250, 999, 0, null],
  // Outros (mantidos do catálogo antigo)
  ['Cigarro - Maco', 'OUTROS', 15, 40, 10, null],
  ['Couvert Artistico', 'OUTROS', 15, 999, 0, null],
];
const semearCatalogo = (estabelecimentoId) => {
  const ins = db.prepare(`INSERT INTO produtos
    (nome, categoria, precoCentavos, estoque, estoqueMinimo, opcoes, ativo, estabelecimento_id)
    VALUES (?,?,?,?,?,?,1,?)`);
  // PRODUTOS_INICIAIS guarda os preços do dono em reais (legível);
  // no banco eles entram convertidos para centavos inteiros.
  for (const [nome, categoria, precoReais, estoque, estoqueMinimo, opcoes] of PRODUTOS_INICIAIS)
    ins.run(nome, categoria, centavosDeReais(precoReais), estoque, estoqueMinimo, opcoes, estabelecimentoId);
  setConfig('catalogoVersao', '2', estabelecimentoId);
};
function inicializarCatalogo() {
// Boot: só o estabelecimento LEGADO (migrado, sem catalogoVersao na
// config) passa pela semeadura/migração v1->v2 de antes. Bar novo
// criado pelo setup/super-admin já nasce com catalogoVersao='2'
// (mesmo escolhendo começar vazio) e nunca é re-semeado no boot.
for (const e of db.prepare('SELECT id FROM estabelecimentos').all()) {
  if (getConfig('catalogoVersao', e.id) === '2') continue;
  const qtdProdutos = db.prepare('SELECT count(*) c FROM produtos WHERE estabelecimento_id=?').get(e.id).c;
  const qtdComandas = db.prepare('SELECT count(*) c FROM comandas WHERE estabelecimento_id=?').get(e.id).c;
  if (qtdProdutos === 0) {
    semearCatalogo(e.id);
  } else if (qtdComandas === 0) {
    // Migração idempotente do catálogo v1 -> v2: só substitui o catálogo
    // se NÃO houver nenhuma comanda. Com comandas, o catálogo antigo é
    // mantido e o admin migra manualmente (ver README).
    db.prepare('DELETE FROM produtos WHERE estabelecimento_id=?').run(e.id);
    semearCatalogo(e.id);
    registrar('Catálogo migrado para a versão 2: 52 produtos (preços novos do dono).', e.id);
    registrarLog('info', 'Catálogo atualizado para a versão 2: 52 produtos.');
  } else {
    registrarLog('info', 'AVISO: catálogo antigo mantido — há comandas no banco. Migração manual necessária (ver README).');
  }
}
}
// Cria um estabelecimento completo (config padrão + catálogo opcional).
// Quem chama cria o admin e o código de recuperação em seguida.
function criarEstabelecimento({ nome, trialDias, plano, cardapioInicial, slug, demo, demoExpiraEm }) {
  const trialAte = trialDias === null || trialDias === undefined || trialDias === 0
    ? null : new Date(Date.now() + trialDias * 86400000).toISOString();
  const r = db.prepare(`INSERT INTO estabelecimentos
    (nome, slug, criado_em, trial_ate, ativo, plano, demo, demo_expira_em) VALUES (?,?,?,?,1,?,?,?)`)
    .run(nome, slug || slugDe(nome), agora(), trialAte, plano || (trialAte ? 'trial' : 'principal'),
      demo ? 1 : 0, demoExpiraEm || null);
  const id = Number(r.lastInsertRowid);
  garantirConfigPadrao(id, nome);
  setConfig('nomeBar', nome, id);
  if (cardapioInicial === 'vazio') setConfig('catalogoVersao', '2', id);
  else semearCatalogo(id);
  return estabelecimentoPorId(id);
}

return { OP_GIN, OP_DEST, OP_CAIPIRA, PRODUTOS_INICIAIS, semearCatalogo, inicializarCatalogo, criarEstabelecimento };
};
