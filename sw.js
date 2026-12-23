/* Service worker: makes the game work offline.
   Strategy = "stale-while-revalidate": answer from the cache instantly,
   then fetch a fresh copy in the background for next launch.
   Bump CACHE when you ship a release so old caches are deleted. */
const CACHE = 'grid-quest-v10';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './modes.js', './manifest.json',
  './icons/icon.svg', './assets/ui/logo.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(hit => {
        const fresh = fetch(req)
          .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
          .catch(() => hit || cache.match('./index.html'));
        return hit || fresh;
      })
    )
  );
});
