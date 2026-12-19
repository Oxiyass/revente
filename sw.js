/* ==========================================================================
   Service worker — fonctionnement hors ligne
   Après chaque modification des fichiers de l'app, augmente CACHE_VERSION
   pour que les iPhone récupèrent la nouvelle version.
   ========================================================================== */
const CACHE_VERSION = 'v1.4.0';
const CACHE = 'revente-' + CACHE_VERSION;

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/calc.js',
  './js/parser.js',
  './js/app.js',
  './robot/robot-revente.js',
  './manifest.json',
  './icons/favicon.svg',
  './icons/favicon-32.png',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.startsWith('revente-') && k !== CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // liens externes (Vinted, eBay…) : réseau normal

  // Pages : on sert l'app depuis le cache (démarrage instantané, même hors ligne).
  // Un fichier ouvert directement (code du robot…) reste servi tel quel.
  if (req.mode === 'navigate' && !/\.(js|json|txt|png|svg)$/.test(url.pathname)) {
    event.respondWith(
      caches.match('./index.html').then(cached => cached || fetch(req))
    );
    return;
  }

  // Fichiers statiques : cache d'abord, puis réseau (et mise en cache)
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
