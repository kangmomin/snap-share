# Snap Share

Google Drive 폴더를 프로젝트로 묶어 공유 코드로 배포하는 Next.js 웹 앱.
소유자는 대시보드에서 프로젝트를 관리하고, 게스트는 공유 코드 하나로 갤러리에 접근합니다.

## 기능

- **Google OAuth 로그인** — Drive `drive.file` 권한 (Google Picker 로 선택한 폴더에만 접근)
- **프로젝트 CRUD** — 폴더 URL + 공유 모드 설정
- **공유 코드 관리** — 메모/만료일 있는 코드 N개 발급, revoke 지원
- **그리드 뷰** — 썸네일 그리드, 클릭 선택 + 드래그 박스 다중 선택
- **릴스 뷰** — 풀스크린 이미지, 위아래 스와이프, 하트 탭으로 선택
- **일괄 다운로드** — JSZip으로 클라이언트 사이드 ZIP 생성 + 진행률 표시
- **게스트 접근** — `/s/<slug>?code=<코드>` 로 코드 검증 → 갤러리 진입 (로그인 불요)
- **로그인 추천 모달** — 게스트에게 1회 노출, "다시 보지 않기" 지원

## 로컬 개발 설정

### 1. 저장소 클론 및 의존성 설치

```bash
git clone <repo-url>
cd snap-share
npm install
```

### 2. Google Cloud Console 설정

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트 생성
2. **APIs & Services → Library** 에서 **Google Drive API** 활성화
3. **APIs & Services → OAuth consent screen** 설정
   - User Type: External (테스트 계정 추가 필요)
   - Scopes: `email`, `profile`, `https://www.googleapis.com/auth/drive.file`
   - Google Picker API 도 활성화: `APIs & Services → Library → Google Picker API`
4. **APIs & Services → Credentials** 에서 OAuth 2.0 Client ID 생성
   - Application type: Web application
   - Authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback/google`
     - (배포 시) `https://your-domain.com/api/auth/callback/google`

### 3. Neon DB 생성

1. [neon.tech](https://neon.tech) 또는 Vercel Storage에서 PostgreSQL DB 생성
2. Connection string 복사 (`postgres://...` 형식)

### 4. 환경변수 설정

```bash
cp .env.local.example .env.local
```

`.env.local` 을 열어 값을 채웁니다:

```env
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
NEXTAUTH_SECRET=random-secret-string  # openssl rand -base64 32
NEXTAUTH_URL=http://localhost:3000
DATABASE_URL=postgres://user:pass@host/dbname

# Google Drive Picker (필수 — 폴더 선택 UI 동작 시 사용)
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-client-id   # GOOGLE_CLIENT_ID 와 동일 값
NEXT_PUBLIC_GOOGLE_API_KEY=your-api-key       # Picker developerKey
NEXT_PUBLIC_GOOGLE_PROJECT_NUMBER=000000000   # Cloud Console 프로젝트 번호 (appId)

# optional: 공개 폴더(shareMode='public') 모드 사용 시
GOOGLE_API_KEY=your-api-key
```

### 5. DB 마이그레이션

```bash
# SQL 파일 생성 (이미 lib/db/migrations/ 에 커밋되어 있음)
npm run db:generate

# DB 에 실제 적용 (DATABASE_URL 필요)
npm run db:migrate
```

### 6. 개발 서버 실행

```bash
npm run dev
```

`http://localhost:3000` 에서 확인합니다.

## 사용 흐름

1. Google 로그인 → `/dashboard`
2. **새 프로젝트** 버튼 → 제목 + 폴더 URL + 공유 모드 입력 → 생성
3. 프로젝트 상세 페이지에서 **공유 코드 발급** (메모/만료일 설정 가능)
4. 발급된 링크 (`/s/<slug>?code=<코드>`) 를 공유
5. 게스트는 코드 검증 후 갤러리에서 이미지 보기 + 다운로드

## 스크립트

```bash
npm run dev          # 개발 서버
npm run build        # 프로덕션 빌드
npm run typecheck    # TypeScript 타입 검사
npm run test         # 단위 테스트 (Vitest)
npm run test:watch   # 테스트 watch 모드
npm run e2e          # E2E 테스트 (Playwright)
npm run lint         # ESLint
npm run db:generate  # Drizzle 마이그레이션 SQL 생성
npm run db:migrate   # DB 에 마이그레이션 적용 (DATABASE_URL 필요)
npm run db:push      # 스키마 직접 push (개발용)
npm run db:studio    # Drizzle Studio (DB UI)
```

## Vercel 배포

1. Vercel 프로젝트 생성 후 환경변수 설정:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `NEXTAUTH_SECRET`
   - `NEXTAUTH_URL` — `https://your-vercel-domain.vercel.app`
   - `AUTH_TRUST_HOST` — `true`
   - `DATABASE_URL` — Neon / Vercel Postgres 연결 문자열
   - `GOOGLE_API_KEY` — (선택) public 모드 사용 시

2. Google Cloud Console에서 Redirect URI에 Vercel 도메인 추가

## 기술 스택

| 영역 | 라이브러리 |
|---|---|
| 라우팅/SSR | Next.js 16 App Router |
| 인증 | next-auth v5 (Google provider) + @auth/drizzle-adapter |
| DB/ORM | Drizzle ORM + @neondatabase/serverless |
| Drive 호출 | googleapis |
| 데이터 fetching | TanStack Query |
| 게스트 JWT | jose (HS256) |
| 클라이언트 zip | JSZip |
| 애니메이션/제스처 | framer-motion |
| 스타일 | Tailwind CSS v4 |

## 주의사항

- **DATABASE_URL 없으면 dev 서버가 기동되지 않습니다** — NextAuth adapter 가 부팅 시 DB 연결을 시도합니다.
  Neon DB 를 먼저 생성하고 `npm run db:migrate` 를 실행한 뒤 개발 서버를 시작하세요.
- **Vercel Hobby** 함수 timeout (10초): ZIP 압축은 클라이언트 사이드에서 처리하므로 제한 없음
- **대용량 폴더**: 수백 장 이상의 이미지를 ZIP으로 받으면 브라우저 메모리 한도에 도달할 수 있음 (v2 out of scope)
- **refresh_token 평문 저장** — MVP. v2에서 application-level 암호화 예정.
