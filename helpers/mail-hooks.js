'use strict';
// Tutte le email del portale: testi e destinatari. Funzioni "fire and forget", non lanciano errori.
const { sendMail, notifyStaff, esc, baseUrl, layout, button, table } = require('./mailer');

const ACC_LABEL = {
  espositore: 'Espositore', associazione: 'Associazione', stampa: 'Stampa/Media',
  autore: 'Autore', content_creator: 'Content creator',
};
const dbGet = (db, sql, p = []) => new Promise(res => db.get(sql, p, (e, r) => res(e ? null : r)));

function dateIT(day) {
  if (!day) return '';
  const d = new Date(String(day).slice(0, 10) + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return String(day);
  return new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
const portalUrl = token => baseUrl() + '/portale/' + token;

// ── Accreditamento ────────────────────────────────────────────────
function accreditoNuova(f) {
  try {
    const label = ACC_LABEL[f.accreditation_type] || f.accreditation_type || 'Accredito';
    sendMail({
      kind: 'accredito', to: f.email, tag: 'accredito-ricevuta',
      subject: 'Richiesta di accreditamento ricevuta — ' + f.company_name,
      html: layout({
        title: 'Abbiamo ricevuto la tua richiesta',
        body: `<p>Gentile <strong>${esc(f.contact_name)}</strong>,</p>
<p>abbiamo ricevuto la richiesta di accreditamento (${esc(label)}) per <strong>${esc(f.company_name)}</strong>.</p>
<p>La esamineremo al più presto e ti scriveremo a questo indirizzo con l'esito.</p>`,
      }),
    });
    const rows = [
      ['Tipo', label], ['Nome', f.company_name], ['Referente', f.contact_name], ['Email', f.email], ['Telefono', f.phone],
      ['Stand', [f.stand_type, f.stand_size].filter(Boolean).join(' — ')],
      ['Testata', [f.media_outlet, f.press_role].filter(Boolean).join(' — ')],
      ['Canale', [f.channel_url, f.platform, f.subscribers && f.subscribers + ' follower'].filter(Boolean).join(' · ')],
      ['Editore', [f.publisher, f.genre].filter(Boolean).join(' — ')], ['Note', f.notes],
    ];
    notifyStaff('Nuova richiesta accreditamento — ' + label,
      table(rows) + button(baseUrl() + '/admin/accreditamento', 'Gestisci richieste'));
  } catch (e) { console.error('[mail] accreditoNuova:', e.message); }
}

function accreditoApprovata(r, token) {
  try {
    const url = portalUrl(token);
    sendMail({
      kind: 'accredito', to: r.email, tag: 'accredito-approvato', ref: 'acc:' + r.id,
      subject: 'Accreditamento approvato — ' + r.company_name,
      html: layout({
        title: 'Accreditamento approvato',
        body: `<p>Gentile <strong>${esc(r.contact_name)}</strong>,</p>
<p>la richiesta di accreditamento per <strong>${esc(r.company_name)}</strong> è stata <strong>approvata</strong>.</p>
<p>Dal tuo portale espositore potrai inserire i nominativi degli accreditati e scaricare i pass.</p>
${button(url, 'Apri il portale espositore')}
<p style="font-size:13px;color:#64748b">Il link è personale: non condividerlo con persone esterne alla tua organizzazione.<br>Se il pulsante non funziona copia questo indirizzo: ${esc(url)}</p>`,
      }),
    });
  } catch (e) { console.error('[mail] accreditoApprovata:', e.message); }
}

function accreditoRifiutata(r, motivo) {
  try {
    sendMail({
      kind: 'accredito', to: r.email, tag: 'accredito-rifiutato', ref: 'acc:' + r.id,
      subject: 'Aggiornamento sulla tua richiesta di accreditamento',
      html: layout({
        title: 'Aggiornamento sulla richiesta',
        body: `<p>Gentile <strong>${esc(r.contact_name)}</strong>,</p>
<p>la richiesta di accreditamento per <strong>${esc(r.company_name)}</strong> non ha potuto essere accettata.</p>
${motivo ? `<p><strong>Motivazione:</strong> ${esc(motivo)}</p>` : ''}
<p>Per informazioni puoi rivolgerti all'organizzazione all'indirizzo "info@ludicomix.it.</p>`,
      }),
    });
  } catch (e) { console.error('[mail] accreditoRifiutata:', e.message); }
}

// ── Link portale espositore (invio manuale / massivo) ─────────────
function portaleEspositore(g) {
  const url = portalUrl(g.portal_token);
  return sendMail({
    kind: 'espositori', to: g.to_email, tag: 'portale-espositore', ref: 'group:' + g.id,
    subject: 'Il tuo portale espositore Ludicomix — ' + g.name,
    html: layout({
      title: 'Il tuo portale espositore',
      body: `<p>Ciao,</p>
<p>questo è il link al portale espositore di <strong>${esc(g.name)}</strong>: da qui puoi inserire i nominativi degli accreditati e scaricare i pass, oltre a poter visualizzare le informazioni sul proprio spazio in fiera, richiedere servizi aggiuntivi e ricevere assistenza d aparte dell'organizzazione</p>
${button(url, 'Apri il portale espositore')}
<p style="font-size:13px;color:#64748b">Il link è personale: non condividerlo con persone esterne alla tua organizzazione.<br>Se il pulsante non funziona copia questo indirizzo: ${esc(url)}</p>`,
    }),
  });
}

// ── Taverna del Ciuchino Volante ──────────────────────────────────
async function tavernaIscrizione(db, seat) {
  try {
    if (!seat || !seat.email) return;
    const s = await dbGet(db,
      `SELECT s.day, s.system, s.title, s.master, s.min_age, t.name AS table_name, sl.label AS slot_label, sl.start, sl.end
       FROM taverna_sessions s
       LEFT JOIN taverna_tables t ON t.id = s.table_id
       LEFT JOIN taverna_slots sl ON sl.id = s.slot_id
       WHERE s.id = ?`, [seat.session_id]);
    if (!s) return;
    const quando = dateIT(s.day) + (s.start ? ` — ${s.slot_label ? s.slot_label + ', ' : ''}${s.start}–${s.end}` : '');
    await sendMail({
      kind: 'visitatori', to: seat.email, tag: 'taverna-iscrizione', ref: 'seat:' + seat.id,
      subject: 'Iscrizione confermata — Taverna del Ciuchino Volante',
      html: layout({
        title: 'Iscrizione confermata!',
        body: `<p>Ciao <strong>${esc(seat.first)}</strong>, il tuo posto alla <strong>Taverna del Ciuchino Volante</strong> è prenotato!</p>
${table([['Quando', quando], ['Tavolo', s.table_name], ['Avventura', s.title], ['Sistema', s.system], ['Master', s.master],
          ['Età minima', s.min_age ? s.min_age + '+' : ''], ['Iscritto', seat.first + ' ' + seat.last]])}
<p>Presentati al'ingresso della taverna qualche minuto prima dell'inizio per confermare la tua presenza al tavolo!. Se non puoi più partecipare, puoi annullare la tua prenotazione <strong>direttamente dalla nostra taverna digitale</strong>, così il posto tornerà disponibile per altri giocatori!.</p>`,
      }),
    });
  } catch (e) { console.error('[mail] tavernaIscrizione:', e.message); }
}

// ── Eventi a numero chiuso (agenda / programma) ───────────────────
async function eventoIscrizione(db, regId) {
  try {
    const r = await dbGet(db,
      `SELECT r.first_name, r.last_name, r.email, r.status, e.title, e.date, e.start_time, e.end_time, sp.name AS space_name
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       LEFT JOIN spaces sp ON sp.id = e.space_id
       WHERE r.id = ?`, [regId]);
    if (!r || !r.email) return;
    const confermata = !r.status || r.status === 'confirmed';
    await sendMail({
      kind: 'visitatori', to: r.email, tag: 'evento-iscrizione', ref: 'reg:' + regId,
      subject: (confermata ? 'Iscrizione confermata — ' : 'Iscrizione ricevuta — ') + r.title,
      html: layout({
        title: confermata ? 'Iscrizione confermata' : 'Iscrizione ricevuta',
        body: `<p>Ciao <strong>${esc(r.first_name)}</strong>, ${confermata ? 'sei iscritto/a a' : 'abbiamo ricevuto la tua iscrizione a'} <strong>${esc(r.title)}</strong>.</p>
${table([['Data', dateIT(r.date)], ['Orario', r.start_time ? r.start_time + '–' + (r.end_time || '') : ''], ['Dove', r.space_name],
          ['Iscritto', r.first_name + ' ' + r.last_name]])}
${confermata ? '' : '<p>Ti scriveremo quando la tua iscrizione sarà confermata.</p>'}
<p>Se non puoi più partecipare rispondi a questa email, così liberiamo il posto.</p>`,
      }),
    });
  } catch (e) { console.error('[mail] eventoIscrizione:', e.message); }
}

// ── Volontari ─────────────────────────────────────────────────────
function volontariNuova(v) {
  try {
    notifyStaff(`Nuova candidatura volontario: ${v.first_name} ${v.last_name}`,
      table([['Nome', v.first_name + ' ' + v.last_name], ['Email', v.email], ['Telefono', v.phone], ['Competenze', v.skills], ['Disponibilità', v.availability]])
      + button(baseUrl() + '/volunteers', 'Vai alle candidature'));
  } catch (e) { console.error('[mail] volontariNuova:', e.message); }
}

module.exports = { accreditoNuova, accreditoApprovata, accreditoRifiutata, portaleEspositore, tavernaIscrizione, eventoIscrizione, volontariNuova };
