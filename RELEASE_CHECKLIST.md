# PWA 배포 전 필수 체크리스트

홈 화면에 추가하는 모든 엔트리 페이지(`/`, `/cost/`, `/preview/`)는 배포 전 아래 6개를 반드시 확인한다.

1. `<link rel="icon" type="image/png" sizes="192x192">`, `sizes="512x512"`, `<link rel="shortcut icon">` 3종 포함
2. `<link rel="apple-touch-icon">` 포함
3. `<link rel="manifest" href="manifest.json">` + `manifest.json` JSON 문법·아이콘 경로(`any` + `maskable`) HTTP 200 확인
4. `<meta name="theme-color">` 중복 없이 단일 색상
5. `sw.js` 스코프 간섭 여부 확인 (`/cost/`·`/preview/` 제외 가드 유지, `/preview/`는 SW 미등록)
6. 공개 저장소 비밀값·개인정보 스캔 + 배포 후 실제 URL `HTTP 200` 확인
