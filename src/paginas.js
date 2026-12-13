// src/paginas.js — HTML de /cardapio, /termos, /privacidade, /ajuda e /conheca (texto/escape intactos).
// CSS/JS dessas páginas são arquivos externos em public/ (paginas.css,
// conheca.css, conheca.js): nenhum CSS/JS/estilo inline, para a
// CSP fechar sem 'unsafe-inline' (docs/FRONTEND.md).
// Extraído mecanicamente do server.js (docs/PLANO-MODULARIZACAO.md):
// código movido como estava; dependências explícitas via factory(deps).
module.exports = function criarPaginas(deps) {
const { TERMOS_VERSAO, configCasa, db, estadoEstabelecimento, fmtCentavos } = deps;
const ABAS_CARDAPIO = [
  ['COQUETEL TROPICAL', 'Coquetel Tropical'], ['COQUETEL BRASIL', 'Coquetel Brasil'],
  ['COQUETEL SUNSET', 'Coquetel Sunset'], ['CERVEJA', 'Cervejas'], ['DOSE', 'Doses'],
  ['SEM ALCOOL', 'Não Alcoólico'], ['OUTROS', 'Outros'],
];
function cardapioPublico(estab) {
  const produtos = db.prepare(
    'SELECT nome, categoria, precoCentavos FROM produtos WHERE ativo=1 AND estabelecimento_id=? ORDER BY id')
    .all(estab.id);
  const abaDe = (categoria) => ABAS_CARDAPIO.some(([id]) => id === categoria) ? categoria : 'OUTROS';
  return {
    nomeBar: configCasa(estab.id).nomeBar, slug: estab.slug,
    abas: ABAS_CARDAPIO.map(([id, rotulo]) => ({
      id, rotulo,
      produtos: produtos.filter(pr => abaDe(pr.categoria) === id)
        .map(pr => ({ nome: pr.nome, categoria: pr.categoria, precoCentavos: pr.precoCentavos })),
    })).filter(aba => aba.produtos.length > 0),
  };
}
function resolverCardapio(slug) {
  const estab = slug
    ? db.prepare('SELECT * FROM estabelecimentos WHERE slug=?').get(String(slug).toLowerCase())
    : db.prepare('SELECT * FROM estabelecimentos WHERE COALESCE(demo,0)=0 ORDER BY id LIMIT 1').get();
  if (!estab || estab.demo || estadoEstabelecimento(estab) !== 'ativo') return null;
  return estab;
}
const escHtml = (t) => String(t ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// ---------------- v3: ajuda por perfil ----------------
const AJUDA = {
  GARCOM: {
    passos: [
      'Toque numa comanda aberta para lançar itens.',
      'Use as abas de categoria ou a busca; produtos com mistura pedem a opção (a última escolhida já vem marcada).',
      'Favoritos e recentes ficam no topo do lançador para lançar em um toque.',
      'Errou? Desfaça em até 30 segundos pelo botão Desfazer.',
      'Repita a última rodada da comanda com um toque quando o cliente pedir "mais uma igual".',
      'Sem internet, o lançamento fica na fila do aparelho e é enviado ao reconectar, sem duplicar.',
      'Em Minhas Vendas você confere suas vendas e a comissão do mês.',
    ],
    atalhos: ['Favoritos no topo do lançador', 'Recentes com a última mistura', 'Desfazer (30s)', 'Repetir rodada'],
  },
  CAIXA: {
    passos: [
      'Abra comandas quando a portaria estiver ocupada.',
      'Feche a comanda escolhendo a forma de pagamento (dá para dividir e misturar formas).',
      'Pagamento parcial por itens libera quem vai embora antes.',
      'Cancele ou transfira itens com motivo registrado.',
      'Confira o caixa e os relatórios do turno.',
      'Cliente no fiado: vincule o cliente e respeite o limite dele.',
    ],
    atalhos: ['Divisão por pessoa', 'Pagamento parcial por itens', 'Relatórios e caixa'],
  },
  PORTARIA: {
    passos: [
      'Abra a comanda de cada cliente que entra.',
      'Confira o número da comanda com o cliente antes de liberar.',
      'Consulte comandas abertas para localizar um cliente.',
    ],
    atalhos: ['Abrir comanda', 'Consultar comandas abertas'],
  },
  ADMINISTRADOR: {
    passos: [
      'Cadastre a equipe em Usuários e defina o perfil de cada um.',
      'Mantenha produtos, preços e estoque atualizados; faça a contagem do bar.',
      'Acompanhe dashboard, margem, comissão e fiado.',
      'Baixe o backup com frequência e guarde o código de recuperação.',
      'Compartilhe o cardápio público pelo link/QR das configurações.',
      'Exporte os dados do estabelecimento quando precisar (LGPD).',
    ],
    atalhos: ['Dashboard de 7 dias', 'Backup e restauração', 'Cardápio público com QR'],
  },
};
function registrarPaginaCardapio(app) {
function paginaCardapio(req, res) {
  const estab = resolverCardapio(req.params.slug || req.query.e);
  if (!estab)
    return res.status(404).type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cardápio indisponível</title>
<link rel="stylesheet" href="/paginas.css">
</head><body class="pagina-indisponivel"><h1>Cardápio indisponível</h1><p>Este cardápio não está disponível no momento.</p></body></html>`);
  const cardapio = cardapioPublico(estab);
  const secoes = cardapio.abas.map(aba => `
    <h2>${escHtml(aba.rotulo)}</h2>
    ${aba.produtos.map(pr => `<div class="item"><span>${escHtml(pr.nome)}</span><b>${fmtCentavos(pr.precoCentavos)}</b></div>`).join('')}`).join('');
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cardápio — ${escHtml(cardapio.nomeBar)}</title>
<link rel="stylesheet" href="/paginas.css">
</head><body class="pagina-cardapio"><h1>${escHtml(cardapio.nomeBar)}</h1>${secoes}
<footer>Preços sujeitos a alteração.<br><span class="assinatura">NOX AUREA — noite dourada</span></footer></body></html>`);
}
app.get('/cardapio/:slug', paginaCardapio);
app.get('/cardapio', paginaCardapio);

}
function registrarPaginasLegais(app) {
// ---------------- Termos e Privacidade (LGPD) ----------------
// Texto claro e honesto; os campos entre colchetes são do OPERADOR do
// sistema (quem vende/hospeda) e precisam ser preenchidos antes de
// vender — ver checklist no VENDA.md.
function paginaLegal(titulo, corpoHtml) {
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escHtml(titulo)} — NOX AUREA</title>
<link rel="stylesheet" href="/paginas.css">
</head><body class="pagina-legal"><h1>${escHtml(titulo)}</h1>
<p><small>Versão ${TERMOS_VERSAO} — NOX AUREA, sistema de comandas para bares e casas noturnas.</small></p>
${corpoHtml}
<p class="voltar"><a href="/">Voltar ao sistema</a> • <a href="/termos">Termos de Uso</a> • <a href="/privacidade">Política de Privacidade</a></p>
</body></html>`;
}
const OPERADOR_HTML = `<span class="preencher">[PREENCHER: razão social do operador]</span>,
CNPJ <span class="preencher">[PREENCHER: CNPJ]</span>,
e-mail de contato <span class="preencher">[PREENCHER: e-mail do operador/encarregado LGPD]</span>`;
app.get('/termos', (req, res) => {
  res.type('html').send(paginaLegal('Termos de Uso', `
<p>O NOX AUREA é um sistema de gestão de comandas para bares e casas noturnas,
operado por ${OPERADOR_HTML} ("operador"). Ao criar a conta do estabelecimento
e marcar o aceite, o responsável pelo bar concorda com estes termos.</p>
<h2>1. O serviço</h2>
<p>O sistema registra comandas, itens, pagamentos, estoque, clientes e fiado do
estabelecimento. Cada estabelecimento enxerga apenas os próprios dados. O acesso
depende de plano ativo ou período de teste vigente; vencido o período, o acesso
é bloqueado sem apagar os dados, e volta ao ser reativado pelo operador.</p>
<h2>2. Responsabilidades do estabelecimento</h2>
<p>Manter as senhas da equipe em segredo, conferir valores e estoque, emitir os
documentos fiscais exigidos por lei (a estrutura de NFC-e do sistema depende de
credenciamento, certificado e provedor contratados pelo estabelecimento) e
guardar cópias dos backups exportados.</p>
<h2>3. Responsabilidades do operador</h2>
<p>Manter o sistema disponível com diligência razoável, proteger os dados com
medidas técnicas adequadas (senhas com hash, isolamento por estabelecimento) e
não usar os dados do bar para outra finalidade que não operar o serviço.</p>
<h2>4. Pagamento e cancelamento</h2>
<p>Valores, forma de pagamento e condições comerciais são combinados com o
operador fora do sistema. O estabelecimento pode pedir a exportação completa dos
seus dados e a exclusão do estabelecimento a qualquer momento pelo contato acima.</p>
<h2>5. Limitações</h2>
<p>O sistema é uma ferramenta de apoio à operação; conferências de caixa, estoque
e obrigações fiscais continuam sendo do estabelecimento. Falhas de internet ou do
provedor de NFC-e não impedem o fechamento das comandas, mas a emissão da nota
pode precisar ser refeita.</p>`));
});
app.get('/privacidade', (req, res) => {
  res.type('html').send(paginaLegal('Política de Privacidade', `
<p>Esta política explica, em linguagem simples, quais dados o NOX AUREA guarda e
para quê. Operador/controlador: ${OPERADOR_HTML}.</p>
<h2>Dados coletados</h2>
<p>Do estabelecimento e da equipe: nome do bar, nomes e logins dos usuários e
senhas apenas em formato embaralhado (hash — ninguém lê a senha original).
Da operação: comandas, itens, pagamentos, estoque, histórico de ações e backups.
De clientes do bar, quando o bar cadastra: nome, telefone, CPF (opcional, para
NFC-e) e saldo de fiado. O cardápio público mostra só nome e preço dos produtos.</p>
<h2>Finalidade</h2>
<p>Operar o sistema de comandas do próprio estabelecimento: registrar vendas,
controlar estoque e fiado, gerar relatórios, backups e, quando configurado,
emitir NFC-e pelo provedor escolhido pelo bar. Os dados de um bar nunca são
mostrados a outro bar nem vendidos a terceiros.</p>
<h2>Retenção</h2>
<p>Os dados ficam guardados enquanto o estabelecimento usar o sistema. Ao pedir a
exclusão, o operador apaga os dados do estabelecimento do servidor. Backups que o
próprio bar baixou ficam sob guarda do bar.</p>
<h2>Direitos (LGPD)</h2>
<p>O responsável pelo estabelecimento pode, pelo contato do operador: pedir a
exportação completa dos dados (também disponível no sistema, para o admin),
corrigir dados, pedir a exclusão do estabelecimento e tirar dúvidas sobre esta
política. Clientes do bar devem procurar primeiro o próprio bar, que cadastrou
os dados deles.</p>
<h2>Segurança</h2>
<p>Senhas com hash PBKDF2 e salt, sessões que expiram, bloqueio após tentativas
erradas, código de recuperação do admin guardado só como hash e isolamento de
dados por estabelecimento em todas as consultas.</p>`));
});

}
function registrarPaginaAjuda(app) {
app.get('/ajuda', (req, res) => {
  const rotulos = { GARCOM: 'Garçom', CAIXA: 'Caixa', PORTARIA: 'Portaria', ADMINISTRADOR: 'Administrador (dono)' };
  const secoes = Object.entries(AJUDA).map(([perfil, ajuda]) => `
    <h2>${escHtml(rotulos[perfil] || perfil)}</h2>
    <ol>${ajuda.passos.map(passo => `<li>${escHtml(passo)}</li>`).join('')}</ol>
    <p><b>Atalhos:</b> ${ajuda.atalhos.map(a => escHtml(a)).join(' • ')}</p>`).join('');
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Ajuda — NOX AUREA</title>
<link rel="stylesheet" href="/paginas.css">
</head><body class="pagina-ajuda"><h1>Ajuda — NOX AUREA</h1>
<p>Guia rápido por perfil. Dentro do sistema, a ajuda mostra só o seu perfil.</p>
${secoes}
<p class="voltar"><a href="/">Voltar ao sistema</a> • <a href="/conheca">Conheça o NOX AUREA</a></p>
</body></html>`);
});

}
function registrarPaginaConheca(app) {
// ---------------- v3: página pública de vendas /conheca ----------------
// HTML + /conheca.css + /conheca.js (mesma origem), identidade dourado/escuro, mockup do
// lançador em CSS puro e CTA que cria a demonstração um-clique.
app.get('/conheca', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>NOX AUREA — sistema de comandas para bares e casas noturnas</title>
<meta name="description" content="Comandas, lançamento rápido do garçom, caixa, fiado, estoque e relatórios. Teste a demonstração em um clique.">
<link rel="stylesheet" href="/conheca.css"></head><body class="pagina-conheca">
<div class="wrap">
<header>
  <div class="logo">NOX AUREA<small>SISTEMA DE COMANDAS</small></div>
  <nav><a href="/ajuda">Ajuda</a> &nbsp; <a class="btn secundario" href="/">Entrar</a></nav>
</header>
<div class="hero">
  <div>
    <p class="assinatura">— noite dourada —</p>
    <h1>A comanda da noite, <em>sem fila e sem papel perdido.</em></h1>
    <p class="sub">Lançamento do garçom em segundos, caixa que fecha sem confusão, fiado sob controle e o dono enxergando a noite inteira — no celular da equipe, mesmo quando a internet cai.</p>
    <div class="ctas">
      <button class="btn" id="btn-demo" type="button">Testar demonstração</button>
      <a class="btn secundario" href="/">Entrar no sistema</a>
    </div>
    <p class="nota">Demonstração gratuita em um clique, com dados de exemplo, válida por 2 horas. Sem cadastro.</p>
    <p id="erro-demo" role="alert"></p>
  </div>
  <div class="fone" aria-hidden="true">
    <div class="topo"><span>NOX AUREA</span><span>Garçom</span></div>
    <div class="comanda"><b>Comanda #12</b> · Mesa exemplo<br><span class="subtotal-mock">Subtotal R$ 160,00</span></div>
    <div class="abas"><span class="aba ativa">Coquetel Tropical</span><span class="aba">Brasil</span><span class="aba">Sunset</span><span class="aba">Cervejas</span><span class="aba">Doses</span></div>
    <div class="grade">
      <div class="prod">Gin<b>R$ 80,00</b></div><div class="prod">Whisky<b>R$ 80,00</b></div>
      <div class="prod">Caipira<b>R$ 60,00</b></div><div class="prod">Tequila<b>R$ 60,00</b></div>
    </div>
    <div class="barra-fixa">Confirmar lançamento</div>
  </div>
</div>
<section>
  <h2>Feito para <em>cada função da casa</em></h2>
  <p class="lead">Cada perfil enxerga só o que precisa — e o servidor confere a permissão em cada ação.</p>
  <div class="cartoes quatro">
    <div class="cartao"><h3>Garçom</h3><p>Abas por categoria, favoritos, recentes e última mistura lembrada. Desfaz em 30s, repete a rodada num toque e lança até sem internet (a fila envia depois, sem duplicar). Comissão transparente em Minhas Vendas.</p></div>
    <div class="cartao"><h3>Caixa</h3><p>Fecha com pagamento misto, divisão por pessoa e parcial por itens. Cancela e transfere com registro, controla fiado com limite e confere o caixa do turno.</p></div>
    <div class="cartao"><h3>Portaria</h3><p>Abre a comanda de quem entra em segundos e consulta as abertas. Nada além disso — sem acesso a valores e relatórios.</p></div>
    <div class="cartao"><h3>Dono</h3><p>Dashboard da noite e da semana, margem por produto, estoque baixo, comissão da equipe, backup, cardápio público com QR e exportação dos dados.</p></div>
  </div>
</section>
<section>
  <h2>Recursos</h2>
  <ul class="recursos">
    <li>Lançador rápido com favoritos, recentes e repetição de rodada</li>
    <li>Funciona offline: fila no aparelho com envio sem duplicar</li>
    <li>Comissão do garçom calculada sobre o que ele lançou</li>
    <li>Pagamento misto, divisão e parcial por itens</li>
    <li>Clientes e fiado com limite e baixas</li>
    <li>Estoque com entrada, contagem e alerta de mínimo</li>
    <li>Relatórios, margem, CSV e auditoria de ações</li>
    <li>Impressão de recibo e ticket em 80mm</li>
    <li>Cardápio público por link/QR, sem dados internos</li>
    <li>Backup e restauração do próprio bar</li>
    <li>Cada bar isolado: ninguém vê os dados do outro</li>
    <li>Estrutura de NFC-e pronta para credenciar</li>
  </ul>
</section>
<section>
  <div class="preco">
    <h2>Preço de piloto</h2>
    <p class="valor">R$ 79,90–99,90/mês</p>
    <p class="lead lead-centro">Por estabelecimento, para os primeiros bares do piloto. Sem taxa de implantação no piloto e sem fidelidade: exporte seus dados e saia quando quiser.</p>
    <button class="btn" id="btn-demo-2" type="button">Testar demonstração</button>
  </div>
</section>
<section>
  <h2>Perguntas frequentes</h2>
  <details><summary>Preciso instalar alguma coisa?</summary><p>Não. O NOX AUREA roda no navegador do celular da equipe e pode ser adicionado à tela inicial como aplicativo.</p></details>
  <details><summary>E se a internet cair no meio da noite?</summary><p>O garçom continua lançando: os lançamentos ficam numa fila no aparelho e são enviados ao reconectar, sem duplicar item nem baixar estoque duas vezes.</p></details>
  <details><summary>A demonstração mistura com dados reais?</summary><p>Não. A demonstração é um bar separado, com dados de exemplo marcados, que expira em 2 horas e é apagado. Nenhum bar real enxerga a demonstração, e vice-versa.</p></details>
  <details><summary>Como a comissão do garçom é calculada?</summary><p>Sobre os itens que o próprio garçom lançou nas comandas fechadas do mês, sem taxa de serviço e sem desconto — a regra fica visível em Minhas Vendas.</p></details>
  <details><summary>Meus dados ficam presos no sistema?</summary><p>Não. O administrador baixa backup completo e a exportação dos dados do estabelecimento a qualquer momento.</p></details>
</section>
<footer>
  NOX AUREA — sistema de comandas para bares e casas noturnas. ·
  <a href="/ajuda">Ajuda</a> · <a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a> · <a href="/">Entrar</a>
</footer>
</div>
<script src="/conheca.js"></script>
</body></html>`);
});

}
return { ABAS_CARDAPIO, cardapioPublico, resolverCardapio, escHtml, AJUDA, registrarPaginaCardapio, registrarPaginasLegais, registrarPaginaAjuda, registrarPaginaConheca };
};
