# Snap Share

Google Drive 폴더를 프로젝트로 묶어 공유 코드로 배포하는 웹 앱.
**Go 단일 바이너리** 백엔드가 API 와 정적 프론트엔드(Next.js static export)를 함께 서빙합니다.
소유자는 대시보드에서 프로젝트를 관리하고, 게스트는 공유 코드 하나로 갤러리에 접근합니다.

## 기능

- **Google OAuth 로그인** — 사용자 식별 전용(openid/email/profile, Drive scope 요청 없음)
- **공개 폴더 모드** — Drive 폴더를 &lsquo;링크가 있는 모든 사용자&rsquo; 로 공유 후 URL 등록 → API key 로만 접근
- **프로젝트 CRUD** — 폴더 URL + 공유 모드 설정
- **공유 코드 관리** — 메모/만료일 있는 코드 N개 발급, revoke 지원
- **그리드 뷰** — 썸네일 그리드, 클릭 선택 + 드래그 박스 다중 선택
- **릴스 뷰** — 풀스크린 이미지, 위아래 스와이프, 하트 탭으로 선택
- **일괄 다운로드** — JSZip으로 클라이언트 사이드 ZIP 생성 + 진행률 표시
- **게스트 접근** — `/s/<slug>?code=<코드>` 로 코드 검증 → 갤러리 진입 (로그인 불요)
- **로그인 추천 모달** — 게스트에게 1회 노출, "다시 보지 않기" 지원

## 아키텍처

```
브라우저 ──> Go 서버 (server/, 단일 바이너리)
              ├─ /api/*        REST API (인증·프로젝트·코드·셀렉·Drive 프록시)
              ├─ 정적 서빙      Next.js static export 산출물 (out/)
              │                 동적 라우트는 __shell placeholder 로 rewrite
              ├─ Neon Postgres  (pgx)
              └─ Google Drive API (plain REST, API key)
```

- 프론트엔드는 `next build` (`output: "export"`) 로 정적 산출물만 생성 — 배포 이미지에 Node 런타임 없음
- 소유자 세션: HS256 JWT 쿠키(`snapshare_session`), 게스트 세션: HS256 JWT 쿠키(`snapshare_guest_<projectId>`)
- 상시 메모리 사용량 수십 MB 수준 (기존 Next.js 서버 ~250MB 에서 절감)

## 로컬 개발 설정

### 1. 저장소 클론 및 의존성 설치

```bash
git clone <repo-url>
cd snap-share
npm install        # 프론트엔드
```

Go 1.25+ 가 필요합니다 (`go.mod` 의 toolchain 이 자동 관리).

### 2. Google Cloud Console 설정

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트 생성
2. **APIs & Services → Library** 에서 **Google Drive API** 활성화
3. **APIs & Services → OAuth consent screen** 설정
   - User Type: External (테스트 계정 추가 필요)
   - Scopes: `openid`, `email`, `profile` (Drive scope 불필요)
4. **APIs & Services → Credentials** 에서 OAuth 2.0 Client ID 생성
   - Application type: Web application
   - Authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback/google`
     - (배포 시) `https://your-domain.com/api/auth/callback/google`
5. **API keys** 에서 Drive API 용 API key 발급 (`GOOGLE_API_KEY`)

### 3. Neon DB 생성

1. [neon.tech](https://neon.tech)에서 PostgreSQL DB 생성
2. Connection string 복사 (`postgres://...` 형식)
3. 스키마는 서버가 기동 시 `server/migrations/*.sql` 을 자동 적용합니다
   (적용 이력은 `snapshare_migrations` 테이블, 기존 drizzle 적용 DB 는 baseline 처리)

### 4. 환경변수 설정

```bash
cp .env.local.example .env.local
```

| 변수 | 용도 |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (로그인) |
| `NEXTAUTH_SECRET` | 세션·게스트 JWT 서명 시크릿 (`openssl rand -base64 32`) |
| `DATABASE_URL` | Neon Postgres 연결 문자열 |
| `GOOGLE_API_KEY` | 공개 폴더 Drive 접근 (필수) |
| `PUBLIC_BASE_URL` | 앱 base URL — OAuth 콜백 구성 (기본 `http://localhost:3000`, 기존 `NEXTAUTH_URL` 도 인식). 프로덕션(TLS 프록시 뒤)에서는 이 값을 https 도메인으로 설정하거나 `NODE_ENV=production` 을 설정해 쿠키 Secure 를 켜라 |
| `PORT` | 리슨 포트 (기본 3000, Railway 가 주입) |
| `STATIC_DIR` | 정적 산출물 경로 (기본 `./out`) |

### 5. 빌드 및 실행

```bash
npm run build                # 프론트엔드 → out/
cd server && go run .        # http://localhost:3000 (out/ 서빙 + API)
```

프론트엔드만 빠르게 수정할 때는 `npm run dev` 도 쓸 수 있지만, API 는 Go 서버가
제공하므로 dev 서버 단독으로는 로그인/데이터가 동작하지 않습니다.
(Go 서버를 3000 이 아닌 포트로 띄우고 Next rewrites 로 프록시하는 구성은 필요 시 추가)

## 사용 흐름

1. Google 로그인 → `/dashboard`
2. **새 프로젝트** 버튼 → 제목 + 폴더 URL + 공유 모드 입력 → 생성
3. 프로젝트 상세 페이지에서 **공유 코드 발급** (메모/만료일 설정 가능)
4. 발급된 링크 (`/s/<slug>?code=<코드>`) 를 공유
5. 게스트는 코드 검증 후 갤러리에서 이미지 보기 + 다운로드

## 스크립트

```bash
npm run build        # 프론트엔드 static export (out/)
npm run typecheck    # TypeScript 타입 검사
npm run lint         # ESLint
npm run e2e          # E2E 테스트 (Playwright) — Go 서버 기동 필요

cd server
go build ./...       # 서버 빌드
go test ./...        # 서버 단위 테스트 (JWT 호환·폴더 ID 파싱·정적 서빙 규칙 등)
go run .             # 서버 실행
```

## Railway 배포

리포 루트의 `Dockerfile` (멀티스테이지: node 빌드 → go 빌드 → distroless 런타임)을
Railway 가 자동 인식합니다.

1. Railway 프로젝트 생성 후 환경변수 설정:
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
   - `NEXTAUTH_SECRET` — 기존 값 유지 시 발급된 게스트 코드 쿠키가 계속 유효
   - `DATABASE_URL` — Neon 연결 문자열
   - `GOOGLE_API_KEY`
   - `PUBLIC_BASE_URL` — `https://your-domain.up.railway.app`
2. Google Cloud Console 의 Redirect URI 에 배포 도메인 추가
   (`https://.../api/auth/callback/google` — 경로는 기존 NextAuth 시절과 동일)

## 주의사항

- **기존 NextAuth 세션은 호환되지 않습니다** — 전환 배포 후 소유자는 재로그인 1회 필요.
  게스트 쿠키(공유 코드)는 형식이 동일해 그대로 유효합니다.
- **대용량 폴더**: 수백 장 이상의 이미지를 ZIP으로 받으면 브라우저 메모리 한도에 도달할 수 있음 (v2 out of scope)
- DB 스키마 변경 시 `server/migrations/` 에 새 SQL 파일을 추가하면 다음 기동 때 자동 적용됨
  (statement 구분은 `--> statement-breakpoint` 마커)
