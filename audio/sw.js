/* FLUENTIA WORLD — service worker da demonstração de audição offline.
 * Guarda os ficheiros locais da demonstração, incluindo os três sons de teste.
 * Muda CACHE_NAME sempre que alterares ficheiros estáticos ou o catálogo.
 * Não toca nas caches de outros módulos (por exemplo, fluentia-world-*).
 */
const CACHE_NAME = 'fluentia-audio-demo-v3';
const CACHE_PREFIX = 'fluentia-audio-demo-';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './demo.js',
  './demo-controller.js',
  './catalog.json',
  './sounds/tone-high.wav',
  './sounds/tone-two-low.wav',
  './sounds/tone-three-rising.wav',
  '../src/audio/catalog.js',
  '../src/audio/errors.js',
  '../src/audio/player.js',
  '../src/audio/web-backend.js',
  '../icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        if (request.mode === 'navigate') {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('Sem rede e sem cópia local deste ficheiro.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    }),
  );
});
