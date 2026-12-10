// Demonstração pública: dados fictícios, guardados só neste aparelho.
// Nada aqui fala com o banco real. As chaves do aparelho ganham o prefixo "demo-publica:"
// para nunca se misturarem com o sistema de verdade aberto no mesmo navegador.
window.CONFIG = { demo: true };
(function () {
  var real = window.localStorage, P = 'demo-publica:';
  var falso = {
    getItem: function (k) { return real.getItem(P + k); },
    setItem: function (k, v) { real.setItem(P + k, String(v)); },
    removeItem: function (k) { real.removeItem(P + k); },
    clear: function () { Object.keys(real).forEach(function (k) { if (k.indexOf(P) === 0) real.removeItem(k); }); },
    key: function (i) { return Object.keys(real).filter(function (k) { return k.indexOf(P) === 0; }).map(function (k) { return k.slice(P.length); })[i] || null; },
    get length() { return Object.keys(real).filter(function (k) { return k.indexOf(P) === 0; }).length; }
  };
  Object.defineProperty(window, 'localStorage', { value: falso, configurable: true });
  document.title = 'DEMONSTRAÇÃO · ' + document.title;
})();
