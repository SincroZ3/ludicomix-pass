/**
 * routes/ludosteria.js
 * ──────────────────────────────────────────────────────────────────
 * Integrazione "pari pari" di Ludosteria (gestione prestiti ludoteca).
 * L'app è statica (HTML/JS/CSS in /ludosteria, fuori da /public per non
 * essere raggiungibile senza login) e salva i dati nel localStorage del browser.
 *
 * Route registrate (tutte dietro requireAuth + requireNotViewer):
 *   GET /ludosteria            -> redirect a /ludosteria/
 *   GET /ludosteria/           -> app (index.html)
 *   GET /ludosteria/api/bgg    -> proxy BoardGameGeek (richiede BGG_API_TOKEN)
 *   GET /ludosteria/<file>     -> app.js, reports.js, style.css, bgg-catalog.csv (se presente)
 *
 * Variabili d'ambiente:
 *   BGG_API_TOKEN  (opzionale) token applicazione BoardGameGeek.
 *                  Senza token restano l'inserimento manuale e l'import XML.
 * ──────────────────────────────────────────────────────────────────
 */

const express = require('express');
const path = require('path');

const STATIC_DIR = path.join(__dirname, '..', 'ludosteria');
const BGG_CACHE_TTL = 24 * 60 * 60 * 1000;
const BGG_CACHE_MAX = 500;
const bggCache = new Map();

function apiError(res, status, error) {
  res.set('Cache-Control', 'no-store');
  return res.status(status).json({ error });
}

module.exports = function registerLudosteria(app, db, mw) {
  const { requireAuth, requireNotViewer } = mw;
  const router = express.Router();

  router.use(requireAuth, requireNotViewer);

  // Proxy BoardGameGeek (stessa logica del worker originale)
  router.get('/api/bgg', async (req, res) => {
    const ids = [...new Set(String(req.query.id || '').split(','))].sort();
    if (ids.length > 20 || ids.some(id => !/^[1-9]\d{0,8}$/.test(id))) {
      return apiError(res, 400, 'ID BoardGameGeek non valido.');
    }
    const token = process.env.BGG_API_TOKEN;
    if (!token) {
      return apiError(res, 503, 'Collegamento BGG da configurare. Puoi importare un file XML con i dettagli.');
    }
    const key = ids.join(',');
    const hit = bggCache.get(key);
    if (hit && Date.now() - hit.at < BGG_CACHE_TTL) {
      res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.send(hit.xml);
    }
    try {
      const response = await fetch('https://boardgamegeek.com/xmlapi2/thing?id=' + key, {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
      });
      if (response.status === 401 || response.status === 403) {
        return apiError(res, 502, 'BoardGameGeek ha rifiutato il token dell’applicazione.');
      }
      if (!response.ok || response.status === 202) {
        return apiError(res, 502, 'Dettagli BGG temporaneamente indisponibili.');
      }
      const xml = await response.text();
      if (!/<items[\s>]/.test(xml)) return apiError(res, 502, 'Risposta BGG inattesa.');
      if (bggCache.size >= BGG_CACHE_MAX) bggCache.delete(bggCache.keys().next().value);
      bggCache.set(key, { xml, at: Date.now() });
      res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.send(xml);
    } catch (e) {
      return apiError(res, 502, 'Impossibile raggiungere BoardGameGeek.');
    }
  });

  // File statici dell'app. express.static aggiunge da solo il redirect /ludosteria -> /ludosteria/
  router.use(express.static(STATIC_DIR, {
    index: 'index.html',
    dotfiles: 'ignore',
    setHeaders: (res, filePath) => {
      if (/\.md$/i.test(filePath)) return;
      res.set('Cache-Control', 'no-cache');
      res.set('X-Content-Type-Options', 'nosniff');
    },
  }));

  app.use('/ludosteria', router);
};
