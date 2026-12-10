/**
 * routes/ludosteria.js
 * ──────────────────────────────────────────────────────────────────
 * Ludosteria (gestione prestiti ludoteca) integrata nel portale.
 *
 * L'interfaccia è statica (cartella /ludosteria, fuori da /public per non essere
 * raggiungibile senza login). I dati (catalogo giochi e prestiti) sono condivisi
 * fra tutte le postazioni e salvati nel database SQLite del portale.
 *
 * Route (tutte dietro requireAuth + requireNotViewer):
 *   GET  /ludosteria                -> redirect a /ludosteria/
 *   GET  /ludosteria/               -> app (vista views/ludosteria.ejs) e file statici
 *   GET  /ludosteria/api/state      -> ?since=<rev>  variazioni dalla revisione indicata (0 = tutto)
 *   POST /ludosteria/api/commit     -> { ops:[{t:'game'|'loan', op:'put'|'del', id, data}] }
 *   POST /ludosteria/api/import     -> importa dati dal localStorage di un browser (admin/organizer)
 *   GET  /ludosteria/api/export     -> backup completo JSON (admin/organizer)
 *   GET  /ludosteria/api/bgg        -> proxy BoardGameGeek (richiede BGG_API_TOKEN)
 *
 * Tabelle: ludoteca_games, ludoteca_loans, ludoteca_meta (contatore revisioni).
 * Le regole (copie disponibili, rientro già registrato, ID BGG unico, ecc.) sono
 * verificate qui sul server, in modo che due postazioni non si sovrappongano.
 * Gli orari di prestito/rientro sono messi dal server, non dal dispositivo.
 *
 * I POST usano Content-Type text/plain (corpo JSON): così non passano dal parser
 * globale express.json() (limite 100 kB) e possiamo accettare corpi più grandi.
 *
 * Variabili d'ambiente:
 *   BGG_API_TOKEN  (opzionale) token applicazione BoardGameGeek.
 * ──────────────────────────────────────────────────────────────────
 */

const express = require('express');
const path = require('path');

const STATIC_DIR = path.join(__dirname, '..', 'ludosteria');
const BGG_CACHE_TTL = 24 * 60 * 60 * 1000;
const BGG_CACHE_MAX = 500;
const bggCache = new Map();

const GAME_FIELDS = ['bggId', 'title', 'genre', 'author', 'publisher', 'owner', 'explainer', 'year', 'min', 'max', 'age', 'minutes', 'image'];
const MAX_TEXT = 500;
const MAX_IMAGE = 800000;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ── Validazione ──────────────────────────────────────────────────────────────
function str(value, max, label, required) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new HttpError(400, 'Campo non valido: ' + label + '.');
  value = value.trim();
  if (required && !value) throw new HttpError(400, 'Campo obbligatorio: ' + label + '.');
  if (value.length > max) throw new HttpError(400, 'Campo troppo lungo: ' + label + '.');
  return value;
}

// Identificativo riservato ai prestiti di giochi non ancora inseriti nell'elenco
const OTHER_ID = '__altro__';

function cleanId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'Identificativo non valido.');
  return id;
}

function cleanGame(raw, id) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Scheda gioco non valida.');
  const game = { id };
  for (const f of GAME_FIELDS) {
    game[f] = str(raw[f], f === 'image' ? MAX_IMAGE : MAX_TEXT, f, f === 'title');
  }
  if (game.bggId && !/^\d{1,9}$/.test(game.bggId)) throw new HttpError(400, 'ID BGG non valido.');
  if (game.year && !/^-?\d{1,5}$/.test(game.year)) throw new HttpError(400, 'Anno non valido.');
  for (const f of ['min', 'max', 'age', 'minutes']) {
    if (game[f] && !/^\d{1,5}$/.test(game[f])) throw new HttpError(400, 'Valore non valido: ' + f + '.');
  }
  if (game.image && !(/^https:\/\//i.test(game.image) ||
      /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(game.image))) {
    throw new HttpError(400, 'Immagine non valida.');
  }
  const copies = Number(raw.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > 999) throw new HttpError(400, 'Numero di copie non valido.');
  game.copies = copies;
  return game;
}

function isoOrNull(value, label) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new HttpError(400, 'Data non valida: ' + label + '.');
  return new Date(value).toISOString();
}

module.exports = function registerLudosteria(app, db, mw) {
  const { requireAuth, requireNotViewer, requireOrganizer, logAction } = mw;

  // ── Helper DB ──────────────────────────────────────────────────────────────
  const dbAll = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r || [])));
  const dbGet = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
  const dbRun = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));

  // ── Tabelle ────────────────────────────────────────────────────────────────
  const ready = (async () => {
    await dbRun(`CREATE TABLE IF NOT EXISTS ludoteca_games (
      id TEXT PRIMARY KEY, bgg_id TEXT, copies INTEGER NOT NULL, data TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0, updated_by TEXT, updated_at TEXT)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS ludoteca_loans (
      id TEXT PRIMARY KEY, game_id TEXT, out_at TEXT NOT NULL, in_at TEXT, data TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 0)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS ludoteca_meta (key TEXT PRIMARY KEY, value TEXT)`);
    await dbRun(`INSERT OR IGNORE INTO ludoteca_meta(key,value) VALUES('rev','0')`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_ludoteca_games_rev ON ludoteca_games(rev)`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_ludoteca_loans_rev ON ludoteca_loans(rev)`);
    await dbRun(`CREATE INDEX IF NOT EXISTS idx_ludoteca_loans_game ON ludoteca_loans(game_id, in_at)`);
  })().catch(e => console.error('[ludosteria] errore creazione tabelle:', e.message));

  // Una sola scrittura alla volta: le verifiche e le scritture restano coerenti.
  let queue = Promise.resolve();
  const exclusive = fn => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  const getRev = async () => Number((await dbGet(`SELECT value FROM ludoteca_meta WHERE key='rev'`)).value);

  async function delta(since) {
    const rev = await getRev();
    const full = since <= 0 || since > rev; // since > rev: database ripristinato, il client riparte da zero
    const from = full ? 0 : since;
    const games = (await dbAll(`SELECT id, deleted, data FROM ludoteca_games WHERE rev > ? ${full ? 'AND deleted = 0' : ''}`, [from]))
      .map(r => ({ id: r.id, deleted: !!r.deleted, data: r.deleted ? null : JSON.parse(r.data) }));
    const loans = (await dbAll(`SELECT id, data FROM ludoteca_loans WHERE rev > ?`, [from]))
      .map(r => ({ id: r.id, data: JSON.parse(r.data) }));
    return { rev, full, games, loans, now: new Date().toISOString() };
  }

  // Orario da registrare per un'operazione. Se arriva dalla coda offline (offline=true) si usa l'ora in cui è
  // stata fatta davvero (già corretta dal client con lo scarto rispetto all'orologio del server), purché
  // non sia nel futuro né più vecchia di 7 giorni; altrimenti vale l'ora del server.
  function stampFrom(at, offline) {
    const now = Date.now();
    if (!offline || typeof at !== 'string') return new Date(now).toISOString();
    const t = Date.parse(at);
    if (!Number.isFinite(t) || t < now - 7 * 864e5) return new Date(now).toISOString();
    return new Date(Math.min(t, now)).toISOString();
  }

  // ── Applicazione di un blocco di operazioni ─────────────────────────────────
  async function applyOps(ops, user, stamp) {
    if (!Array.isArray(ops) || !ops.length) throw new HttpError(400, 'Nessuna operazione.');
    if (ops.length > 300) throw new HttpError(400, 'Troppe operazioni in un colpo solo.');
    const who = user.username || String(user.id);
    const now = new Date().toISOString();
    stamp = stamp || now;

    // Stato attuale in memoria (tabelle piccole: giochi e prestiti dell'evento)
    const games = new Map((await dbAll(`SELECT id, bgg_id, copies, data, deleted FROM ludoteca_games`))
      .map(r => [r.id, { id: r.id, bggId: r.bgg_id || '', copies: r.copies, deleted: !!r.deleted, data: JSON.parse(r.data) }]));
    const loans = new Map((await dbAll(`SELECT id, game_id, in_at, data FROM ludoteca_loans`))
      .map(r => [r.id, { id: r.id, gameId: r.game_id, inAt: r.in_at, data: JSON.parse(r.data) }]));
    const active = id => { let n = 0; for (const l of loans.values()) if (l.gameId === id && !l.inAt) n++; return n; };

    const writes = { games: new Map(), loans: new Map() };
    const log = [];

    for (const op of ops) {
      if (!op || typeof op !== 'object') throw new HttpError(400, 'Operazione non valida.');
      const id = cleanId(op.id);

      if (op.t === 'game' && op.op === 'put') {
        const game = cleanGame(op.data, id);
        const old = games.get(id);
        if (old && old.deleted) throw new HttpError(409, 'Il gioco è stato eliminato da un’altra postazione.');
        const existing = old || null;
        if (game.bggId) {
          for (const g of games.values()) {
            if (g.id !== id && !g.deleted && g.bggId === game.bggId) throw new HttpError(409, 'Questo ID BGG è già presente nella ludoteca.');
          }
        }
        if (existing && game.copies < active(id)) throw new HttpError(409, 'Il numero di copie è inferiore ai prestiti in corso.');
        const rec = { id, bggId: game.bggId, copies: game.copies, deleted: false, data: game };
        games.set(id, rec);
        writes.games.set(id, rec);
        log.push((existing ? 'Modificato gioco: ' : 'Aggiunto gioco: ') + game.title);

      } else if (op.t === 'game' && op.op === 'del') {
        const old = games.get(id);
        if (!old || old.deleted) throw new HttpError(409, 'Il gioco è già stato eliminato.');
        if (active(id) > 0) throw new HttpError(409, 'Registra il rientro di tutte le copie prima di eliminare il gioco.');
        const rec = { ...old, deleted: true };
        games.set(id, rec);
        writes.games.set(id, rec);
        log.push('Eliminato gioco: ' + (old.data.title || id));

      } else if (op.t === 'loan' && op.op === 'put') {
        const old = loans.get(id);
        if (!old) {
          const raw = op.data || {};
          let gameId, title, other = false;
          if (raw.gameId === OTHER_ID) {
            // Gioco fisicamente presente ma non ancora in elenco: nessun controllo sulle copie
            gameId = OTHER_ID; title = str(raw.title, 200, 'nome del gioco', true); other = true;
          } else {
            const game = games.get(cleanId(raw.gameId));
            if (!game || game.deleted) throw new HttpError(409, 'Il gioco non esiste più.');
            if (game.copies - active(game.id) <= 0) throw new HttpError(409, 'Il gioco non ha copie disponibili.');
            gameId = game.id; title = game.data.title;
          }
          const loan = {
            id, gameId, title,
            first: str(raw.first, 80, 'nome', true), last: str(raw.last, 80, 'cognome', true),
            outAt: stamp, inAt: null, outBy: who,
          };
          if (other) loan.uncategorized = true;
          const rec = { id, gameId, inAt: null, data: loan };
          loans.set(id, rec);
          writes.loans.set(id, rec);
          log.push('Prestito: ' + loan.title + ' a ' + loan.first + ' ' + loan.last);
        } else {
          // Un prestito esistente può solo essere chiuso (rientro). Il resto non si modifica.
          const wantsReturn = op.data && op.data.inAt;
          if (!wantsReturn) continue;
          if (old.inAt) throw new HttpError(409, 'Rientro già registrato.');
          const inAt = stamp < old.data.outAt ? old.data.outAt : stamp;
          const loan = { ...old.data, inAt, inBy: who };
          const rec = { id, gameId: old.gameId, inAt, data: loan };
          loans.set(id, rec);
          writes.loans.set(id, rec);
          log.push('Rientro: ' + loan.title + ' da ' + loan.first + ' ' + loan.last);
        }

      } else {
        throw new HttpError(400, 'Operazione non consentita.');
      }
    }

    if (!writes.games.size && !writes.loans.size) return { rev: await getRev(), changed: false };

    const rev = (await getRev()) + 1;
    for (const g of writes.games.values()) {
      await dbRun(`INSERT INTO ludoteca_games(id,bgg_id,copies,data,deleted,rev,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET bgg_id=excluded.bgg_id, copies=excluded.copies, data=excluded.data,
          deleted=excluded.deleted, rev=excluded.rev, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
        [g.id, g.bggId || null, g.copies, JSON.stringify(g.data), g.deleted ? 1 : 0, rev, who, now]);
    }
    for (const l of writes.loans.values()) {
      await dbRun(`INSERT INTO ludoteca_loans(id,game_id,out_at,in_at,data,rev) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET in_at=excluded.in_at, data=excluded.data, rev=excluded.rev`,
        [l.id, l.gameId, l.data.outAt, l.inAt, JSON.stringify(l.data), rev]);
    }
    await dbRun(`UPDATE ludoteca_meta SET value=? WHERE key='rev'`, [String(rev)]);
    log.slice(0, 20).forEach(d => logAction(user.id, 'LUDOSTERIA', 'ludosteria', null, d));
    return { rev, changed: true };
  }

  // ── Importazione dati dal localStorage di un browser ─────────────────────────
  async function importLegacy(payload, user) {
    const inGames = Array.isArray(payload && payload.games) ? payload.games : [];
    const inLoans = Array.isArray(payload && payload.loans) ? payload.loans : [];
    if (inGames.length > 5000 || inLoans.length > 50000) throw new HttpError(400, 'Troppi dati da importare.');
    const who = user.username || String(user.id);
    const now = new Date().toISOString();

    const games = new Map((await dbAll(`SELECT id, bgg_id, deleted FROM ludoteca_games`)).map(r => [r.id, r]));
    const bggIds = new Set([...games.values()].filter(g => !g.deleted && g.bgg_id).map(g => g.bgg_id));
    const loanIds = new Set((await dbAll(`SELECT id FROM ludoteca_loans`)).map(r => r.id));

    const newGames = [], newLoans = [];
    let skippedGames = 0, skippedLoans = 0;
    let invalid = 0;
    for (const raw of inGames) {
      let id, game;
      try { id = cleanId(raw && raw.id); game = cleanGame(raw, id); } catch (e) { invalid++; continue; }
      if ((games.has(id)) || (game.bggId && bggIds.has(game.bggId))) { skippedGames++; continue; }
      games.set(id, { id, deleted: 0 });
      if (game.bggId) bggIds.add(game.bggId);
      newGames.push(game);
    }
    for (const raw of inLoans) {
      let loan;
      try {
        loan = {
          id: cleanId(raw && raw.id), gameId: cleanId(raw.gameId), title: str(raw.title, MAX_TEXT, 'titolo', true),
          first: str(raw.first, 80, 'nome', true), last: str(raw.last, 80, 'cognome', true),
          outAt: isoOrNull(raw.outAt, 'prestito') || now, inAt: isoOrNull(raw.inAt, 'rientro'),
          outBy: 'importato',
        };
        if (loan.inAt) loan.inBy = 'importato';
      } catch (e) { invalid++; continue; }
      if (loanIds.has(loan.id)) { skippedLoans++; continue; }
      loanIds.add(loan.id);
      newLoans.push(loan);
    }
    if (!newGames.length && !newLoans.length) return { rev: await getRev(), games: 0, loans: 0, skippedGames, skippedLoans, invalid };

    const rev = (await getRev()) + 1;
    for (const g of newGames) {
      await dbRun(`INSERT INTO ludoteca_games(id,bgg_id,copies,data,deleted,rev,updated_by,updated_at) VALUES(?,?,?,?,0,?,?,?)
        ON CONFLICT(id) DO UPDATE SET bgg_id=excluded.bgg_id, copies=excluded.copies, data=excluded.data, deleted=0, rev=excluded.rev`,
        [g.id, g.bggId || null, g.copies, JSON.stringify(g), rev, who, now]);
    }
    for (const l of newLoans) {
      await dbRun(`INSERT INTO ludoteca_loans(id,game_id,out_at,in_at,data,rev) VALUES(?,?,?,?,?,?)`,
        [l.id, l.gameId, l.outAt, l.inAt, JSON.stringify(l), rev]);
    }
    await dbRun(`UPDATE ludoteca_meta SET value=? WHERE key='rev'`, [String(rev)]);
    logAction(user.id, 'LUDOSTERIA', 'ludosteria', null,
      'Importati dal browser: ' + newGames.length + ' giochi, ' + newLoans.length + ' movimenti');
    return { rev, games: newGames.length, loans: newLoans.length, skippedGames, skippedLoans, invalid };
  }

  // ── Router ──────────────────────────────────────────────────────────────────
  const router = express.Router();
  router.use(requireAuth, requireNotViewer);

  const body = express.text({ type: () => true, limit: '12mb' });
  const parseBody = (req) => {
    try { return JSON.parse(typeof req.body === 'string' && req.body ? req.body : '{}'); }
    catch (e) { throw new HttpError(400, 'Richiesta non valida.'); }
  };
  const handle = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await ready;
      res.json(await fn(req, res));
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
      console.error('[ludosteria]', e);
      res.status(500).json({ error: 'Errore interno del server.' });
    }
  };

  router.get('/api/state', handle(req => delta(parseInt(req.query.since, 10) || 0)));

  router.post('/api/commit', body, handle(async (req) => {
    const payload = parseBody(req);
    const user = req.session.user;
    const stamp = stampFrom(payload.at, payload.offline === true);
    const result = await exclusive(() => applyOps(payload.ops, user, stamp));
    return { ...(await delta(Number(payload.since) || 0)), changed: result.changed };
  }));

  router.post('/api/import', requireOrganizer, body, handle(async (req) => {
    const user = req.session.user;
    return exclusive(() => importLegacy(parseBody(req), user));
  }));

  router.get('/api/export', requireOrganizer, handle(async (req, res) => {
    const d = await delta(0);
    const loans = (await dbAll(`SELECT data FROM ludoteca_loans ORDER BY out_at`)).map(r => JSON.parse(r.data));
    res.set('Content-Disposition', 'attachment; filename="ludosteria-backup-' + new Date().toISOString().slice(0, 10) + '.json"');
    return { format: 'ludosteria-backup', version: 1, exportedAt: new Date().toISOString(),
      games: d.games.map(g => g.data), loans };
  }));

  // Proxy BoardGameGeek (stessa logica del worker originale)
  router.get('/api/bgg', async (req, res) => {
    const err = (status, error) => { res.set('Cache-Control', 'no-store'); return res.status(status).json({ error }); };
    const ids = [...new Set(String(req.query.id || '').split(','))].sort();
    if (ids.length > 20 || ids.some(id => !/^[1-9]\d{0,8}$/.test(id))) return err(400, 'ID BoardGameGeek non valido.');
    const token = process.env.BGG_API_TOKEN;
    if (!token) return err(503, 'Collegamento BGG da configurare. Puoi importare un file XML con i dettagli.');
    const key = ids.join(',');
    const sendXml = xml => {
      res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.send(xml);
    };
    const hit = bggCache.get(key);
    if (hit && Date.now() - hit.at < BGG_CACHE_TTL) return sendXml(hit.xml);
    try {
      const response = await fetch('https://boardgamegeek.com/xmlapi2/thing?id=' + key, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(7000),
      });
      if (response.status === 401 || response.status === 403) return err(502, 'BoardGameGeek ha rifiutato il token dell’applicazione.');
      if (!response.ok || response.status === 202) return err(502, 'Dettagli BGG temporaneamente indisponibili.');
      const xml = await response.text();
      if (!/<items[\s>]/.test(xml)) return err(502, 'Risposta BGG inattesa.');
      if (bggCache.size >= BGG_CACHE_MAX) bggCache.delete(bggCache.keys().next().value);
      bggCache.set(key, { xml, at: Date.now() });
      return sendXml(xml);
    } catch (e) {
      return err(502, 'Impossibile raggiungere BoardGameGeek.');
    }
  });

  // Pagina dell'app: vista del portale (intestazione, menu, stile). Il redirect garantisce che
  // gli indirizzi relativi (api/..., sw.js) partano sempre da /ludosteria/
  router.get('/', (req, res) => {
    if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, '/ludosteria/');
    res.set('Cache-Control', 'no-cache');
    res.render('ludosteria');
  });

  // File statici dell'app (script, stile, service worker)
  router.use(express.static(STATIC_DIR, {
    index: false,
    dotfiles: 'ignore',
    setHeaders: (res, filePath) => {
      res.set('Cache-Control', 'no-cache');
      res.set('X-Content-Type-Options', 'nosniff');
    },
  }));

  app.use('/ludosteria', router);
};
