// NOX AUREA v3.4.0 — busca de comanda por número/nome/QR.
// Lógica pura (public/busca-comanda.js) + comportamento do servidor
// que a barra usa (GET /api/comandas/:numero): existente abre,
// inexistente 404, outro estabelecimento não vaza, perfil sem
// permissão não abre. Servidor temporário, banco próprio.
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const Busca = require('./public/busca-comanda.js');

let pass = 0, fail = 0;
function check(nome, cond, extra = '') {
  if (cond) { pass++; console.log('PASS ', nome, extra); }
  else { fail++; console.log('FAIL ', nome, extra); }
}
const dormir = (ms) => new Promise(r => setTimeout(r, ms));
function portaLivre() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}

(async () => {
  // ===== 1) Extração do número (digitado ou QR) =====
  check('QR só número: "12" -> 12', Busca.extrairNumeroComanda('12') === 12);
  check('QR com cerquilha: "#12" -> 12', Busca.extrairNumeroComanda('#12') === 12);
  check('QR rótulo: "comanda 12" -> 12', Busca.extrairNumeroComanda('comanda 12') === 12);
  check('QR rótulo com #: "Comanda #7" -> 7', Busca.extrairNumeroComanda('Comanda #7') === 7);
  check('QR URL caminho: ".../comanda/12" -> 12',
    Busca.extrairNumeroComanda('https://nox-aurea.onrender.com/comanda/12') === 12);
  check('QR URL plural: ".../comandas/12" -> 12',
    Busca.extrairNumeroComanda('https://bar.exemplo/comandas/12') === 12);
  check('QR URL query: ".../?comanda=12" -> 12',
    Busca.extrairNumeroComanda('https://bar.exemplo/?comanda=12') === 12);
  check('texto sem número -> null', Busca.extrairNumeroComanda('mesa do João') === null);
  check('vazio -> null', Busca.extrairNumeroComanda('') === null
    && Busca.extrairNumeroComanda(null) === null);
  check('zero não é comanda -> null', Busca.extrairNumeroComanda('0') === null);
  check('números soltos ambíguos não adivinham ("5 12")',
    Busca.extrairNumeroComanda('5 12') === null);

  // ===== 2) Filtro da lista por nome/número =====
  const lista = [
    { numero: 1, tipo: 'CLIENTE', cliente: 'Murilo' },
    { numero: 12, tipo: 'CLIENTE', cliente: 'João' },
    { numero: 23, tipo: 'MESA', cliente: 'Mesa 5' },
  ];
  check('filtro vazio devolve tudo', Busca.filtrarComandas(lista, '').length === 3);
  check('filtro por nome sem acento ("joao" acha João)',
    Busca.filtrarComandas(lista, 'joao').map(c => c.numero).join() === '12');
  check('filtro por nome parcial ("mur")',
    Busca.filtrarComandas(lista, 'mur').map(c => c.numero).join() === '1');
  check('filtro por número é prefixo ("1" acha 1 e 12)',
    Busca.filtrarComandas(lista, '1').map(c => c.numero).join() === '1,12');
  check('filtro sem resultado = lista vazia',
    Busca.filtrarComandas(lista, 'zzz').length === 0);
  check('termoEhNumero distingue número de nome',
    Busca.termoEhNumero('12') && Busca.termoEhNumero('#12') && !Busca.termoEhNumero('João'));

  // ===== 3) Interface: barra presente, sem inline, alvos de toque =====
  const html = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, 'public/app.css'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, 'public/sw.js'), 'utf8');
  check('barra de busca no mapa (campo + Abrir + QR)',
    html.includes('id="busca-comanda"') && html.includes('data-acao="abrirComandaBuscada"')
    && html.includes('data-acao="escanearQrComanda"')
    && html.includes('placeholder="Nº da comanda ou nome"'));
  check('busca-comanda.js carregado antes do app.js',
    html.indexOf('/busca-comanda.js') > -1
    && html.indexOf('/busca-comanda.js') < html.indexOf('/app.js'));
  check('QR nativo: BarcodeDetector + getUserMedia environment, sem biblioteca',
    appJs.includes('BarcodeDetector') && appJs.includes("facingMode: 'environment'")
    && appJs.includes('getTracks().forEach(t => t.stop())'));
  check('CSS da barra: flex sem overflow, alvos >= 44px (--tap 56px)',
    css.includes('.busca-comanda{display:flex') && css.includes('.busca-comanda input{flex:1 1 auto;min-width:0')
    && css.includes('min-height:var(--tap)'));
  check('tempo do card não quebra ("2 min" numa linha)',
    css.includes('.mapa .tempo{font-size:.78rem;color:var(--muted);white-space:nowrap}'));
  check('SW cache v15 com busca-comanda.js na casca',
    sw.includes("const CACHE = 'nox-aurea-v15'") && sw.includes("'/busca-comanda.js'"));
  check('versão 3.4.0 no frontend', html.includes('NOX AUREA v3.4.0'));
  // v3.4.0: erro de câmera específico + tentar de novo + fotografar QR.
  const negada = Busca.mensagemErroCamera('NotAllowedError');
  check('erro NotAllowedError: título de bloqueio + caminho Chrome/Android',
    /bloqueada/.test(negada.titulo)
    && negada.passos.some(p => p.includes('Permissões > Câmera > Permitir'))
    && negada.passos.some(p => p.includes('Configurações do Android')));
  check('erro SecurityError = mesmo caminho de permissão',
    Busca.mensagemErroCamera('SecurityError').titulo === negada.titulo);
  check('erro NotFound/Overconstrained: sem câmera, sugere fotografar',
    /Não achei uma câmera/.test(Busca.mensagemErroCamera('NotFoundError').titulo)
    && Busca.mensagemErroCamera('OverconstrainedError').passos.some(p => p.includes('Fotografar o QR')));
  check('erro NotReadable/Abort: câmera ocupada',
    /ocupada/.test(Busca.mensagemErroCamera('NotReadableError').titulo)
    && Busca.mensagemErroCamera('AbortError').titulo === Busca.mensagemErroCamera('NotReadableError').titulo);
  check('erro desconhecido/ausente: mensagem própria, nunca vazia',
    Busca.mensagemErroCamera('QualquerCoisa').titulo.length > 0
    && Busca.mensagemErroCamera(undefined).passos.length > 0
    && Busca.mensagemErroCamera('QualquerCoisa').titulo !== negada.titulo);
  check('fallback fotografar QR: input capture + detect(bitmap) + revoga URL',
    appJs.includes('capture="environment"') && appJs.includes('createImageBitmap')
    && appJs.includes('detector.detect(fonte)') && appJs.includes('URL.revokeObjectURL(url)')
    && appJs.includes('data-acao-change="fotoQrComanda"'));
  check('estado de erro tem Tentar de novo sem recarregar',
    appJs.includes('>Tentar de novo</button>') && appJs.includes('qrErroModal(info.titulo'));
  check('CSS fotografar: alvo >= --tap, largura total sem overflow',
    css.includes('.qr-foto-rotulo{display:flex') && css.includes('.qr-foto-larga{width:100%')
    && css.includes('min-height:var(--tap)') && css.includes('box-sizing:border-box'));
  // v3.4.0: refinamento visual do leitor (só design, mesma lógica).
  check('botão QR com glifo SVG desenhado, sem emoji de câmera',
    html.includes('class="qr-glifo"') && html.includes('aria-label="Escanear QR code da comanda"')
    && !html.includes('📷') && !appJs.includes('📷'));
  check('leitor imersivo: tela cheia, vídeo cover, moldura 72vw, varredura',
    appJs.includes("classe: 'qr-leitor'") && appJs.includes('qr-moldura')
    && appJs.includes('Aponte para o QR da comanda')
    && css.includes('#modal.qr-leitor{width:100%') && css.includes('height:100dvh')
    && css.includes('.qr-video{position:absolute;inset:0') && css.includes('object-fit:cover')
    && css.includes('width:min(72vw,56dvh,340px)') && css.includes('@keyframes qr-varrer'));
  check('ações do leitor em pílulas de vidro com alvo >= --tap e safe-area',
    css.includes('.qr-pilula{flex:1 1 0') && css.includes('backdrop-filter:blur(14px)')
    && css.includes('env(safe-area-inset-bottom)') && appJs.includes("qrBotaoFoto('qr-pilula')"));
  check('erro do QR no mesmo padrão + reduced-motion respeitado',
    appJs.includes("classe: 'qr-erro'") && css.includes('.qr-erro-icone{')
    && css.includes('@media (prefers-reduced-motion:reduce)')
    && css.includes('.qr-varredura{animation:none')); 

  // ===== 4) Servidor: abrir por número respeita tenant e perfil =====
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nox-busca-'));
  const porta = await portaLivre();
  const base = `http://127.0.0.1:${porta}`;
  const SUPER = 'super-busca-teste-123456';
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(porta), DB_PATH: path.join(dir, 'busca.db'), SUPER_ADMIN_TOKEN: SUPER },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    for (let i = 0; i < 75; i++) {
      try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch { /* subindo */ }
      await dormir(200);
    }
    const req = async (rota, token, corpo, metodo, headers = {}) => {
      const r = await fetch(base + rota, {
        method: metodo || (corpo ? 'POST' : 'GET'),
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
      let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
      return { status: r.status, j };
    };
    const login = async (u, s) => (await req('/api/login', null, { login: u, senha: s })).j.token;

    const health = await req('/api/health', null, null, 'GET');
    check('health v3.4.0', health.j.versao === '3.4.0', JSON.stringify(health.j));

    const homeResp = await fetch(base + '/');
    const pp = homeResp.headers.get('permissions-policy') || '';
    check('Permissions-Policy libera câmera só p/ a própria página (camera=(self))',
      pp.includes('camera=(self)') && !pp.includes('camera=()'), pp);

    await req('/api/setup', null, {
      nomeBar: 'Bar Busca A', nome: 'Admin A', login: 'adminba', senha: 'adminba123',
      usuariosPadrao: [
        { perfil: 'PORTARIA', nome: 'Portaria A', login: 'portariaba', senha: 'portaria123' },
        { perfil: 'GARCOM', nome: 'Garçom A', login: 'garcomba', senha: 'garcom123' },
      ],
      cardapioInicial: 'padrao', aceiteTermos: true,
    });
    const adminA = await login('adminba', 'adminba123');
    const portariaA = await login('portariaba', 'portaria123');
    const garcomA = await login('garcomba', 'garcom123');

    const aberta = (await req('/api/comandas', portariaA, { tipo: 'CLIENTE', cliente: 'João Busca' })).j;
    const achada = await req('/api/comandas/' + aberta.numero, garcomA, null, 'GET');
    check('abrir por número existente (garçom consulta aberta)',
      achada.status === 200 && achada.j.numero === aberta.numero
      && achada.j.cliente === 'João Busca');

    const inexistente = await req('/api/comandas/999999', adminA, null, 'GET');
    check('número inexistente -> 404 com mensagem clara',
      inexistente.status === 404 && /não encontrada/.test(inexistente.j.erro));

    // Outro estabelecimento: comanda do Bar B não existe para o Bar A.
    await req('/api/super/estabelecimentos', null, {
      nome: 'Bar Busca B', adminNome: 'Admin B', adminLogin: 'adminbb',
      adminSenha: 'adminbb123', trialDias: 14, aceiteTermos: true,
    }, 'POST', { 'x-super-admin-token': SUPER });
    const adminB = await login('adminbb', 'adminbb123');
    const comandaB = (await req('/api/comandas', adminB, { tipo: 'CLIENTE', cliente: 'Segredo B' })).j;
    const vazamento = await req('/api/comandas/' + comandaB.numero, adminA, null, 'GET');
    check('comanda de outro estabelecimento -> 404, sem vazar dados',
      vazamento.status === 404 && !JSON.stringify(vazamento.j).includes('Segredo B'));

    // Perfil sem permissão: portaria não consulta fechada; garçom não
    // consulta fechada que não é dele.
    const fechada = (await req('/api/comandas', adminA, { tipo: 'CLIENTE', cliente: 'Fecha Já' })).j;
    const fecha = await req('/api/comandas/' + fechada.numero + '/fechar', adminA,
      { formaPagamento: 'PIX', descontoCentavos: 0, taxaServico: false });
    check('fechamento p/ o cenário de permissão', fecha.status === 200, 'status=' + fecha.status);
    const portariaFechada = await req('/api/comandas/' + fechada.numero, portariaA, null, 'GET');
    check('portaria buscando fechada por número -> 403',
      portariaFechada.status === 403);
    const garcomFechada = await req('/api/comandas/' + fechada.numero, garcomA, null, 'GET');
    check('garçom buscando fechada alheia por número -> 403',
      garcomFechada.status === 403);
    const adminFechada = await req('/api/comandas/' + fechada.numero, adminA, null, 'GET');
    check('admin consulta a fechada por número (200)',
      adminFechada.status === 200 && adminFechada.j.status === 'FECHADA');
  } finally {
    proc.kill();
  }

  console.log(`\nTOTAL test-busca-comanda: ${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
