---
preset: node
language: ko

framework: nextjs
uiLibrary: tailwind
stateManagement: tanstack-query
testRunner: vitest
e2eRunner: playwright
packageManager: npm
componentPattern: feature-based
typescript: true
storybook: false

buildCommand: "npm run build"
testCommand:  "npm run test"
lintCommand:  "npm run lint"
typeCheckCommand: "npm run typecheck"
e2eCommand: "npm run e2e"

runServerCommand: "npm run dev"
serverUrl: "http://localhost:3000"

sourceDirs: ["app/", "components/", "lib/"]
testDirs:   ["__tests__/", "tests/"]

mainBranch: main
featureBranchPrefix: feat/
hotfixBranchPrefix:  hotfix/

commitPrefixes: [Add, Fix, Del, Refactor, Doc, Test, Chore, WIP]
commitCoAuthor: ""

projectConventions: ["CLAUDE.md", "AGENTS.md"]
---

# Project Notes — snap-share

Google Drive 폴더 링크를 입력받아 이미지를 미리보기/선택/일괄 다운로드하는 Next.js 웹 앱.

## 핵심 결정사항

- **Next.js 16.2.6** App Router (스캐폴드 기준 최신). `AGENTS.md` 의 *"This is NOT the Next.js you know"* 경고 — API 변경 가능성 있으므로 핵심 API(`route handler`, `cookies`, `headers`, route param 처리 등) 사용 시 `node_modules/next/dist/docs/` 또는 공식 문서 확인 필수.
- **Auth.js v5 (next-auth@beta)** + Google provider. Scope: `https://www.googleapis.com/auth/drive.file` (Google Picker 로 선택한 파일/폴더에만 접근). JWT 세션에 access/refresh token 저장, 만료 시 자동 갱신.
- **googleapis** (Drive API v3): 폴더 직속 `image/*` 파일만 조회. `thumbnailLink` 의 `=s220` 부분을 그리드용 `=s400`, 릴스용 `=s2000` 으로 치환.
- **다운로드 전략**: 클라이언트 사이드 JSZip + 서버 프록시 `/api/files/[id]/raw`. Vercel Hobby 함수 timeout(10s) 회피 + 진행률 UX.
- **두 가지 선택 모드**: 그리드 (클릭 + 드래그 박스), 릴스 (풀스크린 위↑스와이프 + 하트 탭).

## Tech Stack

| 영역 | 라이브러리 |
|---|---|
| 라우팅/SSR | Next.js 16 App Router |
| 인증 | next-auth v5 (Google provider) |
| Drive 호출 | googleapis |
| 데이터 fetching | TanStack Query (무한 스크롤/캐시) |
| 클라이언트 zip | JSZip |
| 애니메이션/제스처 | framer-motion |
| 아이콘 | lucide-react |
| 스타일 | Tailwind CSS v4 |

## 환경변수

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
NEXTAUTH_SECRET=
NEXTAUTH_URL=http://localhost:3000  # 배포 시 프로덕션 URL
```

Google Cloud Console: Drive API 활성화, OAuth consent screen, OAuth client(Web).
Redirect URI: `http://localhost:3000/api/auth/callback/google` 와 배포 도메인.

## 디렉터리 컨벤션 (feature-based)

```
app/
├─ (auth)/                            # 인증 관련 라우트 그룹
├─ folder/[folderId]/
│  ├─ page.tsx
│  └─ _components/                    # 폴더 화면 전용 컴포넌트
├─ api/
│  ├─ auth/[...nextauth]/route.ts
│  ├─ files/route.ts
│  └─ files/[fileId]/raw/route.ts
└─ page.tsx                           # 폴더 URL 입력 화면

components/                           # 전역 재사용 UI
lib/                                  # auth, drive, folderId 등 도메인 유틸
```

## 컨벤션 우선순위

1. 프로젝트 `CLAUDE.md` / `AGENTS.md`
2. fe-harness:default-conventions
3. 본 profile 의 Project Notes

## Out of scope (v2)

- 하위 폴더 재귀 탐색
- 비디오/PDF 등 다른 미디어 타입
- 선택 상태 URL 공유
- 정렬/필터 (촬영일/크기/이름)
