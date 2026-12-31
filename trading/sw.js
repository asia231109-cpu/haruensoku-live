/* KB증권 전용 지수 선물 모의투자·신호 본판 PWA — Service Worker (/trading/ 스코프 전용)
 *
 * 원칙
 *  - 이 SW 는 자기 스코프(BASE + 'trading/') 아래 경로만 가로채고 캐시한다.
 *  - 루트(/) · /cost/ · /preview/ · 교차 출처(실시간 API)는 respondWith 자체를 하지 않는다 → 각자 스코프 / 네트워크 직통.
 *  - data.json(KB증권 전용 신호·공개 시세 스냅샷)은 캐시하지 않는다 → 항상 네트워크 직통(cache: 'no-store').
 *  - 새 버전 배포 시 install 에서 skipWaiting(), activate 에서 clients.claim() + 옛 캐시 삭제.
 */
const SW_VERSION = '1.1.0';
const CACHE_PREFIX = 'haruensoku-trading-';
const CACHE_NAME = CACHE_PREFIX + SW_VERSION;
const SCOPE_URL = new URL('./', self.location.href).href;
const SCOPE_PATH = new URL('./', self.location.href).pathname;   // 예: /haruensoku-live/trading/
const INDEX_URL = new URL('./index.html', self.location.href).href;

const SHELL_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png'
].map((p) => new URL(p, self.location.href).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS.map((u) => new Request(u, { cache: 'reload' }))))
      .catch(() => { /* 첫 설치 오프라인이어도 설치는 계속 */ })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;              // 교차 출처는 건드리지 않음
  if (url.pathname.indexOf(SCOPE_PATH) !== 0) return;           // trading/ 스코프 밖은 절대 가로채지 않음
  if (url.pathname === SCOPE_PATH + 'data.json') return;        // 모의투자 수치 데이터는 캐시 금지 · 항상 네트워크 직통
  event.respondWith(handleScope(req, url));
});

async function handleScope(req, url) {
  const cache = await caches.open(CACHE_NAME);
  const path = url.pathname;
  const isNavigation = req.mode === 'navigate' || path === SCOPE_PATH || path === SCOPE_PATH + 'index.html';

  if (isNavigation) {
    // network-first: 새 버전 index.html 즉시 반영, 오프라인이면 캐시된 셸
    try {
      const fresh = await fetch(req, { cache: 'no-store' });
      if (fresh && fresh.ok) {
        cache.put(INDEX_URL, fresh.clone()).catch(() => {});
        return fresh;
      }
    } catch (_) { /* 오프라인 → 아래 캐시 */ }
    const cached = await cache.match(INDEX_URL) || await cache.match(SCOPE_URL);
    if (cached) return cached;
    return new Response('오프라인 상태예요. KB증권 전용 모의투자 앱 셸을 불러오지 못했습니다.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }

  // 정적 자산(manifest · icons): cache-first + 백그라운드 최신화
  const cached = await cache.match(req, { ignoreSearch: true });
  if (cached) {
    fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
    }).catch(() => {});
    return cached;
  }
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok && fresh.type === 'basic') cache.put(req, fresh.clone()).catch(() => {});
    return fresh;
  } catch (_) {
    return new Response('', { status: 504, statusText: 'offline' });
  }
}

/* 앱에서 즉시 새 버전 적용을 요청할 때 (선택) */
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (data && data.type === 'SKIP_WAITING') self.skipWaiting();
});
