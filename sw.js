/* 하루엔소쿠 종합상황실 PWA — Service Worker (오프라인 앱 셸 전용)
 *
 * 원칙
 *  - 같은 출처(GitHub Pages)의 정적 앱 셸(index.html · manifest · icons)만 캐시한다.
 *  - 실시간 API(script.google.com / script.googleusercontent.com 포함 모든 교차 출처 요청)는
 *    절대 가로채지도, 캐시하지도 않는다 → 항상 브라우저가 네트워크로 직통 조회한다.
 *  - 새 버전 배포 시 install 에서 skipWaiting(), activate 에서 clients.claim() + 옛 캐시 삭제.
 */
const SW_VERSION = '1.8.0';
const BASE_PATH = new URL('./', self.location.href).pathname;
const CACHE_PREFIX = 'haruensoku-pwa-';
const CACHE_NAME = CACHE_PREFIX + SW_VERSION;

const INDEX_URL = new URL('./index.html', self.location.href).href;
const HUB_URL = new URL('./app/', self.location.href).href; // 통합 앱
const SHELL_URLS = [
  HUB_URL,
  new URL('./app/engine.js', self.location.href).href,
  new URL('./app/costs.js', self.location.href).href,
  new URL('./', self.location.href).href,
  INDEX_URL,
  new URL('./manifest.json', self.location.href).href,
  new URL('./icons/icon-192.png', self.location.href).href,
  new URL('./icons/icon-512.png', self.location.href).href,
  new URL('./icons/icon-maskable-192.png', self.location.href).href,
  new URL('./icons/icon-maskable-512.png', self.location.href).href
];

/* 실시간 API 호스트 — 절대 캐시 금지 (방어적으로 명시) */
function isLiveApiHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'script.google.com' || h === 'script.googleusercontent.com' || h.endsWith('.googleusercontent.com');
}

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

/* 같은 출처의 앱 셸 요청만 처리. 그 외(특히 실시간 API)는 respondWith 자체를 호출하지 않는다 → 네트워크 직통 */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;      // 모든 교차 출처(실시간 API 포함) 캐시 0 · 항상 네트워크 직통
  if (isLiveApiHost(url.hostname)) return;              // 이중 방어
  if (url.pathname.startsWith(BASE_PATH + 'cost/')) return; // 원가율 레시피 서브 PWA 보호
  if (url.pathname.startsWith(BASE_PATH + 'preview/')) return; // 미리보기 채널 3종 — 캐시 간섭 금지(항상 최신본)
  if (url.pathname.startsWith(BASE_PATH + 'trading/')) return; // 모의투자 본판 서브 PWA 보호 (trading/sw.js 가 자기 스코프만 캐시)
  if (url.pathname.startsWith(BASE_PATH + 'marketing/')) return; // 마케팅실 본판 서브 PWA 보호 (marketing/sw.js 가 자기 스코프만 캐시)
  if (url.pathname.startsWith(BASE_PATH + 'todo/')) return; // 할 일·자동화 보드 서브 PWA 보호 (todo/sw.js 가 자기 스코프만 캐시)
  if (url.pathname.startsWith(BASE_PATH + 'download/')) return; // 전용 앱 설치 파일
  event.respondWith(handleAppShell(req, url));
});

async function handleAppShell(req, url) {
  const cache = await caches.open(CACHE_NAME);
  const path = url.pathname;
  const isNavigation = req.mode === 'navigate' || path.endsWith('/') || path.endsWith('/index.html');
  const isEngine = path === BASE_PATH + 'app/engine.js' || path === BASE_PATH + 'app/costs.js'; // 화면과 계산 엔진의 버전이 어긋나지 않게 같이 network-first

  if (isNavigation || isEngine) {
    const shellUrl = isEngine ? url.origin + path : path.startsWith(BASE_PATH + 'app/') ? HUB_URL : INDEX_URL; // 두 화면의 캐시가 섞이지 않게 분리
    // network-first: 새 버전 index.html 이 배포되면 즉시 반영, 오프라인이면 캐시된 셸
    try {
      const fresh = await fetch(req, { cache: 'no-store' });
      if (fresh && fresh.ok) {
        cache.put(shellUrl, fresh.clone()).catch(() => {});
        return fresh;
      }
    } catch (_) { /* 오프라인 → 아래 캐시 */ }
    const cached = await cache.match(shellUrl);
    if (cached) return cached;
    return new Response('오프라인 상태예요. 하루엔소쿠 종합상황실 앱 셸을 불러오지 못했습니다.', {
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
