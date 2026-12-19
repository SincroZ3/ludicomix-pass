'use strict';
// Pagina staff per le email: /admin/mail (solo organizzatori/admin).
//   GET  /admin/mail                 stato, invio di prova, link portale espositori, ultimi invii
//   POST /admin/mail/test            { to }
//   POST /admin/mail/portale/:id     invia o reinvia il link a un espositore
//   POST /admin/mail/portale-nuovi   invia solo a chi non l'ha ancora ricevuto
const { sendMail, esc, layout } = require('../helpers/mailer');
const hooks = require('../helpers/mail-hooks');

module.exports = function registerMailAdmin(app, db, mw) {
  const { requireAuth, requireOrganizer, logAction, edVal } = mw;
  const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r || [])));
  const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));

  async function groups() {
    const ed = edVal ? edVal() : null;
    return all(
      `SELECT ag.id, ag.name, ag.portal_token,
              COALESCE(NULLIF(TRIM(ag.email),''),
                (SELECT c.email FROM contacts c WHERE c.assignment_group_id = ag.id AND TRIM(COALESCE(c.email,'')) <> ''
                 ORDER BY c.is_primary DESC, c.rowid LIMIT 1)) AS to_email,
              (SELECT MAX(created_at) FROM mail_log m WHERE m.ref = 'group:' || ag.id AND m.tag = 'portale-espositore' AND m.status = 'sent') AS last_sent
       FROM assignment_groups ag
       WHERE ag.portal_enabled = 1 AND ag.portal_token IS NOT NULL ${ed ? 'AND ag.edition_id = ?' : ''}
       ORDER BY ag.name COLLATE NOCASE`, ed ? [ed] : []);
  }

  app.get('/admin/mail', requireAuth, requireOrganizer, async (req, res) => {
    try {
      const [gs, log, today] = await Promise.all([
        groups(),
        all(`SELECT * FROM mail_log ORDER BY id DESC LIMIT 60`),
        get(`SELECT COUNT(*) AS n FROM mail_log WHERE status='sent' AND date(created_at)=date('now','localtime')`),
      ]);
      const cfg = ['RESEND_API_KEY', 'MAIL_FROM_VISITATORI', 'MAIL_FROM_ESPOSITORI', 'MAIL_FROM_ACCREDITO', 'MAIL_REPLY_TO', 'BASE_URL']
        .map(k => `<li>${k}: <strong style="color:${process.env[k] ? '#166534' : '#b91c1c'}">${process.env[k] ? 'impostata' : 'MANCANTE'}</strong></li>`).join('');
      const rows = gs.map(g => `<tr>
        <td>${esc(g.name)}</td><td>${esc(g.to_email || '— nessuna email —')}</td><td>${esc(g.last_sent || 'mai')}</td>
        <td>${g.to_email ? `<form method="post" action="/admin/mail/portale/${g.id}" style="margin:0"><button>${g.last_sent ? 'Reinvia' : 'Invia'}</button></form>` : ''}</td></tr>`).join('');
      const logRows = log.map(l => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.tag || l.kind)}</td><td>${esc(l.to_addr)}</td><td>${esc(l.subject)}</td>
        <td style="color:${l.status === 'sent' ? '#166534' : '#b91c1c'}">${esc(l.status)}${l.error ? ' · ' + esc(l.error) : ''}</td></tr>`).join('');
      const nuovi = gs.filter(g => g.to_email && !g.last_sent).length;
      res.send(`<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email — Ludicomix</title>
<style>body{font-family:Arial,sans-serif;max-width:1000px;margin:20px auto;padding:0 14px;color:#1f2937}table{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0 24px}
td,th{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}button{background:#1e2d4e;color:#f5c842;border:0;border-radius:6px;padding:6px 12px;font-weight:700;cursor:pointer}
input{padding:6px;border:1px solid #cbd5e1;border-radius:6px;min-width:260px}h2{color:#1e2d4e}</style></head><body>
<p><a href="/admin/hub">← Admin</a></p><h1>Email del portale</h1>
<p>Inviate oggi: <strong>${today ? today.n : 0}</strong> (piano gratuito Resend: 100 al giorno)</p>
<ul>${cfg}</ul>
<h2>Invio di prova</h2>
<form method="post" action="/admin/mail/test"><input type="email" name="to" placeholder="indirizzo di prova" required> <button>Invia prova</button></form>
<h2>Link portale espositori</h2>
<form method="post" action="/admin/mail/portale-nuovi" onsubmit="return confirm('Inviare il link a ${nuovi} espositori che non lo hanno ancora ricevuto?')"><button ${nuovi ? '' : 'disabled'}>Invia a chi non l'ha ancora ricevuto (${nuovi})</button></form>
<table><tr><th>Espositore</th><th>Email</th><th>Ultimo invio</th><th></th></tr>${rows || '<tr><td colspan="4">Nessun portale attivo.</td></tr>'}</table>
<h2>Ultimi invii</h2>
<table><tr><th>Data</th><th>Tipo</th><th>A</th><th>Oggetto</th><th>Esito</th></tr>${logRows || '<tr><td colspan="5">Nessun invio.</td></tr>'}</table>
${req.query.ok ? `<script>alert(${JSON.stringify(String(req.query.ok))})</script>` : ''}</body></html>`);
    } catch (e) { res.status(500).send('Errore: ' + e.message); }
  });

  app.post('/admin/mail/test', requireAuth, requireOrganizer, async (req, res) => {
    const to = String(req.body.to || '').trim();
    const r = await sendMail({
      kind: 'visitatori', to, tag: 'test', subject: 'Prova invio email — Portale Ludicomix',
      html: layout({ title: 'Prova riuscita', body: '<p>Se leggi questo messaggio, invio email dal portale funziona.</p>' }),
    });
    logAction(req.session.user.id, 'mail_test', 'mail', null, `Prova a ${to}: ${r.ok ? 'ok' : r.error}`);
    res.redirect('/admin/mail?ok=' + encodeURIComponent(r.ok ? 'Email di prova inviata.' : 'Errore: ' + (r.error || 'sconosciuto')));
  });

  app.post('/admin/mail/portale/:id', requireAuth, requireOrganizer, async (req, res) => {
    const g = (await groups()).find(x => x.id === parseInt(req.params.id, 10));
    if (!g || !g.to_email) return res.redirect('/admin/mail?ok=' + encodeURIComponent('Espositore senza email.'));
    const r = await hooks.portaleEspositore(g);
    logAction(req.session.user.id, 'mail_portale', 'assignment_group', g.id, `Link portale a ${g.to_email}: ${r.ok ? 'ok' : r.error}`);
    res.redirect('/admin/mail?ok=' + encodeURIComponent(r.ok ? 'Inviato a ' + g.to_email : 'Errore: ' + (r.error || 'sconosciuto')));
  });

  app.post('/admin/mail/portale-nuovi', requireAuth, requireOrganizer, async (req, res) => {
    const todo = (await groups()).filter(g => g.to_email && !g.last_sent);
    todo.forEach(g => hooks.portaleEspositore(g));   // in coda, ~1 invio ogni 0,6 s
    logAction(req.session.user.id, 'mail_portale_bulk', 'assignment_group', null, `Link portale accodato per ${todo.length} espositori`);
    res.redirect('/admin/mail?ok=' + encodeURIComponent(`Accodati ${todo.length} invii. Aggiorna la pagina tra qualche istante.`));
  });
};
