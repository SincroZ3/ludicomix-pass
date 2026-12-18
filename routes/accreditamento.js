/**
 * routes/accreditamento.js
 * ──────────────────────────────────────────────────────────────────
 * Form pubblici accreditamento (espositori, media, generico) +
 * dashboard admin approvazione/rifiuto.
 *
 * Route registrate:
 *   GET  /richiesta-accreditamento
 *   GET  /richiesta-accreditamento/espositori
 *   GET  /richiesta-accreditamento/media
 *   POST /richiesta-accreditamento
 *   POST /richiesta-accreditamento/espositori
 *   POST /richiesta-accreditamento/media
 *   GET  /admin/accreditamento
 *   GET  /admin/hub
 *   POST /admin/accreditamento/:id/approva
 *   POST /admin/accreditamento/:id/rifiuta
 *   (+ pagina email /admin/mail, registrata qui sotto)
 * ──────────────────────────────────────────────────────────────────
 */

const crypto    = require('crypto');
const { promisify } = require('util');
const mailer    = require('../helpers/mailer');
const mailHooks = require('../helpers/mail-hooks');
const registerMailAdmin = require('./mail-admin');

module.exports = function registerAccreditamentoRoutes(
  app, db,
  { requireAuth, requireOrganizer,
    logAction, edVal, edFilter,
    createNotification, trySendEmail }
) {
  const dbGet = promisify(db.get.bind(db));
  const dbAll = promisify(db.all.bind(db));
  function dbRun(sql, ...p) {
    return new Promise((resolve, reject) => {
      const params = p.length === 1 && Array.isArray(p[0]) ? p[0] : p;
      db.run(sql, params, function (err) {
        if (err) return reject(err);
        resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  }

  // ── Email (Resend): tabella di log + pagina staff /admin/mail ─────
  mailer.init(db);
  registerMailAdmin(app, db, { requireAuth, requireOrganizer, logAction, edVal });

  // ── Form pubblici (no auth) ──────────────────────────────────────
  app.get('/richiesta-accreditamento', (req, res) =>
    res.render('accreditation-request', { sent: req.query.sent || null, error: req.query.error || null }));

  app.get('/richiesta-accreditamento/espositori', (req, res) =>
    res.render('accreditation-request-espositori', { sent: req.query.sent || null, error: req.query.error || null }));

  app.get('/richiesta-accreditamento/media', (req, res) =>
    res.render('accreditation-request-media', { sent: req.query.sent || null, error: req.query.error || null }));

  // ── Helper invio DB + email ──────────────────────────────────────
  async function insertRequest(fields) {
    await dbRun(
      `INSERT INTO accreditation_requests
        (company_name, contact_name, email, phone, stand_type, stand_size,
         accreditation_type, media_outlet, press_role, publisher, genre,
         channel_url, platform, subscribers, notes, edition_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [fields.company_name, fields.contact_name, fields.email, fields.phone || null,
       fields.stand_type || null, fields.stand_size || null,
       fields.accreditation_type || 'espositore',
       fields.media_outlet || null, fields.press_role || null,
       fields.publisher || null, fields.genre || null,
       fields.channel_url || null, fields.platform || null, fields.subscribers || null,
       fields.notes || null, edVal ? edVal() : null]
    );
    // noEmail: l'email allo staff (con tutti i dettagli) la manda mailHooks.accreditoNuova
    createNotification(
      'accreditation', 'Nuova richiesta accreditamento',
      `<strong>${mailer.esc(fields.company_name)}</strong> (${mailer.esc(fields.contact_name)}) ha inviato una richiesta di accreditamento.`,
      null, null, { noEmail: true }
    );
  }

  // ── POST generico ────────────────────────────────────────────────
  app.post('/richiesta-accreditamento', async (req, res) => {
    const { company_name, contact_name, email } = req.body;
    if (!company_name || !contact_name || !email) {
      return res.redirect('/richiesta-accreditamento?error=campi_obbligatori');
    }
    try {
      const fields = { ...req.body, company_name: company_name.trim(), contact_name: contact_name.trim(), email: email.trim().toLowerCase() };
      await insertRequest(fields);
      mailHooks.accreditoNuova(fields);
      res.redirect('/richiesta-accreditamento?sent=1');
    } catch (e) {
      console.error('Errore invio accreditamento:', e.message);
      res.redirect('/richiesta-accreditamento?error=db');
    }
  });

  // ── POST espositori ──────────────────────────────────────────────
  app.post('/richiesta-accreditamento/espositori', async (req, res) => {
    const { company_name, contact_name, email } = req.body;
    if (!company_name || !contact_name || !email) {
      return res.redirect('/richiesta-accreditamento/espositori?error=campi_obbligatori');
    }
    try {
      const fields = { ...req.body, company_name: company_name.trim(), contact_name: contact_name.trim(), email: email.trim().toLowerCase() };
      await insertRequest(fields);
      mailHooks.accreditoNuova(fields);
      res.redirect('/richiesta-accreditamento/espositori?sent=1');
    } catch (e) {
      console.error('Errore invio accreditamento espositori:', e.message);
      res.redirect('/richiesta-accreditamento/espositori?error=db');
    }
  });

  // ── POST media ───────────────────────────────────────────────────
  app.post('/richiesta-accreditamento/media', async (req, res) => {
    const { company_name, contact_name, email } = req.body;
    if (!company_name || !contact_name || !email) {
      return res.redirect('/richiesta-accreditamento/media?error=campi_obbligatori');
    }
    try {
      const fields = { ...req.body, company_name: company_name.trim(), contact_name: contact_name.trim(), email: email.trim().toLowerCase() };
      await insertRequest(fields);
      mailHooks.accreditoNuova(fields);
      res.redirect('/richiesta-accreditamento/media?sent=1');
    } catch (e) {
      console.error('Errore invio accreditamento media:', e.message);
      res.redirect('/richiesta-accreditamento/media?error=db');
    }
  });

  // ── Admin Hub ────────────────────────────────────────────────────
  app.get('/admin/hub', requireAuth, requireOrganizer, (req, res) => {
    res.render('admin_hub', { currentUser: req.session.user });
  });

  // ── Dashboard admin accreditamento ──────────────────────────────
  app.get('/admin/accreditamento', requireAuth, requireOrganizer, async (req, res) => {
    try {
      const curId = edVal ? edVal() : null;
      const params = [];
      let edClause = '';
      if (curId) { edClause = 'WHERE (ar.edition_id = ? OR ar.edition_id IS NULL)'; params.push(curId); }
      const requests = await dbAll(
        `SELECT ar.*, u.username AS reviewer_name
         FROM accreditation_requests ar
         LEFT JOIN users u ON u.id = ar.reviewed_by
         ${edClause}
         ORDER BY CASE ar.status WHEN 'in_attesa' THEN 0 ELSE 1 END, ar.created_at DESC`, params
      );
      const groups = await dbAll('SELECT id, name FROM groups ORDER BY priority, name');
      res.render('admin-accreditamento', { requests, groups, saved: req.query.saved || null });
    } catch (e) {
      res.status(500).send('Errore interno: ' + e.message);
    }
  });

  // ── Approva richiesta ────────────────────────────────────────────
  app.post('/admin/accreditamento/:id/approva', requireAuth, requireOrganizer, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { group_id, zone, stand_name, max_passes } = req.body;
    try {
      const request = await dbGet('SELECT * FROM accreditation_requests WHERE id=?', [id]);
      if (!request) return res.status(404).send('Richiesta non trovata');
      const portalToken = crypto.randomBytes(24).toString('hex');

      const isExhibitor = ['espositore', 'associazione'].includes((request.accreditation_type || 'espositore').toLowerCase());
      const resolvedStand  = isExhibitor ? (stand_name || request.company_name) : null;
      const resolvedZone   = isExhibitor ? (zone || null) : null;
      const resolvedPasses = max_passes ? parseInt(max_passes, 10) : (isExhibitor ? null : 1);

      const result = await dbRun(
        `INSERT INTO assignment_groups
          (name, group_id, zone, stand_name, max_passes, email, portal_token, portal_enabled, contract_status, edition_id)
         VALUES (?,?,?,?,?,?,?,1,'bozza',?)`,
        [request.company_name, group_id ? parseInt(group_id, 10) : null,
         resolvedZone, resolvedStand, resolvedPasses,
         request.email, portalToken, edVal()]
      );

      await dbRun(
        'INSERT INTO contacts (assignment_group_id, name, email, phone, role, is_primary) VALUES (?,?,?,?,?,1)',
        [result.lastID, request.contact_name, request.email,
         request.phone || null, 'Referente principale']
      );
      await dbRun(
        `UPDATE accreditation_requests
         SET status='portale_attivato', reviewed_by=?, reviewed_at=datetime('now','localtime'), assignment_group_id=?
         WHERE id=?`,
        [req.session.user.id, result.lastID, id]
      );
      // Email al richiedente con il link al portale espositore (prima finiva per errore allo staff)
      mailHooks.accreditoApprovata(request, portalToken);
      logAction(req.session.user.id, 'approve_accreditation', 'accreditation_request', id,
        `Approvata richiesta ${request.company_name} → gruppo ${result.lastID}`);
      res.redirect('/admin/accreditamento?saved=approvato');
    } catch (e) {
      console.error('Errore approvazione accreditamento:', e.message);
      res.status(500).send('Errore: ' + e.message);
    }
  });

  // ── Rifiuta richiesta ────────────────────────────────────────────
  app.post('/admin/accreditamento/:id/rifiuta', requireAuth, requireOrganizer, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { rejection_reason } = req.body;
    try {
      const request = await dbGet('SELECT * FROM accreditation_requests WHERE id=?', [id]);
      if (!request) return res.status(404).send('Richiesta non trovata');
      await dbRun(
        `UPDATE accreditation_requests
         SET status='rifiutato', reviewed_by=?, reviewed_at=datetime('now','localtime'), rejection_reason=?
         WHERE id=?`,
        [req.session.user.id, rejection_reason || null, id]
      );
      mailHooks.accreditoRifiutata(request, rejection_reason);
      logAction(req.session.user.id, 'reject_accreditation', 'accreditation_request', id,
        'Rifiutata richiesta ' + request.company_name);
      res.redirect('/admin/accreditamento?saved=rifiutato');
    } catch (e) {
      console.error('Errore rifiuto accreditamento:', e.message);
      res.status(500).send('Errore: ' + e.message);
    }
  });

  // ── Fix temporaneo: migra status 'approvato' → 'portale_attivato' ──────────
  // Chiamare UNA VOLTA da browser: GET /admin/accreditamento/fix-status-approvato
  // Può essere rimossa dopo l'uso.
  app.get('/admin/accreditamento/fix-status-approvato', requireAuth, requireOrganizer, async (req, res) => {
    try {
      const result = await dbRun(
        `UPDATE accreditation_requests SET status='portale_attivato' WHERE status='approvato'`
      );
      const count = result.changes ?? 0;
      res.send(`
        <h2>&#x2705; Fix completato</h2>
        <p>Richieste migrate da <code>approvato</code> a <code>portale_attivato</code>: <strong>${count}</strong></p>
        <a href="/admin/accreditamento">&#8592; Torna alla dashboard accreditamenti</a>
      `);
    } catch (e) {
      res.status(500).send('Errore: ' + e.message);
    }
  });

};
