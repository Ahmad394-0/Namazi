const CACHE_NAME = 'prayer-app-shell-v1';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  'https://unpkg.com/adhan@4.4.4/lib/esm/Adhan.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
    )
  );
  self.clients.claim();
});

// /api/* is live data (location, prayer-times), never cache it, always go
// straight to the network. If Termux's server isn't reachable, this
// legitimately should fail, there's nothing meaningful to serve offline
// for a location POST or a live prayer-times lookup.
//
// Everything else is app-shell (HTML/CSS/JS/icons/manifest/the adhan
// library), served cache-first so the UI still renders even if the
// Termux server is momentarily unreachable, then refreshed from the
// network in the background for next time.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (url.pathname.startsWith('/api/')) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
