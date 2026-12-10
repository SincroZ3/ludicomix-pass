/* Service worker di Ludosteria: permette di riaprire la pagina anche senza rete.
 * Strategia "prima la rete": con la rete si usa sempre la versione aggiornata, senza rete l'ultima salvata.
 * Le chiamate /api/ non passano mai dalla cache, e le risposte di login/reindirizzamento non vengono salvate. */
const CACHE = 'ludosteria-v1';
const FILES = ['./', 'index.html', 'app.js', 'reports.js', 'style.css'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (!url.pathname.startsWith(new URL('./', location.href).pathname) || url.pathname.includes('/api/')) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const page = await caches.match('./');
        if (page) return page;
      }
      throw error;
    }
  })());
});
