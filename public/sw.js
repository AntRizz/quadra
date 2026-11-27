// Service worker: conserva in cache i file dell'app per usarla senza rete.
// Non vede né conserva i dati dell'utente (stanno in IndexedDB, cifrati).
// CACHE e PRECACHE vengono riscritti alla build (vite.config.ts) con la versione e l'elenco completo dei file.
const CACHE = 'quadra-dev';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icon-192.png'];

self.addEventListener('install', (event) => {
  // la nuova versione si attiva solo quando tutti i suoi file sono in cache
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Rete prima, cache come riserva: gli aggiornamenti arrivano appena c'è connessione.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      // senza rete: il file dalla cache; la pagina di riserva solo per le navigazioni (mai al posto di JS o CSS)
      .catch(() => caches.match(req, { ignoreVary: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html', { ignoreVary: true }) : Response.error()))),
  );
});
