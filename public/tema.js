// public/tema.js — tema + tamanho de fonte ANTES do CSS pintar (sem flash).
// Carregado de forma bloqueante no <head>, antes do /app.css, exatamente
// como o script inline que ele substitui (CSP sem 'unsafe-inline').
// Tema + tamanho de fonte ANTES do CSS pintar (sem flash): escuro é o
// padrão da casa noturna; claro e fonte são escolha do aparelho.
(function(){try{
  var t=localStorage.getItem('nox-tema'); if(t==='claro')document.documentElement.dataset.theme='light';
  var f=parseFloat(localStorage.getItem('nox-fonte')||'1'); if(f>=0.9&&f<=1.25)document.documentElement.style.setProperty('--escala',f);
}catch(e){}})();
