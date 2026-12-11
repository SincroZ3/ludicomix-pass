/* Aspetto del portale: automatico (segue il telefono / computer), scuro, chiaro.
   La scelta resta salvata sul dispositivo. Il tema viene applicato anche da uno
   script nell'intestazione (prima del disegno della pagina) per evitare lampi chiari. */
(function () {
  var KEY = 'ludi-theme', ORDER = ['auto', 'dark', 'light'];
  var LABEL = { auto: 'Automatico', dark: 'Scuro', light: 'Chiaro' };
  var DESC = {
    auto: 'Segue l\'impostazione del dispositivo. Tocca per passare al tema scuro.',
    dark: 'Tema scuro attivo. Tocca per passare al tema chiaro.',
    light: 'Tema chiaro attivo. Tocca per tornare all\'automatico.'
  };
  var ICON = {
    auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>',
    dark: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
  };
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function pref() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) {}
    return ORDER.indexOf(v) >= 0 ? v : 'auto';
  }
  function resolved(p) { return p === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : p; }
  function apply() {
    var p = pref(), t = resolved(p);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-theme-pref', p);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#1c1c1e' : '#6b3fa0');
    paint(p);
  }
  function paint(p) {
    var nodes = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var svg = n.querySelector('svg');
      if (svg) svg.innerHTML = ICON[p];
      var title = n.querySelector('.tip-title'), desc = n.querySelector('.tip-desc');
      if (title) title.textContent = 'Aspetto: ' + LABEL[p];
      if (desc) desc.textContent = DESC[p];
      var lab = n.querySelector('.hdr-fan-label');
      if (lab) lab.textContent = 'Aspetto: ' + LABEL[p];
      n.setAttribute('aria-label', 'Aspetto: ' + LABEL[p] + '. Cambia.');
    }
  }
  function next() {
    var p = ORDER[(ORDER.indexOf(pref()) + 1) % ORDER.length];
    try { localStorage.setItem(KEY, p); } catch (e) {}
    apply();
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (!b) return;
    e.preventDefault();
    next();
  });
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
  }
  // La stampa resta sempre in tema chiaro
  var held = null;
  window.addEventListener('beforeprint', function () {
    held = document.documentElement.getAttribute('data-theme');
    document.documentElement.setAttribute('data-theme', 'light');
  });
  window.addEventListener('afterprint', function () {
    if (held) document.documentElement.setAttribute('data-theme', held);
    held = null;
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
