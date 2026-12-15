/**
 * routes/village.js
 * Easter egg «Ludicomix Village 2026» (richiesto da Livio): pagina /village riservata a chi ha fatto il login.
 * Il file HTML sta in private/village.html, FUORI da public/: così nessuno può raggiungerlo senza passare da requireAuth.
 * Si registra in server.js con:  require('./routes/village')(app, { requireAuth });
 */
'use strict';

const path = require('path');
const fs = require('fs');

const FILE = path.join(__dirname, '..', 'private', 'village.html');

module.exports = function registerVillage(app, mw) {
  const { requireAuth } = mw;

  app.get('/village', requireAuth, (req, res) => {
    if (!fs.existsSync(FILE)) return res.status(404).send('Pagina non disponibile.');
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    });
    res.sendFile(FILE, { cacheControl: false });
  });
};
