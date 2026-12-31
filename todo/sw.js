/* 하루엔소쿠 할 일·자동화 보드 PWA — Service Worker (/todo/ 스코프 전용) · v1.1.1
 *
 * 원칙
 *  - 이 SW 는 자기 스코프(BASE + 'todo/') 아래 경로만 가로채고 캐시한다.
 *    루트(/) · /cost/ · /preview/ · /trading/ · /marketing/ · 교차 출처는 respondWith 자체를 하지 않는다.
 *  - 네비게이션(index.html) · data.json · sw.js 는 network-first + cache: 'no-store'
 *    → 새 배포·새 data.json 이 즉시 반영되고, 실패(오프라인)일 때만 캐시 사본으로 폴백한다.
 *  - manifest · icons 같은 정적 자산은 cache-first + 백그라운드 최신화.
 *  - 드라이브 자동 저장(Google Apps Script)은 교차 출처(script.google.com)라 이 SW 가 가로채지 않는다.
 *  - 새 버전 배포 시 install 에서 skipWaiting(), activate 에서 clients.claim() + 옛 캐시 삭제
 *    → 페이지의 controllerchange 핸들러가 안전 가드(1회 · 30초 쿨다운) 후 자동 리로드.
 */
const SW_VERSION = 'haruensoku-todo-1.1.1';
const CACHE_PREFIX = 'haruensoku-todo-';
const CACHE_NAME = SW_VERSION;
const SCOPE_URL = new URL('./', self.location.href).href;
const SCOPE_PATH = new URL('./', self.location.href).pathname;   // 예: /haruensoku-live/todo/
const INDEX_URL = new URL('./index.html', self.location.href).href;
const DATA_URL = new URL('./data.json', self.location.href).href;
const SW_URL = new URL('./sw.js', self.location.href).href;

const SHELL_URLS = [
  './',
  './index.html',
  './manifest.json',
  './data.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png',
  './icons/favicon-32.png',
  './icons/favicon-16.png'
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
  if (url.origin !== self.location.origin) return;          // 교차 출처는 가로채지도, 캐시하지도 않음
  if (url.pathname.indexOf(SCOPE_PATH) !== 0) return;       // todo/ 스코프 밖은 절대 가로채지 않음
  event.respondWith(handleScope(req, url));
});

async function handleScope(req, url) {
  const cache = await caches.open(CACHE_NAME);
  const path = url.pathname;
  const rest = path.slice(SCOPE_PATH.length);               // '', 'index.html', 'data.json', 'sw.js', 'manifest.json', 'icons/...'

  // 1) index.html · 네비게이션 · data.json · sw.js → network-first + no-store
  if (rest === '' || rest === 'index.html' || rest === 'data.json' || rest === 'sw.js') {
    const cacheKey = rest === 'data.json' ? DATA_URL : (rest === 'sw.js' ? SW_URL : INDEX_URL);
    try {
      const fresh = await fetch(req, { cache: 'no-store' });
      if (fresh && fresh.ok) {
        cache.put(cacheKey, fresh.clone()).catch(() => {});
        return fresh;
      }
    } catch (_) { /* 오프라인 → 아래 캐시 폴백 */ }
    const cached = await cache.match(cacheKey, { ignoreSearch: true });
    if (cached) return cached;
    if (rest === 'data.json' || rest === 'sw.js') return new Response('', { status: 504, statusText: 'offline' });
    return new Response('오프라인 상태예요. 하루엔소쿠 할 일·자동화 보드 앱 셸을 불러오지 못했습니다.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }

  // 2) 정적 자산(manifest · icons): cache-first + 백그라운드 최신화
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

/* 앱에서 즉시 새 버전 적용을 요청할 때 (페이지 → waiting SW) */
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (data && data.type === 'SKIP_WAITING') self.skipWaiting();
});
