'use strict';
// Invio email via Resend (API HTTPS, funziona su Railway senza SMTP).
// Variabili: RESEND_API_KEY, MAIL_FROM_VISITATORI, MAIL_FROM_ESPOSITORI, MAIL_FROM_ACCREDITO,
// MAIL_FROM_STAFF (facoltativa), MAIL_REPLY_TO, MAIL_ADMIN_TO (facoltativa), BASE_URL.
// sendMail() non lancia mai eccezioni: restituisce { ok, id?, error?, skipped? }.

const FROM_ENV = {
  visitatori: 'MAIL_FROM_VISITATORI',
  espositori: 'MAIL_FROM_ESPOSITORI',
  accredito:  'MAIL_FROM_ACCREDITO',
  staff:      'MAIL_FROM_STAFF',
};
const FALLBACK_ORDER = ['MAIL_FROM_STAFF', 'MAIL_FROM_ESPOSITORI', 'MAIL_FROM_ACCREDITO', 'MAIL_FROM_VISITATORI'];
const GAP_MS = 600;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

let db = null;
let chain = Promise.resolve();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const esc = v => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const baseUrl = () => String(process.env.BASE_URL || '').replace(/\/+$/, '');

function init(database) {
  db = database;
  db.run(`CREATE TABLE IF NOT EXISTS mail_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    kind TEXT, tag TEXT, ref TEXT, to_addr TEXT, subject TEXT,
    status TEXT, error TEXT, provider_id TEXT)`, err => {
    if (err) console.error('[mail] creazione mail_log:', err.message);
  });
}

function logMail(e) {
  if (!db) return;
  db.run(
    `INSERT INTO mail_log (kind, tag, ref, to_addr, subject, status, error, provider_id) VALUES (?,?,?,?,?,?,?,?)`,
    [e.kind || null, e.tag || null, e.ref || null, e.to || null, e.subject || null, e.status, e.error || null, e.id || null],
    err => { if (err) console.error('[mail] log:', err.message); }
  );
}

function fromFor(kind) {
  const direct = process.env[FROM_ENV[kind] || ''];
  if (direct) return direct;
  for (const k of FALLBACK_ORDER) if (process.env[k]) return process.env[k];
  return null;
}

const toText = html => String(html || '')
  .replace(/<(br|\/p|\/h\d|\/tr|\/li)\s*\/?>/gi, '\n')
  .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, '$2 ($1)')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, '\n\n').trim();

const safeTag = t => String(t || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60);

async function post(payload, idemKey) {
  let lastErr = 'errore sconosciuto';
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(1000 * attempt);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
          'Content-Type': 'application/json',
          ...(idemKey ? { 'Idempotency-Key': idemKey } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, id: data.id };
      lastErr = `${res.status} ${data.message || data.name || ''}`.trim();
      if (res.status !== 429 && res.status < 500) return { ok: false, error: lastErr };
    } catch (e) {
      lastErr = e.message;
    }
  }
  return { ok: false, error: lastErr };
}

async function deliver(opts) {
  const kind = opts.kind || 'visitatori';
  const list = (Array.isArray(opts.to) ? opts.to : String(opts.to || '').split(','))
    .map(s => String(s).trim()).filter(Boolean);
  const valid = [...new Set(list.filter(a => EMAIL_RE.test(a)))];
  const meta = { kind, tag: opts.tag, ref: opts.ref, to: valid.join(', ') || list.join(', '), subject: opts.subject };

  if (!valid.length) { logMail({ ...meta, status: 'skipped', error: 'destinatario mancante o non valido' }); return { ok: false, skipped: true, error: 'destinatario non valido' }; }
  if (!process.env.RESEND_API_KEY) {
    console.warn('[mail] RESEND_API_KEY mancante: invio saltato →', opts.subject);
    logMail({ ...meta, status: 'skipped', error: 'RESEND_API_KEY mancante' });
    return { ok: false, skipped: true, error: 'RESEND_API_KEY mancante' };
  }
  const from = fromFor(kind);
  if (!from) { logMail({ ...meta, status: 'skipped', error: 'mittente non configurato' }); return { ok: false, skipped: true, error: 'mittente non configurato' }; }

  const payload = {
    from, to: valid, subject: opts.subject, html: opts.html,
    text: opts.text || toText(opts.html),
  };
  const reply = opts.replyTo || process.env.MAIL_REPLY_TO;
  if (reply) payload.reply_to = reply;
  if (opts.tag) payload.tags = [{ name: 'tipo', value: safeTag(opts.tag) }];

  const r = await post(payload, opts.idempotencyKey);
  logMail({ ...meta, status: r.ok ? 'sent' : 'failed', error: r.error, id: r.id });
  if (!r.ok) console.error('[mail] invio fallito:', opts.subject, '→', r.error);
  return r;
}

/** Accoda l'invio (rispetta il limite di richieste di Resend). */
function sendMail(opts) {
  const job = chain.then(() => deliver(opts)).catch(e => {
    console.error('[mail] errore inatteso:', e.message);
    return { ok: false, error: e.message };
  });
  chain = job.then(() => sleep(GAP_MS));
  return job;
}

// ── Alert per organizzatori/admin ──────────────────────────────────
const recent = new Map();   // anti-duplicato: stesso oggetto+testo entro 10 minuti
function staffRecipients() {
  return new Promise(resolve => {
    if (process.env.MAIL_ADMIN_TO) return resolve(process.env.MAIL_ADMIN_TO);
    if (!db) return resolve('');
    db.get("SELECT value FROM app_settings WHERE key='smtp_to'", [], (_e, row) => resolve(row && row.value ? row.value : ''));
  });
}
async function notifyStaff(subject, html) {
  const key = subject + '|' + html;
  const now = Date.now();
  for (const [k, t] of recent) if (now - t > 600000) recent.delete(k);
  if (recent.has(key)) return { ok: false, skipped: true, error: 'duplicato recente' };
  recent.set(key, now);
  const to = await staffRecipients();
  if (!to) { console.warn('[mail] nessun destinatario staff (MAIL_ADMIN_TO o smtp_to)'); return { ok: false, skipped: true }; }
  return sendMail({
    kind: 'staff', to, tag: 'staff-alert',
    subject: '[Ludicomix] ' + subject,
    html: layout({ title: subject, body: html }),
  });
}

// ── Layout comune delle email ──────────────────────────────────────
function button(url, label) {
  return `<p style="margin:1.4rem 0"><a href="${esc(url)}" style="background:#1e2d4e;color:#f5c842;padding:.7rem 1.3rem;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block">${esc(label)}</a></p>`;
}
function layout({ title, body, footer }) {
  return `<!doctype html><html lang="it"><body style="margin:0;background:#f3f4f8;padding:20px 0">
<div style="font-family:Arial,Helvetica,sans-serif;max-width:580px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e2e8f0">
<div style="background:#1e2d4e;color:#f5c842;padding:16px 24px;font-size:18px;font-weight:700">Ludicomix</div>
<div style="padding:24px;color:#1f2937;font-size:15px;line-height:1.55">
<h2 style="margin:0 0 14px;color:#1e2d4e;font-size:20px">${esc(title)}</h2>
${body}
</div>
<div style="padding:14px 24px;background:#f8fafc;color:#64748b;font-size:12px;border-top:1px solid #e2e8f0">${footer || 'Messaggio automatico del portale Ludicomix. Per qualsiasi domanda rispondi a questa email.'}</div>
</div></body></html>`;
}
function table(rows) {
  const tr = rows.filter(r => r && r[1] !== undefined && r[1] !== null && String(r[1]) !== '')
    .map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#64748b;vertical-align:top">${esc(k)}</td><td style="padding:4px 0;font-weight:600">${esc(v)}</td></tr>`).join('');
  return `<table style="border-collapse:collapse;font-size:14px;margin:10px 0">${tr}</table>`;
}

module.exports = { init, sendMail, notifyStaff, esc, baseUrl, layout, button, table, toText };
