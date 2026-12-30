const SW_VERSION = '1.0.0';
const CACHE_PREFIX = 'haruensoku-cost-';
const CACHE_NAME = CACHE_PREFIX + SW_VERSION;
const INDEX_URL = new URL('./index.html', self.location.href).href;
const SHELL = [
  new URL('./', self.location.href).href,
  INDEX_URL,
  new URL('./manifest.json', self.location.href).href,
  new URL('./icons/icon-192.png', self.location.href).href,
  new URL('./icons/icon-512.png', self.location.href).href
];
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const isNav = req.mode === 'navigate' || url.pathname.endsWith('/cost/') || url.pathname.endsWith('/cost/index.html');
    if (isNav) {
      try {
        const fresh = await fetch(req, { cache: 'no-store' });
        if (fresh && fresh.ok) {
          cache.put(INDEX_URL, fresh.clone()).catch(() => {});
          return fresh;
        }
      } catch (_) {}
      const cached = await cache.match(INDEX_URL);
      if (cached) return cached;
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) {
      fetch(req).then((r) => { if (r && r.ok && r.type === 'basic') cache.put(req, r.clone()).catch(() => {}); }).catch(() => {});
      return hit;
    }
    const fresh = await fetch(req);
    if (fresh && fresh.ok && fresh.type === 'basic') cache.put(req, fresh.clone()).catch(() => {});
    return fresh;
  })());
});
