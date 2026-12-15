// Taverna 3D: collegamento al portale.
// Pubblico: usa le stesse chiamate della pagina di iscrizione di sempre, più la "scena" anonima.
// Staff: legge lo stato completo di /taverna/api/state e scrive con /taverna/api/commit.
// Gli errori "attesi" (messaggi del server) arrivano con expected = true e un testo già pronto.

const STAFF = document.body.dataset.mode === 'staff';
const ACTIVE = ['iscritto', 'presente'];
const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

async function call(url, body) {
  let r;
  try {
    r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  } catch (e) { throw new Error('Errore di rete. Riprova.'); }
  let data = {};
  try { data = await r.json(); } catch (e) { /* risposta non JSON */ }
  if (r.status === 401 || r.status === 403 || (STAFF && r.redirected)) { const e = new Error('Sessione scaduta: ricarica la pagina e accedi di nuovo.'); e.expected = true; throw e; }
  if (!r.ok) { const e = new Error(data.error || 'Errore di rete. Riprova.'); e.expected = r.status >= 400 && r.status < 500; throw e; }
  return data;
}

// ── staff: dallo stato del portale alla forma usata dalla sala ───────────────
let raw = null; // ultimo stato ricevuto, serve per completare i dati delle sessioni quando si cambia solo lo stato

function staffScene(st) {
  raw = st;
  const slots = new Map(st.slots.map(s => [s.id, s])), tables = new Map(st.tables.map(t => [t.id, t]));
  const bySession = new Map();
  st.seats.forEach(r => { if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []); bySession.get(r.sessionId).push(r); });
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).split(' ');
  const sessions = st.sessions.filter(s => s.status !== 'annullata' && tables.has(s.tableId) && slots.has(s.slotId)).map(s => {
    const slot = slots.get(s.slotId), all = (bySession.get(s.id) || []).slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id));
    const live = all.filter(r => ACTIVE.includes(r.status));
    return {
      id: s.id, tableId: s.tableId, tableName: tables.get(s.tableId).name, day: s.day, slotId: s.slotId, slotLabel: slot.label, start: slot.start, end: slot.end,
      system: s.system, title: s.title, master: s.master, notes: s.notes, minAge: s.minAge || 0, status: s.status, online: s.online,
      seats: s.seats, free: Math.max(0, s.seats - live.length), masterAvatar: '',
      occupants: live.slice(0, s.seats).map(r => ({ k: r.k, a: r.avatar })),
      players: all.filter(r => r.status !== 'annullato').map(r => ({ id: r.id, k: r.k, first: r.first, last: r.last, status: r.status, source: r.source })),
    };
  });
  return {
    now: { day: parts[0], time: parts[1] }, grid: st.grid, slots: st.slots.map(s => ({ id: s.id, label: s.label, start: s.start, end: s.end })),
    tables: st.tables.filter(t => t.gx !== null && t.gx !== undefined).map(t => ({ id: t.id, name: t.name, seats: t.seats, gx: t.gx, gy: t.gy, rot: t.rot })),
    sessions,
  };
}

// La sala manda solo ciò che cambia (lo stato di una sessione, un giocatore da aggiungere o togliere):
// qui si completa con i dati che il portale richiede.
function toPortalOps(ops) {
  return ops.map(o => {
    if (o.t === 'session' && o.op === 'put') {
      const s = raw && raw.sessions.find(x => x.id === o.id);
      if (!s) { const e = new Error('Sessione non trovata: aggiorna la pagina.'); e.expected = true; throw e; }
      return { t: 'session', op: 'put', id: o.id, data: { tableId: s.tableId, day: s.day, slotId: s.slotId, system: s.system, title: s.title, master: s.master, masterId: s.masterId || null,
        seats: s.seats, notes: s.notes, online: s.online, minAge: s.minAge, status: s.status, ...o.data } };
    }
    if (o.t === 'seat' && o.op === 'put' && !o.id) return { t: 'seat', op: 'put', id: uid(), data: o.data };
    return o;
  });
}

export const api = {
  async publicScene() { return call('/taverna-iscrizioni/api/scena'); },
  async staffScene() { return staffScene(await call('/taverna/api/state?since=0')); },
  async join(body) { return call('/taverna-iscrizioni/api/iscriviti', body); },
  async cancel({ token }) { return call('/taverna-iscrizioni/api/annulla', { token }); },
  async setAvatar({ token, avatar }) { return call('/taverna-iscrizioni/api/avatar', { token, avatar }); },
  async commit(ops) { return call('/taverna/api/commit', { ops: toPortalOps(ops) }); },
};
