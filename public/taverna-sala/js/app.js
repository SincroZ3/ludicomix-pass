// Taverna 3D — interfaccia: selettori, pannello della sessione, iscrizione, avatar, elenco.
import { api } from './api.js';
import * as store from './store.js';
import { FireSound } from './audio.js';

const $ = s => document.querySelector(s);
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
function btn(cls, text, fn) { const b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
const fmtDay = d => { const p = d.split('-').map(Number); return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(p[0], p[1] - 1, p[2])); };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const posti = n => n + (n === 1 ? ' posto libero' : ' posti liberi');
const hours = t => { const p = t.split(':').map(Number); return p[0] + p[1] / 60; };
const phone = window.matchMedia('(max-width: 760px)');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const S = {
  mode: document.body.dataset.mode === 'staff' ? 'staff' : 'public', view: '3d', day: '', slotId: '', data: null, selected: null,
  mine: store.load(store.KEYS.mine, []), avatar: store.load(store.KEYS.avatar, null), avatarSaved: false,
  scene: null, mods: null, preview: null, current: null, joined: null, busy: false,
};
if (!Array.isArray(S.mine)) S.mine = [];
const sound = new FireSound();

// ── avvisi ───────────────────────────────────────────────────────────────────
function toast(msg, action, ms = 5200) {
  const t = el('div', 'toast'); t.append(el('span', '', msg));
  if (action) t.append(btn('', action.label, () => { t.remove(); action.fn(); }));
  $('#toasts').append(t); setTimeout(() => t.remove(), ms);
}
function oops(e) { if (!e || !e.expected) console.error(e); toast(e && e.expected ? e.message : 'Qualcosa non ha funzionato. Riprova.'); }
// pulsante con conferma in due passi (niente finestre di sistema)
function confirmBtn(cls, label, question, yes, fn) {
  const box = el('span', 'row-btns');
  const reset = () => box.replaceChildren(btn(cls, label, () => { const y = btn('small', yes, async () => { y.disabled = true; await fn(); }); box.replaceChildren(el('span', 'note', question), y, btn('secondary small', 'No', reset)); y.focus(); }));
  reset(); return box;
}

// ── dati ─────────────────────────────────────────────────────────────────────
const mineOf = s => S.mine.find(m => m.sessionId === s.id);
const slotOf = id => S.data.slots.find(x => x.id === id);
const sessionAt = tableId => S.data.sessions.find(s => s.tableId === tableId && s.day === S.day && s.slotId === S.slotId);
const TONE = { free: 'Posti liberi', full: 'Completo', live: 'Partita in corso', done: 'Partita conclusa', mine: 'Sei iscritto', none: 'Nessuna partita' };
function toneOf(s) {
  if (!s) return 'none';
  if (s.status === 'in_corso') return 'live';
  if (s.status === 'conclusa') return 'done';
  if (S.mode === 'public' && mineOf(s)) return 'mine';
  return s.free ? 'free' : 'full';
}
function labelOf(table, s) {
  const tone = toneOf(s);
  if (!s) return { title: table.name, sub: TONE.none, short: '', tone, dim: true, aria: table.name + ': nessuna partita in questa fascia' };
  const taken = s.seats - s.free;
  let sub = TONE[tone], short = { live: 'In gioco', done: 'Finita', mine: 'Tu', full: 'Completo' }[tone];
  if (tone === 'free') { sub = posti(s.free); short = s.free + (s.free === 1 ? ' posto' : ' posti'); }
  if (S.mode === 'staff' && (tone === 'free' || tone === 'full')) { sub = taken + ' su ' + s.seats + ' iscritti'; short = taken + '/' + s.seats; }
  return { title: s.system, sub, short, tone, dim: tone === 'done', aria: table.name + ': ' + s.system + ', ' + sub };
}

async function refresh(opts = {}) {
  const d = S.mode === 'staff' ? await api.staffScene() : await api.publicScene();
  S.data = d;
  // dimentica le iscrizioni che non esistono più (annullate, o tolte dallo staff)
  const keep = S.mine.filter(m => { const s = d.sessions.find(x => x.id === m.sessionId); return s && s.occupants.some(o => o.k === m.k); });
  if (keep.length !== S.mine.length) { S.mine = keep; store.save(store.KEYS.mine, keep); }
  fillSelectors(); render(opts);
}

function fillSelectors() {
  const d = S.data, days = [...new Set(d.sessions.map(s => s.day))].sort(), slots = d.slots.slice().sort((a, b) => a.start.localeCompare(b.start));
  const all = S.view === 'list';
  if (!days.includes(S.day)) S.day = all && S.day === '' && S.touched ? '' : (days.includes(d.now && d.now.day) ? d.now.day : days[0] || '');
  if (!slots.some(x => x.id === S.slotId)) {
    const nowSlot = d.now && S.day === d.now.day && slots.find(x => x.start <= d.now.time && d.now.time < x.end);
    S.slotId = all && S.slotId === '' && S.touched ? '' : (nowSlot || slots[0] || { id: '' }).id;
  }
  const fill = (sel, items, allLabel, val) => { sel.replaceChildren(); if (all) sel.append(new Option(allLabel, '')); items.forEach(it => sel.append(new Option(it[1], it[0]))); sel.value = val; };
  fill($('#f-day'), days.map(x => [x, cap(fmtDay(x))]), 'Tutti i giorni', S.day);
  fill($('#f-slot'), slots.map(x => [x.id, x.label + ' \u00b7 ' + x.start + '\u2013' + x.end]), 'Tutte le fasce', S.slotId);
}

function render(opts = {}) {
  if (S.view === '3d') applyScene(opts); else renderList();
  renderPanel();
}

// ── sala 3D ──────────────────────────────────────────────────────────────────
function applyScene({ animate = false } = {}) {
  if (!S.scene || !S.data) return;
  const d = S.data;
  S.scene.setLayout(d.grid, d.tables);
  const map = new Map();
  d.tables.forEach(t => {
    const s = sessionAt(t.id), mine = s && S.mode === 'public' ? mineOf(s) : null;
    map.set(t.id, {
      session: s ? { id: s.id, status: s.status, seats: s.seats, master: s.masterAvatar, occupants: s.occupants.map(o => ({ k: o.k, a: o.a, me: !!(mine && mine.k === o.k) })) } : null,
      label: labelOf(t, s),
    });
  });
  S.scene.setData(map, { animate });
  const slot = slotOf(S.slotId); if (slot) S.scene.setDaylight((hours(slot.start) + hours(slot.end)) / 2);
  S.scene.setSelected(S.selected);
  $('#loading').hidden = true;
}

function select(id, focus = true) {
  const was = S.selected; S.selected = id;
  renderPanel();
  if (S.scene) {
    S.scene.setSelected(id);
    if (id && focus && S.view === '3d') S.scene.focusTable(id, phone.matches ? 7.5 : 8.5);
    else if (!id && was && S.scene.autoView) S.scene.resetView();
  }
}

// ── pannello della sessione ──────────────────────────────────────────────────
let panelDlg = null;
function panelHost() {
  if (S.view === '3d') return $('#panel');
  if (!panelDlg) { panelDlg = el('dialog'); panelDlg.id = 'panel-dialog'; panelDlg.append(el('div', 'panel in-dialog')); document.body.append(panelDlg); panelDlg.addEventListener('close', () => { if (S.selected) select(null); }); }
  return panelDlg.firstChild;
}
function renderPanel() {
  const side = $('#panel'), t = S.data && S.selected ? S.data.tables.find(x => x.id === S.selected) : null;
  if (!t) { side.hidden = true; side.replaceChildren(); if (panelDlg && panelDlg.open) panelDlg.close(); return; }
  const host = panelHost(), s = sessionAt(t.id), slot = slotOf(S.slotId), tone = toneOf(s), staff = S.mode === 'staff';
  const keepScroll = host.scrollTop;
  host.replaceChildren();
  const head = el('div', 'p-head'), hd = el('div');
  hd.append(el('h2', '', t.name), el('div', 'where', cap(fmtDay(S.day)) + ' \u00b7 ' + (slot ? slot.label + ' (' + slot.start + '\u2013' + slot.end + ')' : '')));
  const x = btn('icon-btn', '', () => select(null)); x.setAttribute('aria-label', 'Chiudi'); x.innerHTML = '<svg><use href="#i-close"/></svg>';
  head.append(hd, x); host.append(head);
  const chip = el('span', 'chip tone-' + tone, TONE[tone]); host.append(chip);

  if (s) {
    const facts = el('div', 'facts');
    facts.append(el('div', 'sys', s.system));
    if (s.title) facts.append(el('div', 'ttl', s.title));
    facts.append(el('div', '', 'Master: ' + s.master));
    if (s.minAge) facts.append(el('div', 'age', 'Dai ' + s.minAge + ' anni'));
    if (s.notes) facts.append(el('small', '', s.notes));
    host.append(facts);
    const mine = !staff && mineOf(s);
    if (s.status !== 'conclusa') {
      const meter = el('div', 'meter'), dots = el('div', 'dots'); dots.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < s.seats; i++) { const o = s.occupants[i]; dots.append(el('i', o ? (mine && mine.k === o.k ? 'on me' : 'on') : '')); }
      meter.append(dots, el('b', '', s.status === 'in_corso' ? (s.seats - s.free) + ' giocatori al tavolo' : s.free ? posti(s.free) + ' su ' + s.seats : 'Tavolo al completo'));
      host.append(meter);
    }
    if (staff) staffBlock(host, s);
    else if (mine) {
      const box = el('div', 'mine-box');
      box.append(el('b', '', 'Sei iscritto a questo tavolo'), el('span', 'note', (S.scene ? 'La figurina con il segnalino dorato sei tu. ' : '') + 'Se non puoi venire, libera il posto.'));
      const row = el('div', 'row-btns');
      if (S.mods) row.append(btn('secondary small', 'Cambia avatar', openAvatar));
      row.append(confirmBtn('danger small', 'Annulla iscrizione', 'Liberi il posto?', 'S\u00ec, annulla', async () => {
        try { await api.cancel({ token: mine.token }); S.mine = S.mine.filter(m => m !== mine); store.save(store.KEYS.mine, S.mine); await refresh({ animate: true }); toast('Iscrizione annullata: il posto \u00e8 di nuovo libero.'); } catch (e) { oops(e); await refresh(); }
      }));
      box.append(row); host.append(box);
    } else if (s.status === 'programmata') {
      const b = btn('', s.free ? 'Iscriviti' : 'Completo', () => openJoin(s)); b.disabled = !s.free; host.append(b);
      host.append(el('p', 'note', 'In sala compaiono solo figurine anonime: nessun nome e nessun dato personale.'));
    } else host.append(el('p', 'note', s.status === 'in_corso' ? 'La partita \u00e8 iniziata: le iscrizioni a questo tavolo sono chiuse.' : 'Questa partita \u00e8 finita. Guarda le altre fasce per il prossimo tavolo.'));
  } else host.append(el('p', 'note', 'Nessuna partita a questo tavolo in questa fascia: le sedie restano sul tavolo.'));

  // altre partite allo stesso tavolo
  const others = S.data.sessions.filter(o => o.tableId === t.id && !(o.day === S.day && o.slotId === S.slotId) && (staff || o.status !== 'conclusa')).sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start));
  if (others.length) {
    host.append(el('div', 'sub-h', 'Altre partite a questo tavolo'));
    const ul = el('ul', 'others');
    others.forEach(o => { const li = el('li'), tx = el('span'); tx.append(el('b', '', o.system), document.createTextNode(' \u00b7 ' + fmtDay(o.day) + ', ' + o.slotLabel.replace('Fascia ', ''))); li.append(tx, btn('secondary small', 'Vai', () => { S.day = o.day; S.slotId = o.slotId; fillSelectors(); render(); })); ul.append(li); });
    host.append(ul);
  }
  if (S.view === '3d') { side.hidden = false; host.scrollTop = keepScroll; } else if (!panelDlg.open) panelDlg.showModal();
}

function staffBlock(host, s) {
  const run = async (ops, animate = true) => { try { await api.commit(ops); } catch (e) { oops(e); } await refresh({ animate }); };
  const st = el('div', 'row-btns');
  const setStatus = status => run([{ t: 'session', op: 'put', id: s.id, data: { status } }]);
  if (s.status === 'programmata') st.append(btn('small', 'Avvia la partita', () => setStatus('in_corso')));
  if (s.status === 'in_corso') st.append(btn('small', 'Concludi la partita', () => setStatus('conclusa')), btn('secondary small', 'Torna a programmata', () => setStatus('programmata')));
  if (s.status === 'conclusa') st.append(btn('secondary small', 'Riapri la partita', () => setStatus('programmata')));
  host.append(st);
  host.append(el('div', 'sub-h', 'Giocatori (visibili solo allo staff)'));
  const ul = el('ul', 'players');
  (s.players || []).forEach(p => {
    const li = el('li', p.status === 'assente' ? 'absent' : ''), who = el('div', 'who'), acts = el('div', 'acts');
    who.append(el('b', '', (p.first + ' ' + p.last).trim()), el('small', '', (p.source === 'online' ? 'Iscritto online' : 'Aggiunto in fiera') + ' \u00b7 ' + cap(p.status)));
    const put = status => run([{ t: 'seat', op: 'put', id: p.id, data: { status } }]);
    if (p.status !== 'presente') acts.append(btn('secondary small', 'Presente', () => put('presente')));
    if (p.status !== 'assente') acts.append(btn('secondary small', 'Assente', () => put('assente')));
    acts.append(confirmBtn('danger small', 'Togli', 'Sicuro?', 'S\u00ec', () => run([{ t: 'seat', op: 'del', id: p.id }])));
    li.append(who, acts); ul.append(li);
  });
  if (!ul.children.length) ul.append(el('li', '', s.status === 'conclusa' ? 'Partita conclusa.' : 'Ancora nessun iscritto.'));
  host.append(ul);
  if (s.status !== 'conclusa' && s.free) {
    const f = el('form', 'walkin'), a = el('input'), b = el('input'), go = el('button', 'small', 'Aggiungi giocatore in fiera');
    a.placeholder = 'Nome'; a.required = true; a.maxLength = 80; a.setAttribute('aria-label', 'Nome'); b.placeholder = 'Cognome'; b.required = true; b.maxLength = 80; b.setAttribute('aria-label', 'Cognome');
    f.append(a, b, go);
    f.addEventListener('submit', e => { e.preventDefault(); go.disabled = true; run([{ t: 'seat', op: 'put', data: { sessionId: s.id, first: a.value, last: b.value, status: 'presente' } }]); });
    host.append(f);
  }
}

// ── elenco (vista alternativa, come la pagina attuale) ───────────────────────
function listMatches(s) {
  if (S.day && s.day !== S.day) return false;
  if (S.slotId && s.slotId !== S.slotId) return false;
  const age = $('#f-age').value; if (age && (s.minAge || 0) > Number(age)) return false;
  if ($('#f-hide').checked && !s.free) return false;
  const q = $('#f-q').value.trim().toLowerCase(); if (!q) return true;
  const hay = [s.system, s.title, s.master, s.notes, s.tableName, s.slotLabel].join(' ').toLowerCase();
  return q.split(/\s+/).every(t => hay.includes(t));
}
function renderList() {
  const list = $('#list'), staff = S.mode === 'staff';
  list.replaceChildren();
  const all = S.data.sessions.filter(s => staff || s.status === 'programmata').sort((a, b) => (a.day + a.start + a.tableName.padStart(12, '0')).localeCompare(b.day + b.start + b.tableName.padStart(12, '0'), 'it', { numeric: true }));
  if (!all.length) { list.append(el('p', 'empty', 'Al momento non ci sono tavoli aperti alle iscrizioni. Torna a trovarci presto!')); $('#f-count').textContent = ''; return; }
  const shown = all.filter(listMatches);
  $('#f-count').textContent = shown.length + (shown.length === 1 ? ' tavolo' : ' tavoli') + ' su ' + all.length;
  if (!shown.length) {
    const none = el('div', 'empty'); none.append(el('p', '', 'Nessun tavolo corrisponde ai filtri.'));
    none.append(btn('secondary', 'Azzera i filtri', () => { $('#f-q').value = ''; $('#f-age').value = ''; $('#f-hide').checked = false; S.day = ''; S.slotId = ''; S.touched = true; fillSelectors(); renderList(); }));
    list.append(none); return;
  }
  const days = {}; shown.forEach(s => { (days[s.day] = days[s.day] || []).push(s); });
  Object.keys(days).sort().forEach(day => {
    const box = el('section', 'day'); box.append(el('h2', '', fmtDay(day)));
    let last = null, grid = null;
    days[day].forEach(s => {
      if (s.slotId !== last) { last = s.slotId; box.append(el('span', 'slot-title', s.slotLabel + ' \u00b7 ' + s.start + '\u2013' + s.end)); grid = el('div', 'grid'); box.append(grid); }
      const mine = !staff && mineOf(s), tone = toneOf(s);
      const card = el('article', 'card ' + tone);
      card.append(el('h3', '', s.tableName), el('div', 'sys', s.system));
      if (s.title) card.append(el('div', 'ttl', s.title));
      card.append(el('small', '', 'Master: ' + s.master));
      if (s.minAge) card.append(el('div', 'age', 'Dai ' + s.minAge + ' anni'));
      if (s.notes) card.append(el('small', '', s.notes));
      card.append(el('div', 'free', tone === 'live' || tone === 'done' ? TONE[tone] : mine ? 'Sei iscritto a questo tavolo' : s.free ? posti(s.free) + ' su ' + s.seats : 'Tavolo al completo'));
      const open = () => { S.day = s.day; S.slotId = s.slotId; S.touched = true; fillSelectors(); renderList(); select(s.tableId, false); };
      if (staff) card.append(btn('secondary', 'Gestisci', open));
      else if (mine) card.append(btn('secondary', 'Gestisci iscrizione', open));
      else { const b = btn('', s.free ? 'Iscriviti' : 'Completo', () => openJoin(s)); b.disabled = !s.free; card.append(b); }
      grid.append(card);
    });
    list.append(box);
  });
}

// ── iscrizione ───────────────────────────────────────────────────────────────
const dlg = $('#join-dialog'), form = $('#join-form');
function openJoin(s) {
  S.current = s; S.joined = null;
  $('#join-title').textContent = s.tableName + ' \u00b7 ' + s.system;
  $('#join-info').textContent = cap(fmtDay(s.day)) + ' \u00b7 ' + s.slotLabel + ' (' + s.start + '\u2013' + s.end + ') \u00b7 Master: ' + s.master;
  form.hidden = false; $('#join-ok').hidden = true; $('#join-err').hidden = true; $('#join-send').disabled = false;
  form.querySelector('.avatar-row').hidden = !S.mods;
  paintThumbs();
  if (panelDlg && panelDlg.open) panelDlg.close();
  dlg.showModal();
}
$('#join-close').onclick = () => dlg.close();
$('#join-done').onclick = () => dlg.close();
$('#join-random').onclick = () => { S.avatar = S.mods.avatar.randomCode(); S.avatarSaved = false; paintThumbs(); };
$('#join-custom').onclick = () => openAvatar();
form.onsubmit = async e => {
  e.preventDefault();
  const f = form.elements, err = $('#join-err'), s = S.current;
  err.hidden = true; $('#join-send').disabled = true;
  try {
    const r = await api.join({ sessionId: s.id, first: f.first.value, last: f.last.value, email: f.email.value, phone: f.phone.value, website: f.website.value, avatar: S.avatar || '' });
    S.mine.push({ sessionId: s.id, token: r.token, k: r.k }); store.save(store.KEYS.mine, S.mine);
    if (S.avatar) store.save(store.KEYS.avatar, S.avatar);
    S.joined = s;
    const link = location.origin + '/taverna-iscrizioni?annulla=' + r.token;
    form.hidden = true; $('#join-ok').hidden = false;
    $('#join-ok-text').textContent = r.first + ' ' + r.last + ', ti aspettiamo al tavolo ' + s.tableName + ' (' + s.system + ').';
    $('#join-link').textContent = link;
    $('#join-done').textContent = S.view === '3d' && S.scene ? 'Entra in taverna' : 'Chiudi';
    $('#join-copy').textContent = 'Copia link';
    $('#join-copy').onclick = () => { if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => { $('#join-copy').textContent = 'Copiato!'; }, () => {}); };
  } catch (ex) { if (!ex.expected) console.error(ex); err.textContent = ex.expected ? ex.message : 'Errore di rete. Riprova.'; err.hidden = false; $('#join-send').disabled = false; refresh().catch(() => {}); }
};
dlg.addEventListener('close', async () => {
  const s = S.joined; S.joined = null; if (!s) return;
  try {
    if (S.view === '3d' && S.scene && !reduced) { // vista d'insieme, per vedere la figurina entrare dalla porta
      S.day = s.day; S.slotId = s.slotId;
      if (phone.matches) select(null, false); else select(s.tableId, false);
      S.scene.resetView();
      await refresh({ animate: true });
      toast('La tua figurina sta entrando in taverna\u2026', null, 3500);
    } else { await refresh(); toast('Iscrizione registrata: il tuo posto al ' + s.tableName + ' \u00e8 prenotato.'); }
  } catch (e) { oops(e); }
});
// chiusura toccando fuori dalla finestra
document.addEventListener('mousedown', e => { const d = e.target; if (d instanceof HTMLDialogElement) { const r = d.getBoundingClientRect(); d._out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; } });
document.addEventListener('click', e => { const d = e.target; if (d instanceof HTMLDialogElement && d._out) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); d._out = false; } });

// ── avatar ───────────────────────────────────────────────────────────────────
const adlg = $('#avatar-dialog');
let draft = null;
function paintThumbs() {
  if (!S.preview || !S.avatar) return;
  try { const url = 'url(' + S.preview.snapshot(S.avatar, 112) + ')'; $('#avatar-thumb').style.backgroundImage = url; $('#join-thumb').style.backgroundImage = url; } catch (e) { console.warn(e); }
}
function buildOptions() {
  const A = S.mods.avatar, box = $('#avatar-opts'), cur = A.decode(draft);
  box.replaceChildren();
  A.OPTIONS.forEach(o => {
    const row = el('div', 'opt'); row.append(el('span', '', o.label));
    const set = v => { cur[o.key] = v; draft = A.encode(cur); S.preview.setCode(draft); buildOptions(); $('#avatar-note').textContent = ''; };
    if (o.items) {
      const st = el('div', 'stepper'), n = o.items.length, out = el('output', '', o.items[cur[o.key]]);
      const prev = btn('', '\u2039', () => { set((cur[o.key] + n - 1) % n); box.querySelector('[data-k="' + o.key + '"][data-d="p"]').focus(); }), next = btn('', '\u203a', () => { set((cur[o.key] + 1) % n); box.querySelector('[data-k="' + o.key + '"][data-d="n"]').focus(); });
      prev.setAttribute('aria-label', o.label + ': precedente'); next.setAttribute('aria-label', o.label + ': successivo'); prev.dataset.k = next.dataset.k = o.key; prev.dataset.d = 'p'; next.dataset.d = 'n';
      st.append(prev, out, next); row.append(st);
    } else {
      const sw = el('div', 'swatches');
      o.colors.forEach((c, i) => { const b = btn('', '', () => { set(i); box.querySelector('[data-k="' + o.key + '"][data-i="' + i + '"]').focus(); }); b.style.setProperty('--c', '#' + c.toString(16).padStart(6, '0')); b.setAttribute('aria-label', o.label + ' ' + (i + 1)); b.setAttribute('aria-pressed', String(cur[o.key] === i)); b.dataset.k = o.key; b.dataset.i = i; sw.append(b); });
      row.append(sw);
    }
    box.append(row);
  });
}
function openAvatar() {
  if (!S.mods || !S.preview) return;
  draft = S.avatar; $('#avatar-note').textContent = '';
  S.preview.frame(220, 280, false); S.preview.setCode(draft); S.preview.still = reduced; S.preview.start();
  buildOptions(); adlg.showModal();
}
adlg.addEventListener('close', () => { if (S.preview) S.preview.stop(); });
$('#avatar-x').onclick = () => adlg.close();
$('#btn-avatar').onclick = openAvatar;
$('#avatar-random').onclick = () => { draft = S.mods.avatar.randomCode(); S.preview.setCode(draft); buildOptions(); $('#avatar-note').textContent = ''; };
$('#avatar-save').onclick = async () => {
  S.avatar = draft; S.avatarSaved = true; store.save(store.KEYS.avatar, S.avatar);
  S.preview.stop(); paintThumbs(); S.preview.setCode(draft); S.preview.start();
  $('#avatar-note').textContent = store.persistent ? 'Salvato in questo browser.' : 'Salvato per questa visita (questo browser non permette di conservarlo).';
  // se sono già seduto a qualche tavolo, aggiorno anche la figurina che vedono gli altri
  if (S.mine.length) { try { await Promise.all(S.mine.map(m => api.setAvatar({ token: m.token, avatar: S.avatar }))); await refresh(); } catch (e) { oops(e); } }
};

// ── vista e modalità ─────────────────────────────────────────────────────────
function setView(v) {
  if (v === '3d' && !S.scene) return;
  S.view = v; S.touched = false;
  document.body.classList.toggle('view-3d', v === '3d'); document.body.classList.toggle('view-list', v === 'list');
  $('#v-3d').setAttribute('aria-pressed', String(v === '3d')); $('#v-list').setAttribute('aria-pressed', String(v === 'list'));
  $('#stage').hidden = v !== '3d'; $('#listview').hidden = v !== 'list';
  if (S.selected) select(null, false);
  if (S.scene) { if (v === '3d' && !document.hidden) S.scene.start(); else S.scene.stop(); }
  if (S.data) { fillSelectors(); render(); }
}
$('#v-3d').onclick = () => setView('3d'); $('#v-list').onclick = () => setView('list');
$('#f-day').onchange = e => { S.day = e.target.value; S.touched = true; if (S.view === '3d' && S.selected) select(null, false); render(); };
$('#f-slot').onchange = e => { S.slotId = e.target.value; S.touched = true; if (S.view === '3d' && S.selected) select(null, false); render(); };
['input', 'change'].forEach(ev => $('#filters').addEventListener(ev, () => { if (S.data) renderList(); }));
$('#t-in').onclick = () => S.scene && S.scene.zoom(0.72); $('#t-out').onclick = () => S.scene && S.scene.zoom(1.38);
$('#t-home').onclick = () => { if (S.scene) { if (S.selected) select(null, false); S.scene.resetView(); } };
$('#t-top').onclick = () => S.scene && S.scene.topView();
$('#t-sound').onclick = () => { const on = sound.toggle(); $('#t-sound').setAttribute('aria-pressed', String(on)); $('#sound-ico').setAttribute('href', on ? '#i-sound' : '#i-mute'); if (!on && !sound.supported) toast('Questo browser non riproduce l\u2019audio.'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.selected && !document.querySelector('dialog[open]')) select(null); });
document.addEventListener('visibilitychange', () => { if (!S.scene) return; if (document.hidden) { S.scene.stop(); if (sound.on) { sound.stop(); S.resumeSound = true; } } else { if (S.view === '3d') S.scene.start(); if (S.resumeSound) { sound.start(); S.resumeSound = false; } } });
const hideHint = () => $('#hint').classList.add('gone');
$('#viewport').addEventListener('pointerdown', hideHint, { once: true }); setTimeout(hideHint, 9000);

// annullamento dal link ricevuto all'iscrizione (come nella pagina attuale)
function cancelFromLink() {
  const token = new URLSearchParams(location.search).get('annulla');
  if (!token || !/^[a-f0-9]{32}$/.test(token)) return false;
  const box = el('div', 'panelbox');
  box.append(el('h2', '', 'Annulla la tua iscrizione'), el('p', '', 'Vuoi liberare il tuo posto al tavolo? Altri giocatori potranno prenderlo.'));
  const msg = el('p', 'err'); msg.hidden = true;
  const go = btn('', 'S\u00ec, annulla l\u2019iscrizione', async () => {
    go.disabled = true;
    try { await api.cancel({ token }); box.replaceChildren(el('h2', '', 'Iscrizione annullata'), el('p', '', 'Il posto \u00e8 di nuovo disponibile. Grazie per averci avvisato!')); await refresh(); }
    catch (ex) { msg.textContent = ex.expected ? ex.message : 'Errore di rete. Riprova.'; msg.hidden = false; go.disabled = false; }
  });
  box.append(go, msg); $('#cancel-box').append(box);
  return true;
}

// ── avvio ────────────────────────────────────────────────────────────────────
function no3d(why) {
  const b = $('#v-3d'); b.disabled = true; b.title = why;
  $('#btn-avatar').hidden = !S.mods;
  setView('list');
}
async function boot() {
  const fromLink = cancelFromLink();
  let webgl = false;
  try { webgl = !!document.createElement('canvas').getContext('webgl2'); } catch (e) { webgl = false; }
  if (webgl) {
    try {
      const [sc, avatar, creator] = await Promise.all([import('./scene.js'), import('./avatar.js'), import('./creator.js')]);
      S.mods = { TavernScene: sc.TavernScene, avatar, AvatarPreview: creator.AvatarPreview };
      if (!avatar.isValidCode(S.avatar)) S.avatar = avatar.randomCode(); else S.avatarSaved = true;
      S.preview = new creator.AvatarPreview($('#avatar-cv'));
      paintThumbs();
      S.scene = new sc.TavernScene($('#cv'), $('#labels'), {
        reducedMotion: reduced,
        onPick: id => { if (id) select(id); else if (S.selected) select(null); },
        onArrive: id => { const t = S.data.tables.find(x => x.id === id); toast('Ti sei seduto al ' + (t ? t.name : 'tavolo') + '. Buona avventura!'); if (S.view === '3d') select(id); },
        onSlow: () => toast('Questo dispositivo fatica con la sala 3D.', { label: 'Passa all\u2019elenco', fn: () => setView('list') }, 12000),
      });
    } catch (e) { console.error(e); S.scene = null; }
  }
  try { await refresh(); } catch (e) { console.error(e); $('#loading').textContent = 'Non riesco a caricare i tavoli. Riprova fra poco.'; $('#list').replaceChildren(el('p', 'empty', 'Non riesco a caricare i tavoli. Riprova fra poco.')); return; }
  if (!S.scene) no3d('La sala 3D non \u00e8 disponibile su questo dispositivo');
  else if (!S.data.tables.length) { S.scene.stop(); no3d('Nessun tavolo \u00e8 ancora stato posizionato nella sala'); }
  else if (fromLink) setView('list');
  else S.scene.start();
  // come la pagina attuale: aggiornamento periodico, così si vedono arrivare gli altri iscritti
  setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) refresh({ animate: true }).catch(() => {}); }, S.mode === 'staff' ? 10000 : 30000);
}
boot();
