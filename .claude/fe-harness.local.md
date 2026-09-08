---
preset: node
language: ko

framework: nextjs
uiLibrary: tailwind
stateManagement: tanstack-query
testRunner: go-test
e2eRunner: playwright
packageManager: npm
componentPattern: feature-based
typescript: true
storybook: false

buildCommand: "npm run build"
testCommand:  "cd server && go test ./..."
lintCommand:  "npm run lint"
typeCheckCommand: "npm run typecheck"
e2eCommand: "npm run e2e"

runServerCommand: "npm run dev"
serverUrl: "http://localhost:3000"

sourceDirs: ["app/", "components/", "lib/", "server/internal/"]
testDirs:   ["tests/", "server/internal/"]

mainBranch: main
featureBranchPrefix: feat/
hotfixBranchPrefix:  hotfix/

commitPrefixes: [Add, Fix, Del, Refactor, Doc, Test, Chore, WIP]
commitCoAuthor: ""

projectConventions: ["CLAUDE.md", "AGENTS.md"]
---

# Project Notes — snap-share

Next.js static export와 Go REST API가 공개·비공개 Google Drive 폴더를 갤러리로 제공한다.

## 핵심 결정사항

- Next.js 16 App Router: production은 `out/`을 Go `webfs`가 서빙한다. 동적 경로는 `__shell` 파일로 연결한다. API 변경 전 설치된 `node_modules/next/dist/docs/`를 확인한다.
- 기본 Google 로그인은 `openid email profile`이다. 계정 화면의 비공개 Drive 연결만 별도 `drive.readonly` 동의를 요청하고 토큰을 암호화 보관한다. owner는 DB jti 세션, guest는 코드 DB 검사로 요청마다 유효성을 확인한다.
- Drive v3는 공개 API key 또는 연결한 owner OAuth로 접근한다. image/*·video/*·PDF·하위 폴더를 지원하며 root부터 각 부모 관계와 resource key를 검증한다. 깊이 10단계, 바로가기는 제외한다. 미리보기는 400/1600px이다.
- 다운로드는 프로젝트/slug 범위의 `/api/projects/{id}/files/{fileId}/raw`, `/api/s/{slug}/files/{fileId}/raw`를 사용한다. 프로젝트의 allowSelection/allowDownload는 독립 권한이며 최소 하나를 허용한다. 코드 권한은 프로젝트 범위 안에서만 허용한다. 다운로드 체크는 평가 하트·별점과 별도다. viewer는 원본 다운로드 불가.
- JSZip은 다운로드를 시작할 때 Worker에서 로드하며 원본 요청은 최대 3개까지 병렬로 실행한다. 진행 창을 접어도 시작 시점의 파일 목록을 유지한다. 권한 변경 시 서버가 활동 중인 전송·ZIP 세션을 확인하고, 명시적 중단 확인을 받은 뒤 취소 ACK/임대 만료를 기다려 변경한다. 프로젝트 변경은 전체, 코드 변경은 해당 코드 범위다. ZIP은 메모리에 생성하므로 대용량 작업은 나눠 받는다.
- 권한 전환과 다운로드 진입은 PostgreSQL project 잠금으로 직렬화하며, 전환 대기 후 실행자의 session/member 권한도 다시 확인한다. 게스트 메타데이터는 5초마다 갱신하며 오래된 평가 응답의 권한보다 우선한다.
- 평가는 코드 ID별 캐시·순차 저장·실패 재시도·일괄 평가/되돌리기를 사용한다. 서버 project→code 잠금으로 장수 제한·제출·마감·폴더 버전을 검사한다.
- 폴더 교체는 keep/reset 선택 필수. 휴지통 이동 시 코드 회수, 복원 시 회수 유지. owner/editor/viewer 권한을 서버에서 구분한다.
- 검색·필터·정렬은 불러온 파일 범위. 전체 폴더 불러오기는 명시적 실행과 취소를 제공한다. 결과 CSV/JSON/TXT·파일명 복사와 Drive 상태 확인 지원.
- 계정 내보내기/탈퇴·기기 세션 회수, 앱 내 완료 알림·코드 활동·이력 제공. 외부 메시지 발송 없음.

## 개발·검증

- `npm run build`: production export. `cd server && go run .`: 실제 API와 정적 화면.
- 개발 화면은 `npm run dev`, API는 다른 터미널에서 `npm run dev:api`. Next 개발 서버의 `/api/*`는 기본 `127.0.0.1:3001`로 연결한다 (`DEV_API_ORIGIN`으로 변경 가능).
- `npm run preview`: API 없는 Go 정적 미리보기, `127.0.0.1:3100`.
- `npm run e2e`: export 빌드 후 Go 정적 미리보기에서 Playwright fixture 테스트.
- `cd server && go test ./...`: 서버 단위 테스트. `TEST_DATABASE_URL`을 설정하면 별도 DB를 자동 생성·삭제하는 PostgreSQL 통합 테스트도 실행한다. 테스트 전용 연결과 CREATE DATABASE 권한이 필요하다.
- `npm run lint`, `npm run typecheck`: 프론트 정적 검증.

## 환경·구조

환경변수의 단일 안내는 `README.md`와 `.env.local.example`을 따른다.

- `app/`: dashboard, projects/new, projects/[projectId], selections, s/[slug], account, policy 화면
- `components/gallery/`: 갤러리, 평가, 다운로드 UI
- `lib/api/`, `types/`: 공통 호출·캐시 키·타입
- `server/internal/{api,auth,drive,store,webfs,config}`: Go 서버
- `server/migrations/`: 순서대로 적용되는 SQL
- `tests/e2e/`: 실제 static export + mock API 브라우저 회귀 테스트

## 컨벤션 우선순위

1. 프로젝트 `CLAUDE.md` / `AGENTS.md`
2. fe-harness:default-conventions
3. 본 profile의 Project Notes

## Out of scope (v2)

- 전체 폴더를 무제한 재귀 탐색하는 기능
- 선택 상태 URL 공유
- 서버 스트리밍 ZIP / 대용량 비동기 다운로드
