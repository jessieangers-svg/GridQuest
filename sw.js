/* Service worker: makes the game work offline.
   Strategy = "stale-while-revalidate": answer from the cache instantly,
   then fetch a fresh copy in the background for next launch.
   Bump CACHE when you ship a release so old caches are deleted. */
const CACHE = 'grid-quest-v13';
importScripts('./files.js');                 // self.GQ_FILES: every page, script and picture
const CORE = ['./', './index.html', './styles.css', './app.js', './modes.js', './files.js', './manifest.json'];

// Save the core first (must work), then every picture one by one, so a single failed
// download never stops the rest. After this the whole game plays with no signal.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    await c.addAll(CORE);
    await Promise.allSettled(self.GQ_FILES.filter(f => !CORE.includes(f)).map(f => c.add(f)));
  }).then(() => self.skipWaiting()));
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
