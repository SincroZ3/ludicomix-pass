/**
 * routes/taverna.js
 * ──────────────────────────────────────────────────────────────────
 * Taverna del Ciuchino Volante (area GDR): tavoli, sessioni per fascia oraria,
 * iscrizioni (online e al banco), mappa a griglia e dati per le statistiche.
 *
 * Staff (requireAuth + requireNotViewer):
 *   GET  /taverna                  -> redirect a /taverna/
 *   GET  /taverna/                 -> pagina (vista views/taverna.ejs)
 *   GET  /taverna/api/state        -> ?since=<rev>  stato completo (o {unchanged:true})
 *   POST /taverna/api/commit       -> { ops:[{t,op,id,data}] }
 *   GET  /taverna/api/export       -> backup JSON (organizer)
 *   POST /taverna/api/purge-seat    -> { id } cancella per sempre una singola iscrizione (organizer)
 *   POST /taverna/api/purge-session -> { id } cancella per sempre una sessione e le sue iscrizioni (organizer)
 * Pubbliche (senza login, con limite di richieste):
 *   GET  /taverna-iscrizioni               -> pagina di iscrizione
 *   GET  /taverna-iscrizioni/api/sessions  -> sessioni aperte con posti liberi (senza nomi)
 *   POST /taverna-iscrizioni/api/iscriviti -> { sessionId, first, last, email, phone }
 *   POST /taverna-iscrizioni/api/annulla   -> { token }
 *   GET  /taverna-iscrizioni/api/scena     -> sala 3D: tavoli, sessioni e occupanti anonimi (mai nomi)
 *   POST /taverna-iscrizioni/api/avatar    -> { token, avatar } cambia l'aspetto della propria figurina
 *   GET  /taverna-iscrizioni/classica      -> la pagina a elenco di prima (resta come ripiego)
 * Staff, in più: GET /taverna/sala -> la stessa sala 3D con il pannello di gestione.
 *   GET  /taverna-iscrizioni/api/bacheca   -> ultimi messaggi della bacheca della taverna (pubblici)
 *   POST /taverna-iscrizioni/api/bacheca   -> { author, text } lascia un messaggio
 *   POST /taverna/api/bacheca/del          -> (staff) { id } toglie un messaggio dalla bacheca
 *
 * Tipi di operazione (t): table | session | seat | master | config | slots ; op: put | del
 * Tabelle: taverna_tables, taverna_sessions, taverna_seats, taverna_slots, taverna_masters, taverna_meta.
 * Griglia: 1 cella = 50 cm. Un tavolo da 90x200 occupa 2x4 celle (4x2 se ruotato).
 * ──────────────────────────────────────────────────────────────────
 */
'use strict';

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const STATIC_DIR = path.join(__dirname, '..', 'taverna');
const TABLE_W = 2, TABLE_H = 4;
const SESSION_STATUS = ['programmata', 'in_corso', 'conclusa', 'annullata'];
const SEAT_STATUS = ['iscritto', 'presente', 'assente', 'annullato'];
const ACTIVE_SEAT = ['iscritto', 'presente'];
// Aspetto della figurina in sala: 8 cifre, nessun dato personale (stessa regola di public/taverna-sala/js/avatar.js)
const AVATAR_RE = /^[0-9a-z]{8,10}$/;
const anonKey = id => crypto.createHash('sha256').update('taverna-k:' + id).digest('hex').slice(0, 10);
const DEFAULT_SLOTS = [
  { id: 'mattina', label: 'Fascia mattina', start: '10:00', end: '14:00' },
  { id: 'pomeriggio', label: 'Fascia pomeriggio', start: '14:00', end: '19:30' },
];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function str(v, max, label, required) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new HttpError(400, 'Campo non valido: ' + label + '.');
  v = v.trim();
  if (required && !v) throw new HttpError(400, 'Campo obbligatorio: ' + label + '.');
  if (v.length > max) throw new HttpError(400, 'Campo troppo lungo: ' + label + '.');
  return v;
}
function cleanId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'Identificativo non valido.');
  return id;
}
function intIn(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, 'Valore non valido: ' + label + '.');
  return n;
}
function hhmm(v, label) {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new HttpError(400, 'Orario non valido: ' + label + '.');
  return v;
}
function dayStr(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, 'Data non valida.');
  return v;
}
const todayRome = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
const footprint = t => (t.rot === 90 ? { w: TABLE_H, h: TABLE_W } : { w: TABLE_W, h: TABLE_H });

module.exports = function registerTaverna(app, db, mw) {
  const { requireAuth, requireNotViewer, requireOrganizer, logAction } = mw;

  const dbAll = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r || [])));
  const dbGet = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
  const dbRun = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));

  const ready = (async () => {
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_meta (key TEXT PRIMARY KEY, value TEXT)`);
    await dbRun(`INSERT OR IGNORE INTO taverna_meta(key,value) VALUES('rev','0')`);
    await dbRun(`INSERT OR IGNORE INTO taverna_meta(key,value) VALUES('cols','24')`);
    await dbRun(`INSERT OR IGNORE INTO taverna_meta(key,value) VALUES('rows','16')`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_slots (id TEXT PRIMARY KEY, label TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_tables (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, seats INTEGER NOT NULL DEFAULT 6, gx INTEGER, gy INTEGER,
      rot INTEGER NOT NULL DEFAULT 0, notes TEXT, deleted INTEGER NOT NULL DEFAULT 0)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_sessions (
      id TEXT PRIMARY KEY, table_id TEXT NOT NULL, day TEXT NOT NULL, slot_id TEXT NOT NULL, system TEXT, title TEXT,
      master TEXT, seats INTEGER NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'programmata',
      online INTEGER NOT NULL DEFAULT 1, started_at TEXT, ended_at TEXT, deleted INTEGER NOT NULL DEFAULT 0)`);
    const sessCols = await dbAll(`PRAGMA table_info(taverna_sessions)`);
    if (!sessCols.some(c => c.name === 'min_age')) await dbRun(`ALTER TABLE taverna_sessions ADD COLUMN min_age INTEGER NOT NULL DEFAULT 0`);
    if (!sessCols.some(c => c.name === 'master_id')) await dbRun(`ALTER TABLE taverna_sessions ADD COLUMN master_id TEXT`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_masters (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, notes TEXT, created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_seats (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, first TEXT NOT NULL, last TEXT NOT NULL, email TEXT, phone TEXT,
      source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'iscritto', token TEXT, created_at TEXT NOT NULL,
      checked_in_at TEXT, created_by TEXT)`);
    const seatCols = await dbAll(`PRAGMA table_info(taverna_seats)`);
    if (!seatCols.some(c => c.name === 'avatar')) await dbRun(`ALTER TABLE taverna_seats ADD COLUMN avatar TEXT`);
    await dbRun(`CREATE TABLE IF NOT EXISTS taverna_board (id TEXT PRIMARY KEY, author TEXT, text TEXT NOT NULL, created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_taverna_board_created ON taverna_board(deleted, created_at)`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_taverna_sessions_day ON taverna_sessions(day, slot_id)`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_taverna_seats_session ON taverna_seats(session_id, status)`);
    await dbRun(`CREATE UNIQUE INDEX IF NOT EXISTS idx_taverna_seats_token ON taverna_seats(token)`);
    const n = await dbGet(`SELECT COUNT(*) AS n FROM taverna_slots`);
    if (!n.n) {
      for (let i = 0; i < DEFAULT_SLOTS.length; i++) {
        const s = DEFAULT_SLOTS[i];
        await dbRun(`INSERT INTO taverna_slots(id,label,start,end,sort) VALUES(?,?,?,?,?)`, [s.id, s.label, s.start, s.end, i]);
      }
    }
  })().catch(e => console.error('[taverna] errore creazione tabelle:', e.message));

  let queue = Promise.resolve();
  const exclusive = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };

  const getMeta = async k => (await dbGet(`SELECT value FROM taverna_meta WHERE key=?`, [k])).value;
  const getRev = async () => Number(await getMeta('rev'));

  // ── Stato ───────────────────────────────────────────────────────────────────
  async function loadAll() {
    const slots = (await dbAll(`SELECT id,label,start,end,sort FROM taverna_slots ORDER BY sort,start`));
    const tables = (await dbAll(`SELECT * FROM taverna_tables WHERE deleted=0 ORDER BY name`));
    const sessions = (await dbAll(`SELECT * FROM taverna_sessions WHERE deleted=0 ORDER BY day,slot_id`));
    const seats = (await dbAll(`SELECT * FROM taverna_seats`));
    const masters = (await dbAll(`SELECT * FROM taverna_masters WHERE deleted=0 ORDER BY name COLLATE NOCASE`));
    return {
      slots,
      masters: masters.map(m => ({ id: m.id, name: m.name, email: m.email || '', phone: m.phone || '', notes: m.notes || '', createdAt: m.created_at })),
      grid: { cols: Number(await getMeta('cols')), rows: Number(await getMeta('rows')) },
      tables: tables.map(t => ({ id: t.id, name: t.name, seats: t.seats, gx: t.gx, gy: t.gy, rot: t.rot, notes: t.notes || '' })),
      sessions: sessions.map(s => ({
        id: s.id, tableId: s.table_id, day: s.day, slotId: s.slot_id, system: s.system || '', title: s.title || '',
        master: s.master || '', seats: s.seats, notes: s.notes || '', status: s.status, online: !!s.online, minAge: s.min_age || 0, masterId: s.master_id || null,
        startedAt: s.started_at, endedAt: s.ended_at,
      })),
      seats: seats.map(r => ({
        id: r.id, sessionId: r.session_id, first: r.first, last: r.last, email: r.email || '', phone: r.phone || '',
        source: r.source, status: r.status, createdAt: r.created_at, checkedInAt: r.checked_in_at, createdBy: r.created_by || '',
        avatar: AVATAR_RE.test(r.avatar || '') ? r.avatar : '', k: anonKey(r.id),
      })),
    };
  }
  async function state(since) {
    await ready;
    const rev = await getRev();
    if (since && since === rev) return { rev, unchanged: true, now: new Date().toISOString() };
    return { rev, ...(await loadAll()), now: new Date().toISOString() };
  }

  function stampFrom(at, offline) {
    const now = Date.now();
    if (!offline || typeof at !== 'string') return new Date(now).toISOString();
    const t = Date.parse(at);
    if (!Number.isFinite(t) || t < now - 7 * 864e5) return new Date(now).toISOString();
    return new Date(Math.min(t, now)).toISOString();
  }

  // ── Applicazione operazioni ─────────────────────────────────────────────────
  async function applyOps(ops, user, stamp, opts = {}) {
    if (!Array.isArray(ops) || !ops.length) throw new HttpError(400, 'Nessuna operazione.');
    if (ops.length > 200) throw new HttpError(400, 'Troppe operazioni in un colpo solo.');
    const who = user.username || String(user.id || 'online');
    const now = new Date().toISOString();
    stamp = stamp || now;

    const slots = new Map((await dbAll(`SELECT * FROM taverna_slots`)).map(r => [r.id, { ...r }]));
    const tables = new Map((await dbAll(`SELECT * FROM taverna_tables`)).map(r => [r.id, { ...r, deleted: !!r.deleted }]));
    const sessions = new Map((await dbAll(`SELECT * FROM taverna_sessions`)).map(r => [r.id, { ...r, deleted: !!r.deleted, online: !!r.online }]));
    const seats = new Map((await dbAll(`SELECT * FROM taverna_seats`)).map(r => [r.id, { ...r }]));
    const masters = new Map((await dbAll(`SELECT * FROM taverna_masters`)).map(r => [r.id, { ...r, deleted: !!r.deleted }]));
    const grid = { cols: Number(await getMeta('cols')), rows: Number(await getMeta('rows')) };
    let slotsChanged = false, gridChanged = false;
    const dirty = { tables: new Set(), sessions: new Set(), seats: new Set(), masters: new Set() };
    const log = [];
    const created = [];

    const activeSeats = sid => { let n = 0; for (const s of seats.values()) if (s.session_id === sid && ACTIVE_SEAT.includes(s.status)) n++; return n; };
    const liveSessions = tid => [...sessions.values()].filter(s => s.table_id === tid && !s.deleted);

    function placementError(t) {
      if (t.gx === null || t.gx === undefined) return null;
      const f = footprint(t);
      if (t.gx < 0 || t.gy < 0 || t.gx + f.w > grid.cols || t.gy + f.h > grid.rows) return 'Il tavolo esce dalla griglia.';
      for (const o of tables.values()) {
        if (o.id === t.id || o.deleted || o.gx === null || o.gx === undefined) continue;
        const g = footprint(o);
        if (t.gx < o.gx + g.w && o.gx < t.gx + f.w && t.gy < o.gy + g.h && o.gy < t.gy + f.h) return 'Il tavolo si sovrappone a «' + o.name + '».';
      }
      return null;
    }

    for (const op of ops) {
      if (!op || typeof op !== 'object') throw new HttpError(400, 'Operazione non valida.');
      if (opts.public && !(op.t === 'seat' && op.op === 'put')) throw new HttpError(403, 'Operazione non consentita.');

      if (op.t === 'config' && op.op === 'put') {
        const d = op.data || {};
        grid.cols = intIn(d.cols, 8, 80, 'colonne');
        grid.rows = intIn(d.rows, 6, 60, 'righe');
        for (const t of tables.values()) {
          if (!t.deleted) { const e = placementError(t); if (e) throw new HttpError(409, 'La griglia è troppo piccola: ' + e); }
        }
        gridChanged = true;
        log.push('Griglia ' + grid.cols + 'x' + grid.rows);

      } else if (op.t === 'slots' && op.op === 'put') {
        const list = Array.isArray(op.data) ? op.data : null;
        if (!list || !list.length || list.length > 8) throw new HttpError(400, 'Fasce non valide.');
        const next = new Map();
        list.forEach((s, i) => {
          const id = cleanId(s && s.id);
          const start = hhmm(s.start, 'inizio'), end = hhmm(s.end, 'fine');
          if (end <= start) throw new HttpError(400, 'La fine della fascia deve seguire l’inizio.');
          next.set(id, { id, label: str(s.label, 60, 'nome fascia', true), start, end, sort: i });
        });
        for (const s of sessions.values()) {
          if (!s.deleted && !next.has(s.slot_id)) throw new HttpError(409, 'Una fascia con sessioni non può essere rimossa.');
        }
        slots.clear(); next.forEach((v, k) => slots.set(k, v));
        slotsChanged = true;
        log.push('Fasce orarie aggiornate');

      } else if (op.t === 'table' && op.op === 'put') {
        const id = cleanId(op.id), d = op.data || {};
        const old = tables.get(id);
        const rec = {
          id, name: str(d.name, 60, 'nome tavolo', true), seats: intIn(d.seats === undefined ? 6 : d.seats, 1, 30, 'posti'),
          notes: str(d.notes, 300, 'note'), rot: d.rot === 90 ? 90 : 0, deleted: false,
          gx: d.gx === null || d.gx === undefined ? null : intIn(d.gx, 0, 200, 'colonna'),
          gy: d.gy === null || d.gy === undefined ? null : intIn(d.gy, 0, 200, 'riga'),
        };
        if ((rec.gx === null) !== (rec.gy === null)) throw new HttpError(400, 'Posizione incompleta.');
        for (const o of tables.values()) {
          if (o.id !== id && !o.deleted && o.name.toLowerCase() === rec.name.toLowerCase()) throw new HttpError(409, 'Esiste già un tavolo con questo nome.');
        }
        const e = placementError(rec);
        if (e) throw new HttpError(409, e);
        tables.set(id, rec); dirty.tables.add(id);
        log.push((old && !old.deleted ? 'Modificato tavolo: ' : 'Aggiunto tavolo: ') + rec.name);

      } else if (op.t === 'table' && op.op === 'del') {
        const id = cleanId(op.id), old = tables.get(id);
        if (!old || old.deleted) throw new HttpError(409, 'Il tavolo è già stato eliminato.');
        for (const s of liveSessions(id)) {
          if (activeSeats(s.id) > 0) throw new HttpError(409, 'Il tavolo ha giocatori iscritti: spostali o annullali prima.');
        }
        for (const s of liveSessions(id)) { s.deleted = true; dirty.sessions.add(s.id); }
        tables.set(id, { ...old, deleted: true, gx: null, gy: null }); dirty.tables.add(id);
        log.push('Eliminato tavolo: ' + old.name);

      } else if (op.t === 'master' && op.op === 'put') {
        const id = cleanId(op.id), d = op.data || {};
        const old = masters.get(id);
        const rec = {
          id, name: str(d.name, 100, 'nome master', true), email: str(d.email, 160, 'email'), phone: str(d.phone, 40, 'telefono'),
          notes: str(d.notes, 400, 'note'), created_at: old ? old.created_at : now, deleted: false,
        };
        if (rec.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rec.email)) throw new HttpError(400, 'Email non valida.');
        for (const o of masters.values()) {
          if (o.id !== id && !o.deleted && o.name.toLowerCase() === rec.name.toLowerCase()) throw new HttpError(409, 'Esiste già un master con questo nome.');
        }
        masters.set(id, rec); dirty.masters.add(id);
        if (old && !old.deleted && old.name !== rec.name) {
          for (const s of sessions.values()) if (!s.deleted && s.master_id === id) { s.master = rec.name; dirty.sessions.add(s.id); }
        }
        log.push((old && !old.deleted ? 'Modificato master: ' : 'Aggiunto master: ') + rec.name);

      } else if (op.t === 'master' && op.op === 'del') {
        const id = cleanId(op.id), old = masters.get(id);
        if (!old || old.deleted) throw new HttpError(409, 'Il master è già stato eliminato.');
        masters.set(id, { ...old, deleted: true }); dirty.masters.add(id);
        for (const s of sessions.values()) if (!s.deleted && s.master_id === id) { s.master_id = null; dirty.sessions.add(s.id); }
        log.push('Eliminato master: ' + old.name);

      } else if (op.t === 'session' && op.op === 'put') {
        const id = cleanId(op.id), d = op.data || {};
        const old = sessions.get(id);
        const table = tables.get(cleanId(d.tableId));
        if (!table || table.deleted) throw new HttpError(409, 'Il tavolo non esiste più.');
        const slotId = cleanId(d.slotId);
        if (!slots.has(slotId)) throw new HttpError(409, 'Fascia oraria non valida.');
        let masterId = old ? old.master_id || null : null;
        if (d.masterId !== undefined) masterId = d.masterId === null || d.masterId === '' ? null : cleanId(d.masterId);
        else if (masterId && masters.get(masterId) && typeof d.master === 'string' && d.master.trim() &&
          d.master.trim().toLowerCase() !== masters.get(masterId).name.toLowerCase()) masterId = null;
        let masterName;
        if (masterId) {
          const m = masters.get(masterId);
          if (!m || m.deleted) throw new HttpError(409, 'Il master selezionato non è più in archivio.');
          masterName = m.name;
        } else masterName = str(d.master, 100, 'master', true);
        const rec = {
          id, table_id: table.id, day: dayStr(d.day), slot_id: slotId,
          system: str(d.system, 80, 'sistema di gioco', true), title: str(d.title, 160, 'titolo avventura'),
          master: masterName, master_id: masterId, seats: intIn(d.seats === undefined ? table.seats : d.seats, 1, 30, 'posti'),
          notes: str(d.notes, 400, 'note'), online: d.online !== false, deleted: false,
          min_age: d.minAge === undefined || d.minAge === null || d.minAge === '' ? (old ? old.min_age || 0 : 0) : intIn(d.minAge, 0, 99, 'età minima'),
          status: SESSION_STATUS.includes(d.status) ? d.status : (old ? old.status : 'programmata'),
          started_at: old ? old.started_at : null, ended_at: old ? old.ended_at : null,
        };
        if (old && old.deleted) throw new HttpError(409, 'La sessione è stata eliminata da un’altra postazione.');
        if (rec.seats < activeSeats(id)) throw new HttpError(409, 'I posti sono meno dei giocatori già iscritti.');
        if (rec.status !== 'annullata') {
          for (const o of sessions.values()) {
            if (o.id !== id && !o.deleted && o.status !== 'annullata' && o.table_id === rec.table_id && o.day === rec.day && o.slot_id === rec.slot_id) {
              throw new HttpError(409, 'Il tavolo ha già una sessione in questa fascia.');
            }
          }
        }
        if (rec.status === 'in_corso' && !rec.started_at) rec.started_at = stamp;
        if (rec.status === 'conclusa') { if (!rec.started_at) rec.started_at = stamp; if (!rec.ended_at) rec.ended_at = stamp; }
        if (rec.status === 'programmata' || rec.status === 'in_corso') rec.ended_at = null;
        if (rec.status === 'programmata') rec.started_at = null;
        sessions.set(id, rec); dirty.sessions.add(id);
        log.push((old ? 'Modificata sessione: ' : 'Nuova sessione: ') + (rec.title || rec.system) + ' (' + table.name + ', ' + rec.day + ')');

      } else if (op.t === 'session' && op.op === 'del') {
        const id = cleanId(op.id), old = sessions.get(id);
        if (!old || old.deleted) throw new HttpError(409, 'La sessione è già stata eliminata.');
        const liveSeats = activeSeats(id);
        if (liveSeats > 0 && old.status !== 'annullata') throw new HttpError(409, 'La sessione ha giocatori iscritti: annullala o rimuovi prima i giocatori.');
        // una sessione già annullata si toglie dalla vista anche se ha ancora iscritti: le loro iscrizioni vengono annullate
        for (const r of [...seats.values()]) {
          if (r.session_id === id && ACTIVE_SEAT.includes(r.status)) { seats.set(r.id, { ...r, status: 'annullato' }); dirty.seats.add(r.id); }
        }
        sessions.set(id, { ...old, deleted: true }); dirty.sessions.add(id);
        log.push('Eliminata sessione ' + old.day + (liveSeats ? ' (annullata, ' + liveSeats + ' iscrizioni annullate)' : ''));

      } else if (op.t === 'seat' && op.op === 'put') {
        const id = cleanId(op.id), d = op.data || {};
        const old = seats.get(id);
        if (!old) {
          const session = sessions.get(cleanId(d.sessionId));
          if (!session || session.deleted) throw new HttpError(409, 'La sessione non esiste più.');
          if (!['programmata', 'in_corso'].includes(session.status)) throw new HttpError(409, 'La sessione non accetta nuove iscrizioni.');
          if (opts.public) {
            if (!session.online || session.status !== 'programmata') throw new HttpError(409, 'Iscrizioni online chiuse per questa sessione.');
            if (session.day < todayRome()) throw new HttpError(409, 'La sessione è già passata.');
          }
          const first = str(d.first, 80, 'nome', true), last = str(d.last, 80, 'cognome', true);
          const email = str(d.email, 160, 'email'), phone = str(d.phone, 40, 'telefono');
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email non valida.');
          if (opts.public && !email) throw new HttpError(400, 'Inserisci un indirizzo email.');
          if (activeSeats(session.id) >= session.seats) throw new HttpError(409, 'Non ci sono più posti liberi a questo tavolo.');
          for (const s of seats.values()) {
            if (s.session_id === session.id && ACTIVE_SEAT.includes(s.status) &&
                s.first.toLowerCase() === first.toLowerCase() && s.last.toLowerCase() === last.toLowerCase()) {
              throw new HttpError(409, first + ' ' + last + ' è già iscritto a questo tavolo.');
            }
          }
          const status = !opts.public && d.status === 'presente' ? 'presente' : 'iscritto';
          const rec = {
            id, session_id: session.id, first, last, email, phone, source: opts.public ? 'online' : 'banco', status,
            token: crypto.randomBytes(16).toString('hex'), created_at: stamp, checked_in_at: status === 'presente' ? stamp : null, created_by: who,
            avatar: typeof d.avatar === 'string' && AVATAR_RE.test(d.avatar) ? d.avatar : '',
          };
          seats.set(id, rec); dirty.seats.add(id); created.push(rec);
          log.push('Iscrizione: ' + first + ' ' + last + ' (' + rec.source + ')');
        } else {
          const rec = { ...old };
          if (d.first !== undefined) rec.first = str(d.first, 80, 'nome', true);
          if (d.last !== undefined) rec.last = str(d.last, 80, 'cognome', true);
          if (d.email !== undefined) rec.email = str(d.email, 160, 'email');
          if (d.phone !== undefined) rec.phone = str(d.phone, 40, 'telefono');
          if (d.avatar !== undefined) {
            if (typeof d.avatar !== 'string' || (d.avatar !== '' && !AVATAR_RE.test(d.avatar))) throw new HttpError(400, 'Aspetto della figurina non valido.');
            rec.avatar = d.avatar;
          }
          if (d.status !== undefined) {
            if (!SEAT_STATUS.includes(d.status)) throw new HttpError(400, 'Stato non valido.');
            if (!ACTIVE_SEAT.includes(old.status) && ACTIVE_SEAT.includes(d.status)) {
              const session = sessions.get(old.session_id);
              if (!session || session.deleted || activeSeats(session.id) >= session.seats) throw new HttpError(409, 'Non ci sono più posti liberi a questo tavolo.');
            }
            rec.status = d.status;
            if (d.status === 'presente' && !rec.checked_in_at) rec.checked_in_at = stamp;
            if (d.status === 'iscritto') rec.checked_in_at = null;
          }
          seats.set(id, rec); dirty.seats.add(id);
          log.push('Giocatore ' + rec.first + ' ' + rec.last + ': ' + (d.avatar !== undefined && d.status === undefined ? 'cambiato aspetto della figurina' : rec.status));
        }

      } else if (op.t === 'seat' && op.op === 'del') {
        const id = cleanId(op.id), old = seats.get(id);
        if (!old) throw new HttpError(409, 'Iscrizione non trovata.');
        seats.set(id, { ...old, status: 'annullato' }); dirty.seats.add(id);
        log.push('Annullata iscrizione: ' + old.first + ' ' + old.last);

      } else {
        throw new HttpError(400, 'Operazione non consentita.');
      }
    }

    if (!log.length) return { rev: await getRev(), changed: false, created };

    const rev = (await getRev()) + 1;
    await dbRun('BEGIN');
    try {
      if (gridChanged) {
        await dbRun(`UPDATE taverna_meta SET value=? WHERE key='cols'`, [String(grid.cols)]);
        await dbRun(`UPDATE taverna_meta SET value=? WHERE key='rows'`, [String(grid.rows)]);
      }
      if (slotsChanged) {
        await dbRun(`DELETE FROM taverna_slots`);
        for (const s of slots.values()) await dbRun(`INSERT INTO taverna_slots(id,label,start,end,sort) VALUES(?,?,?,?,?)`, [s.id, s.label, s.start, s.end, s.sort]);
      }
      for (const id of dirty.tables) {
        const t = tables.get(id);
        await dbRun(`INSERT INTO taverna_tables(id,name,seats,gx,gy,rot,notes,deleted) VALUES(?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name, seats=excluded.seats, gx=excluded.gx, gy=excluded.gy,
          rot=excluded.rot, notes=excluded.notes, deleted=excluded.deleted`,
          [t.id, t.name, t.seats, t.gx, t.gy, t.rot, t.notes || '', t.deleted ? 1 : 0]);
      }
      for (const id of dirty.masters) {
        const m = masters.get(id);
        await dbRun(`INSERT INTO taverna_masters(id,name,email,phone,notes,created_at,deleted) VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, notes=excluded.notes, deleted=excluded.deleted`,
          [m.id, m.name, m.email || '', m.phone || '', m.notes || '', m.created_at, m.deleted ? 1 : 0]);
      }
      for (const id of dirty.sessions) {
        const s = sessions.get(id);
        await dbRun(`INSERT INTO taverna_sessions(id,table_id,day,slot_id,system,title,master,seats,notes,status,online,started_at,ended_at,deleted,min_age,master_id)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET table_id=excluded.table_id, day=excluded.day, slot_id=excluded.slot_id, system=excluded.system,
          title=excluded.title, master=excluded.master, seats=excluded.seats, notes=excluded.notes, status=excluded.status,
          online=excluded.online, started_at=excluded.started_at, ended_at=excluded.ended_at, deleted=excluded.deleted, min_age=excluded.min_age, master_id=excluded.master_id`,
          [s.id, s.table_id, s.day, s.slot_id, s.system, s.title, s.master, s.seats, s.notes || '', s.status, s.online ? 1 : 0, s.started_at, s.ended_at, s.deleted ? 1 : 0, s.min_age || 0, s.master_id || null]);
      }
      for (const id of dirty.seats) {
        const r = seats.get(id);
        await dbRun(`INSERT INTO taverna_seats(id,session_id,first,last,email,phone,source,status,token,created_at,checked_in_at,created_by,avatar)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET first=excluded.first, last=excluded.last, email=excluded.email, phone=excluded.phone,
          status=excluded.status, checked_in_at=excluded.checked_in_at, avatar=excluded.avatar`,
          [r.id, r.session_id, r.first, r.last, r.email || '', r.phone || '', r.source, r.status, r.token, r.created_at, r.checked_in_at, r.created_by, r.avatar || '']);
      }
      await dbRun(`UPDATE taverna_meta SET value=? WHERE key='rev'`, [String(rev)]);
      await dbRun('COMMIT');
    } catch (e) {
      await dbRun('ROLLBACK').catch(() => {});
      throw e;
    }
    log.slice(0, 20).forEach(d => logAction(user.id || null, 'TAVERNA', 'taverna', null, d));
    return { rev, changed: true, created };
  }

  const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await ready; res.json(await fn(req, res)); }
    catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
      console.error('[taverna]', e);
      res.status(500).json({ error: 'Errore interno del server.' });
    }
  };

  // ── Iscrizioni pubbliche ────────────────────────────────────────────────────
  // In fiera molti telefoni condividono lo stesso indirizzo (wifi): limiti larghi in lettura, più stretti in scrittura
  const limiter = max => rateLimit({
    windowMs: 10 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Troppe richieste. Riprova fra qualche minuto.' },
    validate: { xForwardedForHeader: false },
  });
  const publicRead = limiter(600), publicWrite = limiter(60), boardWrite = limiter(20);

  async function publicSessions() {
    const all = await loadAll();
    const today = todayRome();
    const slotMap = new Map(all.slots.map(s => [s.id, s]));
    const tableMap = new Map(all.tables.map(t => [t.id, t]));
    const taken = new Map();
    all.seats.forEach(r => { if (ACTIVE_SEAT.includes(r.status)) taken.set(r.sessionId, (taken.get(r.sessionId) || 0) + 1); });
    return all.sessions
      .filter(s => s.online && s.status === 'programmata' && s.day >= today && tableMap.has(s.tableId) && slotMap.has(s.slotId))
      .map(s => ({
        id: s.id, day: s.day, slotId: s.slotId, slotLabel: slotMap.get(s.slotId).label,
        start: slotMap.get(s.slotId).start, end: slotMap.get(s.slotId).end,
        system: s.system, title: s.title, master: s.master, notes: s.notes, minAge: s.minAge || 0, tableName: tableMap.get(s.tableId).name,
        seats: s.seats, free: Math.max(0, s.seats - (taken.get(s.id) || 0)),
      }))
      .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start) || a.tableName.localeCompare(b.tableName, 'it'));
  }

  // Sala 3D: tutto ciò che serve a disegnare la taverna, senza alcun dato personale.
  // Gli occupanti sono solo { k: chiave anonima, a: aspetto }; k non è il codice di annullamento.
  async function publicScene() {
    const all = await loadAll();
    const today = todayRome();
    const slotMap = new Map(all.slots.map(s => [s.id, s]));
    const tableMap = new Map(all.tables.map(t => [t.id, t]));
    const occ = new Map();
    all.seats.filter(r => ACTIVE_SEAT.includes(r.status)).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id))
      .forEach(r => { if (!occ.has(r.sessionId)) occ.set(r.sessionId, []); occ.get(r.sessionId).push({ k: r.k, a: r.avatar }); });
    const sessions = all.sessions
      .filter(s => s.online && ['programmata', 'in_corso', 'conclusa'].includes(s.status) && s.day >= today && tableMap.has(s.tableId) && slotMap.has(s.slotId))
      .map(s => {
        const slot = slotMap.get(s.slotId), list = occ.get(s.id) || [];
        return {
          id: s.id, tableId: s.tableId, tableName: tableMap.get(s.tableId).name, day: s.day, slotId: s.slotId, slotLabel: slot.label, start: slot.start, end: slot.end,
          system: s.system, title: s.title, master: s.master, notes: s.notes, minAge: s.minAge || 0, status: s.status,
          seats: s.seats, free: Math.max(0, s.seats - list.length), masterAvatar: '', occupants: list.slice(0, s.seats),
        };
      })
      .sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start) || a.tableName.localeCompare(b.tableName, 'it', { numeric: true }));
    const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).split(' ');
    return {
      now: { day: parts[0], time: parts[1] }, grid: all.grid, slots: all.slots.map(s => ({ id: s.id, label: s.label, start: s.start, end: s.end })),
      tables: all.tables.filter(t => t.gx !== null && t.gx !== undefined).map(t => ({ id: t.id, name: t.name, seats: t.seats, gx: t.gx, gy: t.gy, rot: t.rot })),
      sessions,
    };
  }

  // Nuova pagina con la sala 3D; quella a elenco di prima resta raggiungibile come ripiego.
  app.get('/taverna-iscrizioni', (req, res) => res.render('taverna-sala', { mode: 'public' }));
  app.get('/taverna-iscrizioni/classica', (req, res) => res.render('taverna-iscrizioni'));
  app.get('/taverna-iscrizioni/api/scena', publicRead, handle(async () => publicScene()));
  app.get('/taverna-iscrizioni/api/sessions', publicRead, handle(async () => ({ sessions: await publicSessions() })));
  app.post('/taverna-iscrizioni/api/iscriviti', publicWrite, handle(async (req) => {
    const b = req.body || {};
    if (b.website) throw new HttpError(400, 'Richiesta non valida.'); // campo trappola anti-bot
    const id = crypto.randomBytes(9).toString('hex');
    const out = await exclusive(() => applyOps(
      [{ t: 'seat', op: 'put', id, data: { sessionId: b.sessionId, first: b.first, last: b.last, email: b.email, phone: b.phone } }],
      { username: 'online' }, null, { public: true }));
    const rec = out.created[0];
    require('../helpers/mail-hooks').tavernaIscrizione(db, rec);
    return { ok: true, token: rec.token, first: rec.first, last: rec.last, k: anonKey(rec.id) };
  }));
  // Bacheca della taverna: messaggi pubblici e anonimi (nome o soprannome facoltativo). Lo staff può toglierli.
  const BOARD_LINKS = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|it|ru|xyz|info|biz|top|click)\b)/i;
  app.get('/taverna-iscrizioni/api/bacheca', publicRead, handle(async (req, res) => {
    await ready;
    res.set('Cache-Control', 'no-store');
    const rows = await dbAll(`SELECT id, author, text, created_at FROM taverna_board WHERE deleted=0 ORDER BY created_at DESC, id DESC LIMIT 60`);
    return { items: rows.map(r => ({ id: r.id, author: r.author || '', text: r.text, at: r.created_at })) };
  }));
  app.post('/taverna-iscrizioni/api/bacheca', boardWrite, handle(async (req) => {
    await ready;
    const b = req.body || {};
    if (b.website) throw new HttpError(400, 'Richiesta non valida.'); // campo trappola anti-bot
    const clean = s => String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    const author = clean(str(b.author, 60, 'nome')).slice(0, 24);
    const text = clean(str(b.text, 600, 'messaggio', true));
    if (text.length < 2) throw new HttpError(400, 'Scrivi un messaggio un po’ più lungo.');
    if (text.length > 200) throw new HttpError(400, 'Il messaggio può avere al massimo 200 caratteri.');
    if (BOARD_LINKS.test(text) || BOARD_LINKS.test(author)) throw new HttpError(400, 'Niente indirizzi web nei messaggi, grazie.');
    const last = await dbGet(`SELECT text FROM taverna_board WHERE deleted=0 ORDER BY created_at DESC, id DESC LIMIT 1`);
    if (last && last.text === text) throw new HttpError(409, 'Questo messaggio è già sulla bacheca.');
    const item = { id: crypto.randomBytes(6).toString('hex'), author, text, at: new Date().toISOString() };
    await dbRun(`INSERT INTO taverna_board(id, author, text, created_at, deleted) VALUES(?,?,?,?,0)`, [item.id, item.author, item.text, item.at]);
    return { ok: true, item };
  }));
  app.post('/taverna-iscrizioni/api/avatar', publicWrite, handle(async (req) => {
    const b = req.body || {};
    const token = typeof b.token === 'string' ? b.token : '';
    if (!/^[a-f0-9]{32}$/.test(token)) throw new HttpError(400, 'Codice non valido.');
    if (typeof b.avatar !== 'string' || !AVATAR_RE.test(b.avatar)) throw new HttpError(400, 'Aspetto della figurina non valido.');
    const row = await dbGet(`SELECT id, status FROM taverna_seats WHERE token=?`, [token]);
    if (!row || !ACTIVE_SEAT.includes(row.status)) throw new HttpError(404, 'Iscrizione non trovata.');
    await exclusive(() => applyOps([{ t: 'seat', op: 'put', id: row.id, data: { avatar: b.avatar } }], { username: 'online' }, null, {}));
    return { ok: true };
  }));
  app.post('/taverna-iscrizioni/api/annulla', publicWrite, handle(async (req) => {
    const token = typeof (req.body || {}).token === 'string' ? req.body.token : '';
    if (!/^[a-f0-9]{32}$/.test(token)) throw new HttpError(400, 'Codice non valido.');
    const row = await dbGet(`SELECT id, status FROM taverna_seats WHERE token=?`, [token]);
    if (!row) throw new HttpError(404, 'Iscrizione non trovata.');
    if (row.status === 'annullato') return { ok: true };
    await exclusive(() => applyOps([{ t: 'seat', op: 'del', id: row.id }], { username: 'online' }, null, {}));
    return { ok: true };
  }));

  // ── Router staff ────────────────────────────────────────────────────────────
  const router = express.Router();
  router.use(requireAuth, requireNotViewer);

  router.get('/api/state', handle(req => state(parseInt(req.query.since, 10) || 0)));
  router.post('/api/commit', handle(async (req) => {
    const payload = req.body || {};
    const user = req.session.user;
    const stamp = stampFrom(payload.at, payload.offline === true);
    const result = await exclusive(() => applyOps(payload.ops, user, stamp));
    return { ...(await state(0)), changed: result.changed };
  }));
  router.get('/api/export', requireOrganizer, handle(async (req, res) => {
    const d = await loadAll();
    res.set('Content-Disposition', 'attachment; filename="taverna-backup-' + new Date().toISOString().slice(0, 10) + '.json"');
    return { format: 'taverna-backup', version: 2, exportedAt: new Date().toISOString(), ...d };
  }));

  // Moderazione della bacheca: lo staff toglie un messaggio (resta nel database, ma non si vede più).
  router.post('/api/bacheca/del', handle(async (req) => {
    const id = cleanId((req.body || {}).id);
    const r = await dbGet(`SELECT id, author, text FROM taverna_board WHERE id=?`, [id]);
    if (!r) throw new HttpError(404, 'Messaggio non trovato.');
    await dbRun(`UPDATE taverna_board SET deleted=1 WHERE id=?`, [id]);
    logAction(req.session.user.id || null, 'TAVERNA', 'taverna', null, 'Tolto dalla bacheca il messaggio di ' + (r.author || 'anonimo') + ': ' + String(r.text).slice(0, 60));
    return { ok: true };
  }));

  // Cancellazione definitiva di una singola iscrizione (per togliere i test dal registro). Solo organizzatori.
  router.post('/api/purge-seat', requireOrganizer, handle(async (req) => {
    const id = cleanId((req.body || {}).id);
    const user = req.session.user;
    await exclusive(async () => {
      const r = await dbGet(`SELECT * FROM taverna_seats WHERE id=?`, [id]);
      if (!r) throw new HttpError(404, 'Iscrizione non trovata.');
      const rev = (await getRev()) + 1;
      await dbRun('BEGIN');
      try {
        await dbRun(`DELETE FROM taverna_seats WHERE id=?`, [id]);
        await dbRun(`UPDATE taverna_meta SET value=? WHERE key='rev'`, [String(rev)]);
        await dbRun('COMMIT');
      } catch (e) {
        await dbRun('ROLLBACK').catch(() => {});
        throw e;
      }
      logAction(user.id || null, 'TAVERNA', 'taverna', null, 'Cancellata definitivamente l’iscrizione di ' + r.first + ' ' + r.last);
    });
    return await state(0);
  }));

  // Cancellazione definitiva di una singola sessione e di tutte le sue iscrizioni (per togliere i test dalle statistiche).
  // Solo organizzatori; non si può annullare.
  router.post('/api/purge-session', requireOrganizer, handle(async (req) => {
    const id = cleanId((req.body || {}).id);
    const user = req.session.user;
    const info = await exclusive(async () => {
      const s = await dbGet(`SELECT * FROM taverna_sessions WHERE id=?`, [id]);
      if (!s) throw new HttpError(404, 'Sessione non trovata.');
      const n = (await dbGet(`SELECT COUNT(*) AS n FROM taverna_seats WHERE session_id=?`, [id])).n;
      const rev = (await getRev()) + 1;
      await dbRun('BEGIN');
      try {
        await dbRun(`DELETE FROM taverna_seats WHERE session_id=?`, [id]);
        await dbRun(`DELETE FROM taverna_sessions WHERE id=?`, [id]);
        await dbRun(`UPDATE taverna_meta SET value=? WHERE key='rev'`, [String(rev)]);
        await dbRun('COMMIT');
      } catch (e) {
        await dbRun('ROLLBACK').catch(() => {});
        throw e;
      }
      logAction(user.id || null, 'TAVERNA', 'taverna', null, 'Cancellata definitivamente la sessione ' + s.day + ' (' + (s.title || s.system || '') + ') con ' + n + ' iscrizioni');
      return { removedSeats: n };
    });
    return { ...(await state(0)), ...info };
  }));

  router.get('/sala', (req, res) => { res.set('Cache-Control', 'no-cache'); res.render('taverna-sala', { mode: 'staff' }); });
  router.get('/', (req, res) => {
    if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, '/taverna/');
    res.set('Cache-Control', 'no-cache');
    res.render('taverna');
  });
  router.use(express.static(STATIC_DIR, {
    index: false, dotfiles: 'ignore',
    setHeaders: (res) => { res.set('Cache-Control', 'no-cache'); res.set('X-Content-Type-Options', 'nosniff'); },
  }));

  app.use('/taverna', router);
};
