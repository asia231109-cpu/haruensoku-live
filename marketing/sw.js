/* 하루엔소쿠 마케팅실 본판 PWA — Service Worker (/marketing/ 스코프 전용) · v1.0.5
 *
 * 원칙
 *  - 이 SW 는 자기 스코프(BASE + 'marketing/') 아래 경로만 가로채고 캐시한다.
 *    (예외 1곳: 영업 스케줄 store_schedule.json — 앱이 스코프 안 가상 경로 ./store_schedule.json 을 요청하면
 *     이 SW 가 원본 ../store_schedule.json 을 직접 fetch 해서 네트워크 우선으로 돌려주고, 실패(오프라인)일 때만
 *     캐시된 사본으로 폴백한다. SW 안의 fetch 는 다른 SW 에 가로채이지 않는다.)
 *  - 루트(/) · /cost/ · /preview/ · /trading/ · 교차 출처(script.google.com 등)는 respondWith 자체를 하지 않는다 → 각자 스코프 / 네트워크 직통.
 *  - 실시간 API(script.google.com · `&_t=` 캐시버스터가 붙은 요청 · /exec)는 절대 캐시하지 않는다.
 *  - index.html · 네비게이션 요청은 network-first(cache: 'no-store') → 새 배포 즉시 반영, 실패(오프라인)일 때만 캐시 폴백.
 *  - 새 버전 배포 시 install 에서 skipWaiting(), activate 에서 clients.claim() + 옛 캐시 삭제
 *    → 페이지의 controllerchange 핸들러가 안전 가드(1회) 후 자동 리로드.
 */
const SW_VERSION = 'haruensoku-marketing-1.0.5';
const CACHE_PREFIX = 'haruensoku-marketing-';
const CACHE_NAME = SW_VERSION;
const SCOPE_URL = new URL('./', self.location.href).href;
const SCOPE_PATH = new URL('./', self.location.href).pathname;   // 예: /haruensoku-live/marketing/
const INDEX_URL = new URL('./index.html', self.location.href).href;
const SCHEDULE_PROXY_PATH = SCOPE_PATH + 'store_schedule.json';   // 앱이 요청하는 스코프 안 가상 경로
const SCHEDULE_PROXY_URL = new URL('./store_schedule.json', self.location.href).href;
const SCHEDULE_REAL_URL = new URL('../store_schedule.json', self.location.href).href;   // 단일 진실 데이터 원본

const SHELL_URLS = [
  './',
  './index.html',
  './manifest.json',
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
      .then((cache) =>
        cache.addAll(SHELL_URLS.map((u) => new Request(u, { cache: 'reload' })))
          .catch(() => { /* 첫 설치 오프라인이어도 설치는 계속 */ })
          .then(() => cache.add(new Request(SCHEDULE_REAL_URL, { cache: 'reload' })).catch(() => { /* 스케줄 사본은 오프라인 폴백용 — 실패해도 설치는 계속 */ }))
      )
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
  if (url.origin !== self.location.origin) return;              // 교차 출처(script.google.com 등)는 가로채지도, 캐시하지도 않음
  if (url.pathname === SCHEDULE_PROXY_PATH) {                   // 영업 스케줄: 스코프 안 가상 경로 → 원본을 네트워크 우선(실패 시 캐시 폴백)
    event.respondWith(handleSchedule());
    return;
  }
  if (url.pathname.indexOf(SCOPE_PATH) !== 0) return;           // marketing/ 스코프 밖은 절대 가로채지 않음
  if (url.searchParams.has('_t') || /\/exec(\/|$)/.test(url.pathname)) return;  // API 호출은 캐시 금지 → 네트워크 직통
  event.respondWith(handleScope(req, url));
});

/* 영업 스케줄: 네트워크 우선(no-store) → 실패(오프라인) 시 캐시 사본 → 없으면 504(앱은 내장 기본값으로 폴백) */
async function handleSchedule() {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetch(SCHEDULE_REAL_URL, { cache: 'no-store' });
    if (fresh && fresh.ok) {
      cache.put(SCHEDULE_REAL_URL, fresh.clone()).catch(() => {});
      return fresh;
    }
  } catch (_) { /* 오프라인 → 아래 캐시 폴백 */ }
  const cached = await cache.match(SCHEDULE_REAL_URL) || await cache.match(SCHEDULE_PROXY_URL);
  if (cached) return cached;
  return new Response('', { status: 504, statusText: 'offline' });
}

async function handleScope(req, url) {
  const cache = await caches.open(CACHE_NAME);
  const path = url.pathname;
  const isNavigation = req.mode === 'navigate' || path === SCOPE_PATH || path === SCOPE_PATH + 'index.html';

  if (isNavigation) {
    // network-first + no-store: 새 배포 index.html 즉시 반영, 실패(오프라인)일 때만 캐시된 셸
    try {
      const fresh = await fetch(req, { cache: 'no-store' });
      if (fresh && fresh.ok) {
        cache.put(INDEX_URL, fresh.clone()).catch(() => {});
        return fresh;
      }
    } catch (_) { /* 오프라인 → 아래 캐시 폴백 */ }
    const cached = await cache.match(INDEX_URL) || await cache.match(SCOPE_URL);
    if (cached) return cached;
    return new Response('오프라인 상태예요. 하루엔소쿠 마케팅실 앱 셸을 불러오지 못했습니다.', {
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

/* 앱에서 즉시 새 버전 적용을 요청할 때 (페이지 → waiting SW) */
self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (data && data.type === 'SKIP_WAITING') self.skipWaiting();
});
