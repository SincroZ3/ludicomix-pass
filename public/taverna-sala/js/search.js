// Taverna 3D — ricerca delle sessioni dalla vista 3D (lente nella barra strumenti, flottante su telefono).
// Modulo indipendente: legge le sessioni dalle stesse API della sala, poi imposta giorno e fascia
// e tocca l'etichetta del tavolo, così la sala apre il pannello come se si fosse scelto il tavolo a mano.
import { api } from './api.js';

const STAFF = document.body.dataset.mode === 'staff';
const $ = s => document.querySelector(s);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDay = d => { const p = d.split('-').map(Number); return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(p[0], p[1] - 1, p[2])); };
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

const CSS = `
#t-search svg{width:22px;height:22px}
body.view-list #t-search{display:none}
@media (max-width:760px){
  #t-search{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));width:54px;min-height:54px;border-radius:50%;background:var(--gold);color:#2a1808;border:2px solid #f0d27a;box-shadow:0 6px 18px rgba(0,0,0,.55);z-index:6}
  .stage:has(#panel:not([hidden])) #t-search{display:none}
}
#search-dialog{width:min(560px,calc(100% - 20px))}
#search-dialog form{margin-top:.5rem}
.s-count{font-size:.8rem;color:var(--soft);min-height:1.2em}
.s-results{list-style:none;display:grid;gap:8px;margin-top:8px}
.s-results button{width:100%;text-align:left;border-radius:14px;padding:10px 12px;min-height:0;background:#fff8e6;color:var(--ink);border:1px solid var(--line);border-left:6px solid var(--tone,var(--moss));display:grid;gap:2px;font-weight:400}
.s-results button:hover,.s-results button:focus-visible{background:#fffaf0;border-color:var(--gold);border-left-color:var(--tone,var(--moss))}
.s-results .s-t{font:700 1rem var(--serif);color:var(--wood-d)}
.s-results .s-sys{font-weight:800;color:var(--ember)}
.s-results .s-m{font-size:.84rem;color:var(--soft)}
.s-results .s-f{font-size:.84rem;font-weight:700}
.s-results .tone-free{--tone:var(--moss)}.s-results .tone-full{--tone:var(--ember)}.s-results .tone-live{--tone:#e0a020}.s-results .tone-done{--tone:#8a8378}
.s-empty{text-align:center;color:var(--soft);padding:1rem 0}
`;

let data = null, loading = null;
async function load() {
  if (loading) return loading;
  loading = (STAFF ? api.staffScene() : api.publicScene()).then(d => { data = d; }).finally(() => { loading = null; });
  return loading;
}

function matches(s, q) {
  if (!q) return true;
  const hay = [s.system, s.title, s.master, s.notes, s.tableName, s.slotLabel].join(' ').toLowerCase();
  return q.split(/\s+/).every(t => hay.includes(t));
}

function init() {
  const tools = $('.tools');
  if (!tools || $('#t-search')) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);

  const b = el('button'); b.type = 'button'; b.id = 't-search'; b.title = 'Cerca una sessione'; b.setAttribute('aria-label', 'Cerca una sessione'); b.setAttribute('aria-haspopup', 'dialog');
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="m15.2 15.2 5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  tools.prepend(b);

  const dlg = el('dialog'); dlg.id = 'search-dialog'; dlg.setAttribute('aria-labelledby', 'search-title');
  dlg.innerHTML = '<div class="dlg-head"><h2 id="search-title">Cerca una sessione</h2><button type="button" class="icon-btn" id="search-x" aria-label="Chiudi"><svg><use href="#i-close"/></svg></button></div>'
    + '<form role="search" onsubmit="return false"><label>Cerca<input type="search" id="s-q" placeholder="Gioco, titolo, master, tavolo…" maxlength="80" autocomplete="off"></label></form>'
    + '<div class="s-count" id="s-count" role="status"></div><ul class="s-results" id="s-results"></ul>';
  document.body.append(dlg);
  const q = $('#s-q'), count = $('#s-count'), list = $('#s-results');

  function toneOf(s) { return s.status === 'in_corso' ? 'live' : s.status === 'conclusa' ? 'done' : s.free ? 'free' : 'full'; }
  function freeText(s) {
    if (s.status === 'in_corso') return 'Partita in corso';
    if (s.status === 'conclusa') return 'Partita conclusa';
    if (STAFF) return (s.seats - s.free) + ' su ' + s.seats + ' iscritti';
    return s.free ? s.free + (s.free === 1 ? ' posto libero' : ' posti liberi') + ' su ' + s.seats : 'Tavolo al completo';
  }

  function go(s) {
    dlg.close();
    const d = $('#f-day'), f = $('#f-slot');
    const has = (sel, v) => [...sel.options].some(o => o.value === v);
    if (has(d, s.day)) { d.value = s.day; d.dispatchEvent(new Event('change')); }
    if (has(f, s.slotId)) { f.value = s.slotId; f.dispatchEvent(new Event('change')); }
    setTimeout(() => { const lab = document.querySelector('.tlabel[data-id="' + CSS_ESC(s.tableId) + '"]'); if (lab) lab.click(); }, 80);
  }
  const CSS_ESC = v => (window.CSS && CSS.escape) ? CSS.escape(v) : String(v).replace(/[^\w-]/g, '\\$&');

  function paint() {
    list.replaceChildren();
    if (!data) return;
    const onMap = new Set((data.tables || []).map(t => t.id));
    const all = data.sessions.filter(s => onMap.has(s.tableId) && (STAFF ? true : s.status !== 'conclusa'))
      .sort((a, c) => (a.day + a.start + a.tableName.padStart(12, '0')).localeCompare(c.day + c.start + c.tableName.padStart(12, '0'), 'it', { numeric: true }));
    const term = q.value.trim().toLowerCase();
    const shown = all.filter(s => matches(s, term));
    count.textContent = shown.length + (shown.length === 1 ? ' sessione' : ' sessioni') + (term ? ' su ' + all.length : '');
    if (!shown.length) { list.append(el('li', 's-empty', all.length ? 'Nessuna sessione corrisponde alla ricerca.' : 'Al momento non ci sono sessioni in programma.')); return; }
    shown.slice(0, 60).forEach(s => {
      const li = el('li'), btn = el('button', 'tone-' + toneOf(s)); btn.type = 'button';
      btn.append(el('span', 's-t', s.tableName + ' \u00b7 ' + s.system));
      if (s.title) btn.append(el('span', '', s.title));
      btn.append(el('span', 's-m', 'Master: ' + s.master + ' \u00b7 ' + cap(fmtDay(s.day)) + ', ' + s.slotLabel + ' (' + s.start + '\u2013' + s.end + ')'));
      btn.append(el('span', 's-f', freeText(s)));
      btn.addEventListener('click', () => go(s));
      li.append(btn); list.append(li);
    });
    if (shown.length > 60) list.append(el('li', 's-empty', 'Mostrate le prime 60: restringi la ricerca.'));
  }

  b.addEventListener('click', async () => {
    q.value = ''; count.textContent = 'Carico le sessioni\u2026'; list.replaceChildren();
    dlg.showModal(); q.focus();
    try { await load(); paint(); } catch (e) { count.textContent = e && e.expected ? e.message : 'Impossibile caricare le sessioni. Riprova.'; }
  });
  q.addEventListener('input', paint);
  $('#search-x').addEventListener('click', () => dlg.close());
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
