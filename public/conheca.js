// public/conheca.js — botão "Testar demonstração" da página /conheca,
// extraído do <script> inline de src/paginas.js sem mudar comportamento
// (CSP sem 'unsafe-inline'). Carrega no fim do <body>, como antes.
(function () {
  var erro = document.getElementById('erro-demo');
  function testar(botao) {
    botao.disabled = true;
    var texto = botao.textContent;
    botao.textContent = 'Criando demonstração...';
    erro.textContent = '';
    fetch('/api/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) {
        if (!r.ok || !r.j.token) throw new Error(r.j.erro || 'Não foi possível criar a demonstração.');
        localStorage.setItem('nox-token', r.j.token);
        localStorage.setItem('nox-demo', JSON.stringify({ slug: r.j.demo.slug, expiraEm: r.j.demo.expiraEm }));
        try {
          var estado = JSON.parse(localStorage.getItem('nox-estado') || '{}');
          estado.eu = r.j.usuario;
          localStorage.setItem('nox-estado', JSON.stringify(estado));
        } catch (e) { /* estado local é só cache; o token basta */ }
        window.location.href = '/';
      })
      .catch(function (e) {
        botao.disabled = false;
        botao.textContent = texto;
        erro.textContent = e.message || 'Não foi possível criar a demonstração. Tente de novo.';
      });
  }
  ['btn-demo', 'btn-demo-2'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.addEventListener('click', function () { testar(b); });
  });
})();
