# Snap Share

Google Drive 폴더 링크를 입력받아 이미지를 미리보기하고 선택/일괄 다운로드하는 Next.js 웹 앱.

## 기능

- **Google OAuth 로그인** — Drive readonly 권한
- **그리드 뷰** — 썸네일 그리드, 클릭 선택 + 드래그 박스 다중 선택
- **릴스 뷰** — 풀스크린 이미지, 위아래 스와이프, 하트 탭으로 선택
- **일괄 다운로드** — JSZip으로 클라이언트 사이드 ZIP 생성 + 진행률 표시
- **개별 다운로드** — 서버 프록시를 통한 단일 파일 다운로드 (accessToken 미노출)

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
   - Scopes: `email`, `profile`, `https://www.googleapis.com/auth/drive.readonly`
4. **APIs & Services → Credentials** 에서 OAuth 2.0 Client ID 생성
   - Application type: Web application
   - Authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback/google`
     - (배포 시) `https://your-domain.com/api/auth/callback/google`

### 3. 환경변수 설정

```bash
cp .env.local.example .env.local
```

`.env.local` 을 열어 값을 채웁니다:

```
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
NEXTAUTH_SECRET=random-secret-string  # openssl rand -base64 32
NEXTAUTH_URL=http://localhost:3000
```

### 4. 개발 서버 실행

```bash
npm run dev
```

`http://localhost:3000` 에서 확인합니다.

## 스크립트

```bash
npm run dev        # 개발 서버
npm run build      # 프로덕션 빌드
npm run typecheck  # TypeScript 타입 검사
npm run test       # 단위 테스트 (Vitest)
npm run test:watch # 테스트 watch 모드
npm run e2e        # E2E 테스트 (Playwright, browser 설치 필요)
npm run lint       # ESLint
```

## Vercel 배포

1. Vercel 프로젝트 생성 후 환경변수 설정:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `NEXTAUTH_SECRET`
   - `NEXTAUTH_URL` — `https://your-vercel-domain.vercel.app`
   - `AUTH_TRUST_HOST` — `true`

2. Google Cloud Console에서 Redirect URI에 Vercel 도메인 추가

## 주의사항

- **Vercel Hobby** 함수 timeout (10초): 개별 파일은 서버 프록시 경유, ZIP 압축은 클라이언트 사이드에서 처리하므로 제한 없음
- **대용량 폴더**: 수백 장 이상의 이미지를 ZIP으로 받으면 브라우저 메모리 한도에 도달할 수 있음 (v2 out of scope)
- **하위 폴더 탐색**: 현재 버전에서는 직속 파일만 조회 (v2 out of scope)

## 기술 스택

| 영역 | 라이브러리 |
|---|---|
| 라우팅/SSR | Next.js 16 App Router |
| 인증 | next-auth v5 (Google provider) |
| Drive 호출 | googleapis |
| 데이터 fetching | TanStack Query |
| 클라이언트 zip | JSZip |
| 애니메이션/제스처 | framer-motion |
| 스타일 | Tailwind CSS v4 |
