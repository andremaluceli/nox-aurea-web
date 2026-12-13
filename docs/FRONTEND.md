# NOX AUREA — Estrutura do frontend (pós-elevação sênior)

> Nota da fase frontend: o que mudou na estrutura, sem mudar
> comportamento nem visual ("noite dourada", abas diretas do garçom,
> barra fixa inteira em 320–430px, offline/fila, PWA). O material de
> estudo comentado (`estudo/`) foi regenerado na v3.2.0 para a nova
> estrutura (servidor modular + frontend externo).

## Antes → depois

| Antes | Depois |
|---|---|
| `public/index.html` monolito (~224 KB): CSS + HTML + 2 blocos JS inline, 159 handlers inline (`onclick` etc.), 90 atributos `style=` | `public/index.html` é só a **casca** (~10 KB): HTML estático + referências externas |
| Páginas do backend (`src/paginas.js`) com `<style>`/`<script>`/`style=` inline | CSS/JS externos em `public/`; templates só com classes |
| CSP com `'unsafe-inline'` em `script-src` e `style-src` | CSP fechada: `script-src 'self'; style-src 'self';` (sem `unsafe-inline`/`unsafe-eval`) |
| Service worker cache `nox-aurea-v10`, casca sem CSS/JS do app | Cache versionado (v3.2.0: `nox-aurea-v12`), precache inclui `app.css`, `app.js`, `tema.js`, `paginas.css`, `conheca.css`, `conheca.js` |

## Arquivos

- `public/index.html` — casca do app. No `<head>`: `/tema.js`
  (bloqueante, antes do CSS, para aplicar tema/fonte sem flash — mesmo
  papel e mesma ordem do script inline que ele substitui) e
  `/app.css`. No fim do `<body>`: `/fila-offline.js` e depois
  `/app.js`, na mesma ordem de antes.
- `public/tema.js` — tema claro/escuro + escala de fonte do aparelho.
- `public/app.css` — design system "noite dourada" (regras idênticas
  às do `<style>` inline) + seção final de **utilitários `u-*`** que
  reproduzem cada `style="..."` que existia (com `!important` para
  preservar a força que o atributo inline tinha na cascata).
- `public/app.js` — todo o JS do app (os dois blocos inline, na mesma
  ordem; script clássico, sem bundler/framework/módulos, para a
  PWA/offline continuar simples). No fim, antes de `boot()`, fica o
  bloco de **ações por delegação** (abaixo).
- `public/fila-offline.js` — lógica pura da fila offline (intacta).
- `public/paginas.css` — CSS de `/cardapio`, `/termos`,
  `/privacidade`, `/ajuda` e cardápio indisponível, escopado por
  `<body class="pagina-...">`, declarações idênticas às inline.
- `public/conheca.css` / `public/conheca.js` — CSS e botão de
  demonstração da página de vendas `/conheca`, extraídos sem mudar
  regras/comportamento.
- `public/sw.js` — rede primeiro + cache versionado `nox-aurea-v12` (v3.2.0);
  API nunca entra no cache (como antes).

## Eventos sem handler inline (delegação)

CSP sem `'unsafe-inline'` proíbe `onclick=`/`onchange=`/... no HTML.
Cada elemento declara a ação e os argumentos em `data-*`:

```html
<button data-acao="verComanda" data-num="12">…</button>
<input data-acao-input="buscaProduto" data-num="12">
<button data-acao="comGuard" data-fn="fechar" data-num="12">Fechar</button>
```

- Clique usa `data-acao`; os demais eventos, `data-acao-<evento>`
  (`change`, `input`, `keydown`, `pointerdown`, `pointerup`,
  `pointercancel`, `contextmenu`).
- O nome de cada `data-<parâmetro>` é o nome do parâmetro da função
  (`data-num`, `data-id`, `data-qtd-max`); número/booleano são
  convertidos no adaptador, argumento ausente vira `undefined` e o
  padrão do parâmetro continua valendo.
- Um listener por tipo de evento no `document` resolve a ação no
  registro explícito `ACOES` no fim do `app.js` (sem `eval`, sem
  procurar função pelo nome no `window`). Template novo já nasce
  funcionando, sem religar listener a cada render.
- `comGuard` (anti duplo-toque) continua o mesmo: `data-fn` nomeia a
  ação protegida e a chave de deduplicação segue sendo o nome dela.
- `pointerleave` não borbulha: o equivalente por delegação é
  `pointerout` com `relatedTarget` fora do elemento (toque longo do
  lançador).
- Estilo dinâmico (largura das barras do dashboard) vai em
  `data-largura-pct` e é aplicado via CSSOM (`el.style.width`), que a
  CSP permite; atributo `style=` é que é bloqueado.

## CSP final (server.js)

```
default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data: blob:; font-src 'self' data:;
connect-src 'self'; worker-src 'self'; manifest-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self';
frame-ancestors 'none'
```

## Verificação

- `test-seguranca.js`: CSP sem `unsafe-inline`/`unsafe-eval` em todas
  as superfícies + HTML servido (`/`, `/conheca`, `/cardapio`,
  `/ajuda`, `/termos`, `/privacidade`) sem `<style>`, script sem
  `src`, handler inline ou `style=`.
- `test-layout.js`: casca só com referências externas (ordem
  tema→CSS e fila→app), zero inline no frontend, toda
  `data-acao`/`data-fn` usada existe em `ACOES`, toda classe `u-*`
  usada está definida, e o modelo aritmético 320/360/390/430px de
  antes (barra fixa, toast, modal, atalho, chip).
- **Sem navegador real neste ambiente**: a verificação é auditoria
  estática/aritmética + harness DOM mínimo da delegação. Só o celular
  valida de verdade: toque longo/vibração, voz, teclado aberto,
  instalação da PWA, modo avião/fila, impressão e o visual final em
  320–430px.
