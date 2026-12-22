const CACHE_NAME = 'fluentia-world-v2';
const ASSETS = [
  '/', '/index.html', '/manifest.webmanifest', '/web/app.js', '/web/controller.js', '/web/styles.css',
  '/src/engine.js', '/src/state.js', '/src/storage.js', '/src/portability.js',
  '/data/demo-deck.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
