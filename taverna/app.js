/* Taverna del Ciuchino Volante: interfaccia staff (tavoli, mappa, registro). Nessuna dipendenza esterna. */
'use strict';
(function () {
  const root = document.getElementById('tav');
  if (!root) return;
  const $ = (s, r) => (r || root).querySelector(s);
  const $$ = (s, r) => [...(r || root).querySelectorAll(s)];
  const ACTIVE = ['iscritto', 'presente'];
  const TABLE_W = 2, TABLE_H = 4;
  const SYSTEMS = ['D&D 5e', 'D&D 3.5', 'D&D 4e', 'AD&D 2e', 'Pathfinder 1e', 'Pathfinder 2e', 'Fabula Ultima', 'Il Richiamo di Cthulhu',
    'Vampire: la Masquerade', 'Savage Worlds', 'Dungeon World', 'Blades in the Dark', 'Cairn', 'Old School Essentials', 'Altro'];
  const STATUS_LABEL = { programmata: 'Programmata', in_corso: 'In corso', conclusa: 'Conclusa', annullata: 'Annullata' };
  const SEAT_LABEL = { iscritto: 'Iscritto', presente: 'Presente', assente: 'Assente', annullato: 'Annullato' };

  const todayRome = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  const fmtTime = iso => iso ? new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : '';
  const fmtDay = d => { const [y, m, g] = d.split('-').map(Number); return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, g)); };
  const shiftDay = (d, n) => { const [y, m, g] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, g + n)); return t.toISOString().slice(0, 10); };
  const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const natural = (a, b) => String(a).localeCompare(String(b), 'it', { numeric: true, sensitivity: 'base' });

  function h(tag, a, ...kids) {
    const n = document.createElement(tag);
    if (a) for (const [k, v] of Object.entries(a)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  }
  const btn = (label, onclick, cls) => h('button', { type: 'button', class: cls || '', onclick, text: label });

  // ── Stato locale ────────────────────────────────────────────────────────────
  let S = null;
  let tablesBy = new Map(), sessionsBy = new Map(), seatsBy = new Map(), slotsBy = new Map(), mastersBy = new Map();
  const ui = { tab: 'tavoli', day: todayRome(), slot: null, edit: false, sel: null, period: 'all', cur: null };
  try {
    const d = localStorage.getItem('taverna.day'); if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) ui.day = d;
    ui.slot = localStorage.getItem('taverna.slot') || null;
  } catch (e) {}
  const remember = () => { try { localStorage.setItem('taverna.day', ui.day); if (ui.slot) localStorage.setItem('taverna.slot', ui.slot); } catch (e) {} };

  function indexState() {
    tablesBy = new Map(S.tables.map(t => [t.id, t]));
    sessionsBy = new Map(S.sessions.map(s => [s.id, s]));
    slotsBy = new Map(S.slots.map(s => [s.id, s]));
    mastersBy = new Map((S.masters || []).map(m => [m.id, m]));
    seatsBy = new Map();
    S.seats.forEach(r => { if (!seatsBy.has(r.sessionId)) seatsBy.set(r.sessionId, []); seatsBy.get(r.sessionId).push(r); });
    if (!slotsBy.has(ui.slot)) ui.slot = S.slots[0] ? S.slots[0].id : null;
  }
  const activeSeats = sid => (seatsBy.get(sid) || []).filter(r => ACTIVE.includes(r.status));
  function sessionFor(tid, day, slotId) {
    const l = S.sessions.filter(s => s.tableId === tid && s.day === day && s.slotId === slotId);
    return l.find(s => s.status !== 'annullata') || l[0] || null;
  }
  function tableState(sess) {
    if (!sess) return 'none';
    if (sess.status === 'annullata') return 'cancel';
    if (sess.status === 'conclusa') return 'done';
    if (sess.status === 'in_corso') return 'live';
    return sess.seats - activeSeats(sess.id).length > 0 ? 'open' : 'full';
  }
  const slotText = s => s.label + ' · ' + s.start + '–' + s.end;

  // ── Rete ────────────────────────────────────────────────────────────────────
  function setSync(state) {
    const s = $('#sync'); if (!s) return;
    s.dataset.state = state;
    s.textContent = state === 'ok' ? 'Sincronizzato' : state === 'error' ? 'Non connesso' : '…';
  }
  async function call(url, opts) {
    const r = await fetch(url, opts);
    let data = {};
    try { data = await r.json(); } catch (e) {}
    if (!r.ok) { const err = new Error(data.error || 'Errore di rete.'); err.status = r.status; throw err; }
    return data;
  }
  async function refresh(force) {
    try {
      const d = await call('/taverna/api/state?since=' + (force || !S ? 0 : S.rev), { cache: 'no-store' });
      if (d.unchanged) { setSync('ok'); return; }
      if (!Array.isArray(d.tables)) throw new Error('Sessione scaduta.');
      S = d; indexState(); renderAll(); setSync('ok');
    } catch (e) { setSync('error'); }
  }
  async function commit(ops) {
    const d = await call('/taverna/api/commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops, since: 0 }) });
    if (!Array.isArray(d.tables)) throw new Error('Sessione scaduta: ricarica la pagina.');
    S = d; indexState(); renderAll(); setSync('ok');
    return d;
  }
  let noticeTimer;
  function notify(text) {
    const m = $('#message');
    const dlg = document.querySelector('dialog[open]');
    (dlg || root).append(m);
    m.textContent = text; m.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { m.hidden = true; }, 4500);
  }
  async function act(fn, okText) {
    try { const r = await fn(); if (okText) notify(okText); return r; }
    catch (e) { notify(e.message || 'Operazione non riuscita.'); if (e.status === undefined) setSync('error'); return null; }
  }

  // ── Navigazione ─────────────────────────────────────────────────────────────
  const navLinks = $$('.tav-nav a');
  function showTab(hash) {
    const active = navLinks.find(a => a.hash === hash) || navLinks[0];
    ui.tab = active.hash.slice(1);
    navLinks.forEach(a => { if (a === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); $(a.hash).hidden = a !== active; });
    $('#day-bar').hidden = ui.tab === 'registro' || ui.tab === 'master';
    if (S) renderAll();
  }
  window.addEventListener('hashchange', () => showTab(location.hash));

  // ── Barra giorno e fascia ───────────────────────────────────────────────────
  function setDay(d) { if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { ui.day = d; remember(); renderAll(); } }
  $('#day-prev').onclick = () => setDay(shiftDay(ui.day, -1));
  $('#day-next').onclick = () => setDay(shiftDay(ui.day, 1));
  $('#day-today').onclick = () => setDay(todayRome());
  $('#day-input').onchange = e => setDay(e.target.value);

  function renderBar() {
    $('#day-input').value = ui.day;
    $('#day-label').textContent = fmtDay(ui.day);
    $('#slot-bar').replaceChildren(...S.slots.map(s => {
      const sess = S.sessions.filter(x => x.day === ui.day && x.slotId === s.id && x.status !== 'annullata');
      const total = sess.reduce((n, x) => n + x.seats, 0), taken = sess.reduce((n, x) => n + activeSeats(x.id).length, 0);
      const b = h('button', { type: 'button', class: 'slot-btn', 'aria-pressed': String(s.id === ui.slot), onclick: () => { ui.slot = s.id; remember(); renderAll(); } },
        h('strong', { text: s.label }), h('small', { text: s.start + '–' + s.end }), h('span', { class: 'slot-count', text: taken + '/' + total + ' posti' }));
      return b;
    }));
  }

  // ── Sezione Tavoli ──────────────────────────────────────────────────────────
  function seatDots(taken, total) {
    const box = h('span', { class: 'dots', 'aria-hidden': 'true' });
    for (let i = 0; i < Math.min(total, 30); i++) box.append(h('i', { class: i < taken ? 'on' : '' }));
    return box;
  }
  function renderTables() {
    const grid = $('#tables-grid'), empty = $('#tables-empty');
    const tables = [...S.tables].sort((a, b) => natural(a.name, b.name));
    empty.hidden = tables.length > 0;
    empty.textContent = tables.length ? '' : 'Nessun tavolo. Creali dalla sezione Mappa con «Nuovo tavolo».';
    grid.replaceChildren(...tables.map(t => {
      const sess = sessionFor(t.id, ui.day, ui.slot);
      const st = tableState(sess);
      const taken = sess ? activeSeats(sess.id).length : 0;
      const card = h('article', { class: 'tav-card st-' + st, tabindex: '0', role: 'button', 'aria-label': 'Apri ' + t.name, onclick: () => openSession(t.id) });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSession(t.id); } });
      const head = h('div', { class: 'tc-head' }, h('h3', { text: t.name }),
        h('span', { class: 'pill st-' + st, text: sess ? (sess.status === 'programmata' ? (taken >= sess.seats ? 'Completo' : 'Posti liberi') : STATUS_LABEL[sess.status]) : 'Libero' }));
      card.append(head);
      if (sess) {
        card.append(h('div', { class: 'tc-system', text: sess.system }));
        if (sess.title) card.append(h('div', { class: 'tc-title', text: sess.title }));
        card.append(h('small', { text: 'Master: ' + sess.master + (sess.minAge ? ' · Dai ' + sess.minAge + ' anni' : '') }));
        card.append(h('div', { class: 'tc-seats' }, seatDots(taken, sess.seats), h('span', { text: taken + '/' + sess.seats + ' posti' })));
        if (!sess.online && sess.status === 'programmata') card.append(h('small', { class: 'muted', text: 'Iscrizioni online chiuse' }));
      } else {
        card.append(h('small', { class: 'muted', text: 'Tocca per creare la sessione (' + t.seats + ' posti)' }));
      }
      return card;
    }));
    $('#public-link').textContent = location.origin + '/taverna-iscrizioni';
  }
  $('#copy-link').onclick = async () => {
    const url = location.origin + '/taverna-iscrizioni';
    try { await navigator.clipboard.writeText(url); notify('Link copiato.'); } catch (e) { notify(url); }
  };

  // ── Finestra sessione ───────────────────────────────────────────────────────
  const sessDlg = $('#sess-dialog'), sessForm = $('#sess-form');
  function curSession() { return ui.cur && ui.cur.sessionId ? sessionsBy.get(ui.cur.sessionId) || null : null; }
  function openSession(tableId) {
    const t = tablesBy.get(tableId); if (!t || !ui.slot) return;
    const sess = sessionFor(tableId, ui.day, ui.slot);
    ui.cur = { tableId, day: ui.day, slotId: ui.slot, sessionId: sess ? sess.id : null };
    fillSessionForm();
    renderSessionPanel();
    if (!sessDlg.open) sessDlg.showModal();
  }
  function fillSessionForm() {
    const c = ui.cur, t = tablesBy.get(c.tableId), s = curSession(), slot = slotsBy.get(c.slotId);
    $('#sess-title').textContent = t.name + ' · ' + slot.label + ' (' + slot.start + '–' + slot.end + ') · ' + fmtDay(c.day);
    const f = sessForm.elements;
    f.system.value = s ? s.system : '';
    f.title.value = s ? s.title : '';
    f.master.value = s ? s.master : '';
    f.seats.value = s ? s.seats : t.seats;
    f.minAge.value = s ? s.minAge || 0 : 0;
    f.notes.value = s ? s.notes : '';
    f.online.checked = s ? s.online : true;
    $('#sess-save').textContent = s ? 'Salva modifiche' : 'Crea sessione';
    const known = new Set(SYSTEMS);
    S.sessions.forEach(x => { if (x.system) known.add(x.system); });
    $('#systems-list').replaceChildren(...[...known].map(v => h('option', { value: v })));
    $('#masters-list').replaceChildren(...(S.masters || []).map(m => h('option', { value: m.name })));
    f.saveMaster.checked = false;
    updateMasterSave();
  }
  function sessData(s, over) {
    return Object.assign({ tableId: s.tableId, day: s.day, slotId: s.slotId, system: s.system, title: s.title, master: s.master,
      seats: s.seats, notes: s.notes, online: s.online, minAge: s.minAge, masterId: s.masterId || null, status: s.status }, over || {});
  }
  sessForm.onsubmit = async e => {
    e.preventDefault();
    const c = ui.cur, s = curSession(), f = sessForm.elements;
    const typed = f.master.value.trim();
    const known = masterByName(typed);
    const ops = [];
    let masterId = null;
    if (known) masterId = known.id;
    else if (typed && f.saveMaster.checked) { masterId = uid(); ops.push({ t: 'master', op: 'put', id: masterId, data: { name: typed } }); }
    const data = { tableId: c.tableId, day: c.day, slotId: c.slotId, system: f.system.value, title: f.title.value, master: typed, masterId,
      seats: Number(f.seats.value), minAge: Number(f.minAge.value) || 0, notes: f.notes.value, online: f.online.checked, status: s ? s.status : 'programmata' };
    const id = s ? s.id : uid();
    ops.push({ t: 'session', op: 'put', id, data });
    const r = await act(() => commit(ops), s ? 'Sessione aggiornata.' : 'Sessione creata.');
    if (r) { ui.cur.sessionId = id; fillSessionForm(); renderSessionPanel(); }
  };
  function setStatus(status, question) {
    const s = curSession(); if (!s) return;
    if (question && !confirm(question)) return;
    act(() => commit([{ t: 'session', op: 'put', id: s.id, data: sessData(s, { status }) }]),
      { in_corso: 'Sessione avviata.', conclusa: 'Sessione conclusa.', annullata: 'Sessione annullata.', programmata: 'Sessione ripristinata.' }[status]);
  }
  function renderSessionPanel() {
    const s = curSession();
    const panel = $('#sess-panel');
    panel.hidden = !s;
    if (!s) { $('#sess-actions').replaceChildren(); return; }
    const taken = activeSeats(s.id).length;
    const acts = [];
    if (s.status === 'programmata') acts.push(btn('Avvia sessione', () => setStatus('in_corso')));
    if (s.status === 'in_corso') acts.push(btn('Concludi sessione', () => setStatus('conclusa', 'Concludere la sessione? L’orario di fine sarà registrato ora.')));
    if (s.status === 'conclusa') acts.push(btn('Riapri', () => setStatus('in_corso'), 'secondary'));
    if (s.status === 'annullata') acts.push(btn('Ripristina', () => setStatus('programmata'), 'secondary'));
    if (s.status === 'programmata' || s.status === 'in_corso') acts.push(btn('Annulla sessione', () => setStatus('annullata', 'Annullare la sessione?'), 'secondary'));
    if (!taken || s.status === 'annullata') acts.push(btn('Elimina sessione', async () => {
      const q = taken ? 'Eliminare la sessione annullata? Le ' + taken + ' iscrizioni ancora attive verranno annullate.' : 'Eliminare la sessione? Non comparirà più nel gestionale né nelle statistiche.';
      if (!confirm(q)) return;
      const r = await act(() => commit([{ t: 'session', op: 'del', id: s.id }]), 'Sessione eliminata.');
      if (r) sessDlg.close();
    }, 'secondary'));
    acts.push(btn('Cancella i dati', async () => {
      const n = (seatsBy.get(s.id) || []).length;
      if (!confirm('CANCELLAZIONE DEFINITIVA\n\nLa sessione «' + (s.title || s.system) + '» del ' + fmtDay(s.day) + ' e le sue ' + n + ' iscrizioni (nomi, email, telefoni) verranno eliminate dal database e dalle statistiche. Non si può annullare.\n\nProcedere?')) return;
      try {
        const d = await call('/taverna/api/purge-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) });
        if (!Array.isArray(d.tables)) throw new Error('Sessione scaduta: ricarica la pagina.');
        S = d; indexState(); renderAll(); setSync('ok');
        sessDlg.close();
        notify('Sessione cancellata, con ' + d.removedSeats + (d.removedSeats === 1 ? ' iscrizione.' : ' iscrizioni.'));
      } catch (e) { notify(e.status === 403 ? 'Solo gli organizzatori possono cancellare definitivamente i dati.' : (e.message || 'Operazione non riuscita.')); }
    }, 'secondary danger'));
    $('#sess-actions').replaceChildren(...acts);
    const timing = [];
    timing.push('Stato: ' + STATUS_LABEL[s.status]);
    if (s.startedAt) timing.push('inizio ' + fmtTime(s.startedAt));
    if (s.endedAt) timing.push('fine ' + fmtTime(s.endedAt));
    $('#sess-timing').textContent = timing.join(' · ');
    $('#players-title').textContent = 'Giocatori · ' + taken + '/' + s.seats;
    const all = seatsBy.get(s.id) || [];
    const live = all.filter(r => ACTIVE.includes(r.status)).sort((a, b) => a.last.localeCompare(b.last, 'it') || a.first.localeCompare(b.first, 'it'));
    const gone = all.filter(r => !ACTIVE.includes(r.status));
    const rowFor = r => {
      const info = h('div', { class: 'pl-info' }, h('strong', { text: r.first + ' ' + r.last }),
        h('small', { text: [r.source === 'online' ? 'Online' : 'Banco', r.phone, r.email].filter(Boolean).join(' · ') }));
      const a = h('div', { class: 'pl-actions' });
      const setSeat = (status, okText) => act(() => commit([{ t: 'seat', op: 'put', id: r.id, data: { status } }]), okText);
      if (r.status === 'iscritto') a.append(btn('Presente', () => setSeat('presente')), btn('Assente', () => setSeat('assente'), 'secondary'));
      else if (r.status === 'presente') a.append(btn('Annulla presenza', () => setSeat('iscritto'), 'secondary'));
      else a.append(btn('Ripristina', () => setSeat('iscritto'), 'secondary'));
      a.append(btn('Rimuovi', () => { if (confirm('Rimuovere ' + r.first + ' ' + r.last + ' dal tavolo?')) act(() => commit([{ t: 'seat', op: 'del', id: r.id }]), 'Iscrizione rimossa.'); }, 'secondary'));
      return h('li', { class: 'pl-row seat-' + r.status }, info, h('span', { class: 'pill seat-' + r.status, text: SEAT_LABEL[r.status] }), a);
    };
    $('#players').replaceChildren(...(live.length ? live.map(rowFor) : [h('li', { class: 'empty', text: 'Nessun giocatore iscritto.' })]));
    const goneBox = $('#players-gone');
    goneBox.hidden = !gone.length;
    $('#players-gone-title').textContent = 'Annullati o assenti (' + gone.length + ')';
    $('#players-gone-list').replaceChildren(...gone.map(rowFor));
    const full = taken >= s.seats || !['programmata', 'in_corso'].includes(s.status);
    const af = $('#seat-form');
    af.querySelector('button').disabled = full;
    $('#seat-hint').textContent = !['programmata', 'in_corso'].includes(s.status) ? 'La sessione non accetta nuove iscrizioni.' : taken >= s.seats ? 'Tavolo al completo.' : (s.seats - taken) + ' posti liberi.';
  }
  $('#seat-form').onsubmit = async e => {
    e.preventDefault();
    const s = curSession(); if (!s) return;
    const f = e.target.elements;
    const data = { sessionId: s.id, first: f.first.value, last: f.last.value, phone: f.phone.value, email: f.email.value, status: f.present.checked ? 'presente' : 'iscritto' };
    const r = await act(() => commit([{ t: 'seat', op: 'put', id: uid(), data }]), 'Giocatore aggiunto.');
    if (r) { f.first.value = ''; f.last.value = ''; f.phone.value = ''; f.email.value = ''; f.first.focus(); }
  };
  $$('dialog .close, dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  $$('dialog').forEach(d => {
    let downOutside = false;
    const outside = e => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    d.addEventListener('mousedown', e => { downOutside = e.target === d && outside(e); });
    d.addEventListener('click', e => { if (downOutside && e.target === d && outside(e)) d.close(); downOutside = false; });
  });

  // ── Mappa ───────────────────────────────────────────────────────────────────
  const footprint = t => (t.rot === 90 ? { w: TABLE_H, h: TABLE_W } : { w: TABLE_W, h: TABLE_H });
  const placed = t => t.gx !== null && t.gx !== undefined;
  let cell = 30;
  $('#map-edit').onchange = e => { ui.edit = e.target.checked; ui.sel = null; renderMap(); };

  function renderMap() {
    const { cols, rows } = S.grid;
    const wrap = $('#map-wrap');
    cell = Math.max(26, Math.min(44, Math.floor((wrap.clientWidth || 700) / cols)));
    const floor = $('#map-floor');
    floor.style.setProperty('--cell', cell + 'px');
    floor.style.width = cols * cell + 'px';
    floor.style.height = rows * cell + 'px';
    floor.replaceChildren();
    floor.classList.toggle('editing', ui.edit);
    S.tables.filter(placed).forEach(t => {
      const f = footprint(t);
      const sess = sessionFor(t.id, ui.day, ui.slot);
      const st = tableState(sess);
      const taken = sess ? activeSeats(sess.id).length : 0;
      const seats = sess ? sess.seats : t.seats;
      const el = h('div', { class: 'tav-table st-' + st + (ui.sel && ui.sel.id === t.id ? ' selected' : ''), title: t.name,
        style: 'left:' + t.gx * cell + 'px;top:' + t.gy * cell + 'px;width:' + f.w * cell + 'px;height:' + f.h * cell + 'px' });
      el.append(h('span', { class: 'tt-name', text: t.name }), h('span', { class: 'tt-seats', text: taken + '/' + seats }));
      if (sess && f.h * cell >= 90) el.append(h('span', { class: 'tt-sys', text: sess.system }));
      const vertical = t.rot !== 90, per = Math.ceil(seats / 2);
      for (let i = 0; i < seats; i++) {
        const side = i < per ? 0 : 1, k = side === 0 ? i : i - per, n = side === 0 ? per : seats - per;
        const pos = ((k + 0.5) / Math.max(n, 1)) * 100 + '%';
        const chair = h('span', { class: 'chair' + (i < taken ? ' on' : '') });
        if (vertical) { chair.style.top = pos; chair.style.left = side === 0 ? '-11px' : 'calc(100% + 11px)'; }
        else { chair.style.left = pos; chair.style.top = side === 0 ? '-11px' : 'calc(100% + 11px)'; }
        el.append(chair);
      }
      el.addEventListener('click', ev => {
        ev.stopPropagation();
        if (ui.edit) { ui.sel = { id: t.id, placed: true }; renderMap(); } else openSession(t.id);
      });
      floor.append(el);
    });
    // vassoio dei tavoli non posizionati
    const tray = S.tables.filter(t => !placed(t)).sort((a, b) => natural(a.name, b.name));
    $('#tray').replaceChildren(...(tray.length ? tray.map(t => h('button', { type: 'button',
      class: 'chip' + (ui.sel && ui.sel.id === t.id ? ' selected' : ''), onclick: () => { ui.edit = true; $('#map-edit').checked = true; ui.sel = { id: t.id, placed: false }; renderMap(); },
      text: t.name + ' · ' + t.seats + ' posti' })) : [h('small', { class: 'muted', text: S.tables.length ? 'Tutti i tavoli sono sulla mappa.' : 'Nessun tavolo creato.' })]));
    renderMapActions();
  }
  function renderMapActions() {
    const box = $('#map-actions');
    $('#map-hint').textContent = !ui.edit ? 'Tocca un tavolo per aprire la sessione del giorno e della fascia scelti.'
      : ui.sel ? 'Tocca una cella della mappa per ' + (ui.sel.placed ? 'spostare' : 'posizionare') + ' «' + (tablesBy.get(ui.sel.id) || {}).name + '».'
      : 'Modalità modifica: scegli un tavolo dalla mappa o dal vassoio.';
    const t = ui.sel ? tablesBy.get(ui.sel.id) : null;
    if (!ui.edit || !t) { box.replaceChildren(); return; }
    const a = [];
    a.push(btn('Ruota', () => saveTable(t, { rot: t.rot === 90 ? 0 : 90 })));
    if (placed(t)) a.push(btn('Togli dalla mappa', () => saveTable(t, { gx: null, gy: null }), 'secondary'));
    a.push(btn('Modifica', () => openTableDialog(t), 'secondary'));
    a.push(btn('Deseleziona', () => { ui.sel = null; renderMap(); }, 'secondary'));
    box.replaceChildren(...a);
  }
  function tableData(t, over) { return Object.assign({ name: t.name, seats: t.seats, notes: t.notes, rot: t.rot, gx: t.gx, gy: t.gy }, over || {}); }
  function saveTable(t, over, okText) { return act(() => commit([{ t: 'table', op: 'put', id: t.id, data: tableData(t, over) }]), okText); }
  $('#map-floor').addEventListener('click', ev => {
    if (!ui.edit || !ui.sel) return;
    const t = tablesBy.get(ui.sel.id); if (!t) return;
    const r = $('#map-floor').getBoundingClientRect();
    const f = footprint(t);
    let gx = Math.floor((ev.clientX - r.left) / cell), gy = Math.floor((ev.clientY - r.top) / cell);
    gx = Math.max(0, Math.min(gx, S.grid.cols - f.w)); gy = Math.max(0, Math.min(gy, S.grid.rows - f.h));
    saveTable(t, { gx, gy }).then(res => { if (res) { ui.sel = { id: t.id, placed: true }; renderMap(); } });
  });
  window.addEventListener('resize', () => { if (S && ui.tab === 'mappa') renderMap(); });

  // finestra tavolo
  const tblDlg = $('#table-dialog'), tblForm = $('#table-form');
  let editingTable = null;
  function openTableDialog(t) {
    editingTable = t || null;
    $('#table-heading').textContent = t ? 'Modifica tavolo' : 'Nuovo tavolo';
    const f = tblForm.elements;
    f.name.value = t ? t.name : 'Tavolo ' + (S.tables.length + 1);
    f.seats.value = t ? t.seats : 6;
    f.notes.value = t ? t.notes : '';
    $('#table-delete').hidden = !t;
    tblDlg.showModal();
  }
  $('#table-new').onclick = () => openTableDialog(null);
  tblForm.onsubmit = async e => {
    e.preventDefault();
    const f = tblForm.elements, t = editingTable;
    const data = t ? tableData(t, { name: f.name.value, seats: Number(f.seats.value), notes: f.notes.value })
      : { name: f.name.value, seats: Number(f.seats.value), notes: f.notes.value, rot: 0, gx: null, gy: null };
    const r = await act(() => commit([{ t: 'table', op: 'put', id: t ? t.id : uid(), data }]), t ? 'Tavolo aggiornato.' : 'Tavolo creato: posizionalo sulla mappa.');
    if (r) tblDlg.close();
  };
  $('#table-delete').onclick = async () => {
    const t = editingTable; if (!t || !confirm('Eliminare «' + t.name + '» con tutte le sue sessioni?')) return;
    const r = await act(() => commit([{ t: 'table', op: 'del', id: t.id }]), 'Tavolo eliminato.');
    if (r) { ui.sel = null; tblDlg.close(); renderMap(); }
  };

  // finestra griglia
  const gridDlg = $('#grid-dialog'), gridForm = $('#grid-form');
  $('#grid-open').onclick = () => { gridForm.elements.cols.value = S.grid.cols; gridForm.elements.rows.value = S.grid.rows; gridDlg.showModal(); };
  gridForm.onsubmit = async e => {
    e.preventDefault();
    const r = await act(() => commit([{ t: 'config', op: 'put', id: 'grid', data: { cols: Number(gridForm.elements.cols.value), rows: Number(gridForm.elements.rows.value) } }]), 'Griglia aggiornata.');
    if (r) gridDlg.close();
  };

  // finestra fasce orarie
  const slotDlg = $('#slots-dialog');
  let slotDraft = [];
  function renderSlotRows() {
    $('#slots-rows').replaceChildren(...slotDraft.map((s, i) => h('div', { class: 'slot-row' },
      h('input', { value: s.label, maxlength: '60', 'aria-label': 'Nome fascia', oninput: e => { s.label = e.target.value; } }),
      h('input', { type: 'time', value: s.start, 'aria-label': 'Inizio', onchange: e => { s.start = e.target.value; } }),
      h('input', { type: 'time', value: s.end, 'aria-label': 'Fine', onchange: e => { s.end = e.target.value; } }),
      btn('✕', () => { slotDraft.splice(i, 1); renderSlotRows(); }, 'secondary close-x'))));
  }
  $('#slots-open').onclick = () => { slotDraft = S.slots.map(s => ({ id: s.id, label: s.label, start: s.start, end: s.end })); renderSlotRows(); slotDlg.showModal(); };
  $('#slots-add').onclick = () => { if (slotDraft.length < 8) { slotDraft.push({ id: 'f' + uid().replace(/[^A-Za-z0-9]/g, '').slice(0, 10), label: 'Nuova fascia', start: '10:00', end: '14:00' }); renderSlotRows(); } };
  $('#slots-form').onsubmit = async e => {
    e.preventDefault();
    const r = await act(() => commit([{ t: 'slots', op: 'put', id: 'slots', data: slotDraft }]), 'Fasce orarie aggiornate.');
    if (r) slotDlg.close();
  };

  // ── Archivio master ─────────────────────────────────────────────────────────────────────
  const mDlg = $('#master-dialog'), mForm = $('#master-form');
  let editingMaster = null;
  const normName = v => String(v || '').trim().toLowerCase();
  const masterByName = name => (S.masters || []).find(m => normName(m.name) === normName(name)) || null;
  const sessionsOf = m => S.sessions.filter(s => s.status !== 'annullata' && (s.masterId === m.id || normName(s.master) === normName(m.name)));
  function updateMasterSave() {
    const v = sessForm.elements.master.value.trim();
    const hide = !v || !!masterByName(v);
    const row = $('#master-save-row');
    row.hidden = hide; row.style.display = hide ? 'none' : '';
  }
  sessForm.elements.master.addEventListener('input', updateMasterSave);

  function renderMasters() {
    const q = $('#master-q').value.trim().toLowerCase();
    const all = [...(S.masters || [])].sort((a, b) => natural(a.name, b.name));
    const list = q ? all.filter(m => { const hay = [m.name, m.email, m.phone, m.notes].join(' ').toLowerCase(); return q.split(/\s+/).every(t => hay.includes(t)); }) : all;
    $('#master-count').textContent = all.length ? list.length + ' master' + (q ? ' su ' + all.length : '') : 'Nessun master in archivio.';
    const box = $('#master-list');
    if (!list.length) { box.replaceChildren(h('p', { class: 'empty', text: all.length ? 'Nessun master corrisponde alla ricerca.' : 'Aggiungi il primo master con «Nuovo master».' })); return; }
    const table = h('table');
    table.createTHead().insertRow().append(...['Nome', 'Email', 'Telefono', 'Sessioni', 'Note', ''].map(t => h('th', { text: t })));
    const body = table.createTBody();
    list.forEach(m => {
      body.insertRow().append(...[m.name, m.email, m.phone, String(sessionsOf(m).length), m.notes].map(v => h('td', { text: v })),
        h('td', {}, btn('Modifica', () => openMasterDialog(m), 'secondary')));
    });
    box.replaceChildren(table);
  }
  function openMasterDialog(m) {
    editingMaster = m || null;
    $('#master-heading').textContent = m ? 'Modifica master' : 'Nuovo master';
    const f = mForm.elements;
    f.name.value = m ? m.name : ''; f.email.value = m ? m.email : ''; f.phone.value = m ? m.phone : ''; f.notes.value = m ? m.notes : '';
    const n = m ? sessionsOf(m).length : 0;
    $('#master-usage').textContent = !m ? '' : n ? 'Sessioni registrate: ' + n + '.' : 'Nessuna sessione registrata.';
    $('#master-delete').hidden = !m;
    mDlg.showModal();
  }
  $('#master-new').onclick = () => openMasterDialog(null);
  $('#master-q').oninput = renderMasters;
  mForm.onsubmit = async e => {
    e.preventDefault();
    const f = mForm.elements, m = editingMaster;
    const data = { name: f.name.value, email: f.email.value, phone: f.phone.value, notes: f.notes.value };
    const r = await act(() => commit([{ t: 'master', op: 'put', id: m ? m.id : uid(), data }]), m ? 'Master aggiornato.' : 'Master aggiunto.');
    if (r) mDlg.close();
  };
  $('#master-delete').onclick = async () => {
    const m = editingMaster; if (!m) return;
    const n = sessionsOf(m).length;
    if (!confirm('Eliminare «' + m.name + '» dall’archivio?' + (n ? ' Le sessioni già registrate restano con il suo nome.' : ''))) return;
    const r = await act(() => commit([{ t: 'master', op: 'del', id: m.id }]), 'Master eliminato.');
    if (r) mDlg.close();
  };

  // ── Registro e statistiche ──────────────────────────────────────────────────
  const csvCell = v => { let s = String(v === null || v === undefined ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function rankList(title, rows, unit) {
    const box = h('div', { class: 'rank' }, h('h3', { text: title }));
    if (!rows.length) { box.append(h('p', { class: 'empty', text: 'Nessun dato.' })); return box; }
    const max = Math.max(...rows.map(r => r.value), 1);
    const ol = h('ol');
    rows.forEach(r => ol.append(h('li', {}, h('span', { class: 'rk-name', text: r.name }), h('span', { class: 'rk-bar' }, h('i', { style: 'width:' + Math.round(r.value / max * 100) + '%' })), h('b', { text: r.value + (unit ? ' ' + unit : '') }))));
    box.append(ol); return box;
  }
  async function purgeSeat(r, s) {
    if (!confirm('Cancellare definitivamente l’iscrizione di ' + r.first + ' ' + r.last + ' (' + s.system + ', ' + s.day + ')?\n\nSparisce dal registro e dalle statistiche. Non si può annullare.')) return;
    try {
      const d = await call('/taverna/api/purge-seat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id }) });
      if (!Array.isArray(d.tables)) throw new Error('Sessione scaduta: ricarica la pagina.');
      S = d; indexState(); renderAll(); setSync('ok');
      notify('Iscrizione cancellata.');
    } catch (e) { notify(e.status === 403 ? 'Solo gli organizzatori possono cancellare definitivamente i dati.' : (e.message || 'Operazione non riuscita.')); }
  }
  function renderStats() {
    const days = [...new Set(S.sessions.map(s => s.day))].sort();
    const sel = $('#stat-period');
    if (ui.period !== 'all' && !days.includes(ui.period)) ui.period = 'all';
    sel.replaceChildren(h('option', { value: 'all', text: 'Tutti i giorni' }), ...days.map(d => h('option', { value: d, text: fmtDay(d) })));
    sel.value = ui.period;
    const sess = S.sessions.filter(s => s.status !== 'annullata' && (ui.period === 'all' || s.day === ui.period));
    const ids = new Set(sess.map(s => s.id));
    const seats = S.seats.filter(r => ids.has(r.sessionId) && ACTIVE.includes(r.status));
    const persons = new Set(seats.map(r => (r.first + ' ' + r.last).toLowerCase()));
    const capacity = sess.reduce((n, s) => n + s.seats, 0);
    const durations = sess.filter(s => s.status === 'conclusa' && s.startedAt && s.endedAt).map(s => Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60000)).filter(m => m > 0);
    const avg = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
    const online = seats.filter(r => r.source === 'online').length;
    const metrics = [
      ['Sessioni', sess.length], ['Tavoli utilizzati', new Set(sess.map(s => s.tableId)).size],
      ['Partecipanti', persons.size], ['Posti occupati', seats.length],
      ['Riempimento', capacity ? Math.round(seats.length / capacity * 100) + '%' : '—'], ['Presenti confermati', seats.filter(r => r.status === 'presente').length],
      ['Iscritti online / banco', online + ' / ' + (seats.length - online)], ['Durata media sessioni', avg === null ? '—' : avg + ' min'],
    ];
    $('#stats').replaceChildren(...metrics.map(([l, v]) => h('div', { class: 'metric' }, h('span', { text: l }), h('strong', { text: v }))));

    const bySys = new Map();
    sess.forEach(s => {
      const k = s.system.trim().toLowerCase();
      const o = bySys.get(k) || { name: s.system.trim(), sessions: 0, players: 0 };
      o.sessions++; o.players += activeSeats(s.id).length; bySys.set(k, o);
    });
    const byMaster = new Map();
    sess.forEach(s => {
      const m = (s.masterId && mastersBy.get(s.masterId)) || masterByName(s.master);
      const k = m ? 'm:' + m.id : 'n:' + normName(s.master);
      const o = byMaster.get(k) || { name: m ? m.name : s.master.trim(), value: 0 };
      o.value++; byMaster.set(k, o);
    });
    const sysByPlayers = [...bySys.values()].sort((a, b) => b.players - a.players || b.sessions - a.sessions).slice(0, 8).map(o => ({ name: o.name + ' (' + o.sessions + (o.sessions === 1 ? ' sessione' : ' sessioni') + ')', value: o.players }));
    const masters = [...byMaster.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'it')).slice(0, 8);
    const bySlot = S.slots.map(sl => {
      const l = sess.filter(s => s.slotId === sl.id), cap = l.reduce((n, s) => n + s.seats, 0), tk = l.reduce((n, s) => n + activeSeats(s.id).length, 0);
      return { name: sl.label, value: cap ? Math.round(tk / cap * 100) : 0 };
    });
    $('#rankings').replaceChildren(rankList('Giochi più giocati (per giocatori)', sysByPlayers, 'giocatori'), rankList('Master più attivi', masters, 'sessioni'), rankList('Riempimento per fascia', bySlot, '%'));

    const rows = S.seats.filter(r => { const s = sessionsBy.get(r.sessionId); return s && (ui.period === 'all' || s.day === ui.period); })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
    const table = h('table');
    table.createTHead().insertRow().append(...['Iscritto il', 'Giorno', 'Fascia', 'Tavolo', 'Gioco', 'Giocatore', 'Origine', 'Stato', ''].map(t => h('th', { text: t })));
    const body = table.createTBody();
    rows.forEach(r => {
      const s = sessionsBy.get(r.sessionId), t = tablesBy.get(s.tableId), sl = slotsBy.get(s.slotId);
      body.insertRow().append(...[fmtTime(r.createdAt), s.day, sl ? sl.label : s.slotId, t ? t.name : '—', s.system, r.first + ' ' + r.last, r.source === 'online' ? 'Online' : 'Banco', SEAT_LABEL[r.status]].map(v => h('td', { text: v })),
        h('td', {}, h('button', { type: 'button', class: 'secondary close-x', title: 'Cancella questa iscrizione', 'aria-label': 'Cancella l’iscrizione di ' + r.first + ' ' + r.last, onclick: () => purgeSeat(r, s), text: '✕' })));
    });
    $('#log').replaceChildren(rows.length ? table : h('p', { class: 'empty', text: 'Nessuna iscrizione per questo periodo.' }));
  }
  $('#stat-period').onchange = e => { ui.period = e.target.value; renderStats(); };
  $('#csv-export').onclick = () => {
    const head = ['Giorno', 'Fascia', 'Tavolo', 'Gioco', 'Avventura', 'Master', 'Stato sessione', 'Giocatore', 'Email', 'Telefono', 'Origine', 'Stato giocatore', 'Iscritto il', 'Presente dalle'];
    const lines = [head.map(csvCell).join(';')];
    S.seats.forEach(r => {
      const s = sessionsBy.get(r.sessionId); if (!s || (ui.period !== 'all' && s.day !== ui.period)) return;
      const t = tablesBy.get(s.tableId), sl = slotsBy.get(s.slotId);
      lines.push([s.day, sl ? sl.label : '', t ? t.name : '', s.system, s.title, s.master, STATUS_LABEL[s.status], r.first + ' ' + r.last, r.email, r.phone, r.source, SEAT_LABEL[r.status], r.createdAt, r.checkedInAt || ''].map(csvCell).join(';'));
    });
    const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: 'taverna-' + (ui.period === 'all' ? 'tutti-i-giorni' : ui.period) + '.csv' });
    document.body.append(a); a.click(); a.remove();
  };

  // ── Disegno generale ────────────────────────────────────────────────────────
  function renderAll() {
    renderBar();
    if (ui.tab === 'tavoli') renderTables();
    if (ui.tab === 'mappa') renderMap();
    if (ui.tab === 'master') renderMasters();
    if (ui.tab === 'registro') renderStats();
    if (sessDlg.open && ui.cur) {
      if (!tablesBy.has(ui.cur.tableId)) sessDlg.close();
      else { if (!ui.cur.sessionId) { const s = sessionFor(ui.cur.tableId, ui.cur.day, ui.cur.slotId); if (s) ui.cur.sessionId = s.id; } renderSessionPanel(); }
    }
  }

  showTab(location.hash);
  refresh(true);
  setInterval(() => { if (!document.hidden) refresh(false); }, 8000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
})();
