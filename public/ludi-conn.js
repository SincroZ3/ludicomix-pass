/* Indicatore di connessione del portale (Online / Offline) per tutte le sezioni.
   Ludosteria ha già il suo indicatore con coda offline, quindi qui non compare. */
(function () {
  if (location.pathname.indexOf('/ludosteria') === 0) return;
  var online = true, timer = null, hideTimer = null;

  var css = document.createElement('style');
  css.textContent =
    '#ludi-conn{position:fixed;left:14px;bottom:14px;z-index:9970;display:flex;align-items:center;gap:8px;' +
    'max-width:calc(100vw - 96px);padding:7px 14px;border-radius:999px;font:700 .8rem/1.25 var(--ui-font,system-ui,sans-serif);' +
    'background:#e3f4e8;color:#1f6b3a;box-shadow:0 4px 14px rgba(40,20,70,.18);transition:opacity .4s,padding .3s;pointer-events:none}' +
    '#ludi-conn i{width:10px;height:10px;border-radius:50%;background:currentColor;flex:none}' +
    '#ludi-conn.off{background:#fbe1de;color:#a52a1f;pointer-events:auto}' +
    '#ludi-conn.quiet{opacity:.55;padding:7px}' +
    '#ludi-conn.quiet span{display:none}' +
    '#ludi-conn.shake{animation:ludi-conn-shake .4s}' +
    '@keyframes ludi-conn-shake{25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}' +
    '@media print{#ludi-conn{display:none}}';
  document.head.appendChild(css);

  var pill = document.createElement('div');
  pill.id = 'ludi-conn';
  pill.setAttribute('role', 'status');
  pill.setAttribute('aria-live', 'polite');
  pill.innerHTML = '<i></i><span></span>';
  var label = pill.querySelector('span');

  function render() {
    clearTimeout(hideTimer);
    pill.classList.toggle('off', !online);
    pill.classList.remove('quiet');
    label.textContent = online
      ? 'Online'
      : 'Offline: le modifiche non vengono salvate finché non torna la rete';
    if (online) hideTimer = setTimeout(function () { pill.classList.add('quiet'); }, 3500);
  }
  function set(value) {
    if (value === online) return;
    online = value;
    render();
  }

  function check() {
    if (!navigator.onLine) { set(false); return; }
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 5000);
    fetch('/api/ping?_=' + Date.now(), { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(to); set(r.ok); })
      .catch(function () { clearTimeout(to); set(false); });
  }

  // Senza rete un invio di modulo mostrerebbe la pagina di errore del browser e i dati scritti andrebbero persi.
  document.addEventListener('submit', function (event) {
    if (online) return;
    event.preventDefault();
    pill.classList.remove('shake');
    void pill.offsetWidth;
    pill.classList.add('shake');
    check();
    alert('Sei offline: il salvataggio non è possibile adesso. Non chiudere la pagina, i dati inseriti restano qui. Riprova quando l\'indicatore torna su Online.');
  }, true);

  function start() {
    document.body.appendChild(pill);
    render();
    window.addEventListener('online', check);
    window.addEventListener('offline', function () { set(false); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
    timer = setInterval(check, 15000);
    check();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
