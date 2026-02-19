const CACHE_NAME = 'piano-pwa-v1';
const ASSETS = [
  '',
  'index.html',
  'styles.css',
  'app.js',
  'db.js',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) = {
  event.waitUntil((async () = {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS);
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) = {
  event.waitUntil((async () = {
    const keys = await caches.keys();
    await Promise.all(keys.map(k = (k === CACHE_NAME  null  caches.delete(k))));
    self.clients.claim();
  })());
});

 cache-first pentru fișiere statice
self.addEventListener('fetch', (event) = {
  const req = event.request;
  if (req.method !== 'GET') return;

  event.respondWith((async () = {
    const cached = await caches.match(req);
    if (cached) return cached;

    try {
      const res = await fetch(req);
      const url = new URL(req.url);

       cache doar same-origin
      if (url.origin === location.origin) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, res.clone());
      }
      return res;
    } catch {
       fallback la root pentru navigare offline
      if (req.mode === 'navigate') return caches.match('');
      throw new Error('Offline');
    }
  })());
});
