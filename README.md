# Snap Share

Google Drive 폴더를 프로젝트로 묶어 공유 코드로 배포하는 웹 앱.
**Go 단일 바이너리** 백엔드가 API 와 정적 프론트엔드(Next.js static export)를 함께 서빙합니다.
소유자는 대시보드에서 프로젝트를 관리하고, 게스트는 공유 코드 하나로 갤러리에 접근합니다.

## 기능

- **공개·비공개 Drive 연결** — 공개 링크는 API key로 읽습니다. 비공개 폴더는 계정 화면에서 별도 `drive.readonly` 동의를 받은 후 등록합니다. 기본 Google 로그인은 `openid/email/profile`만 요청합니다.
- **프로젝트 관리** — 검색·즐겨찾기·대표 썸네일·진행 현황, 보관/휴지통/복원과 설정 복제, 공유 일시 중지. 폴더 교체 시 기존 코드·평가 유지 또는 초기화를 선택합니다.
- **독립 권한** — 셀렉과 다운로드를 각각 허용해 둘 다 또는 하나만 제공합니다. 프로젝트가 허용한 범위 안에서 코드별로 제한하며, 다운로드 체크와 평가 하트·별점은 별도로 유지합니다.
- **수신자별 공유 코드** — 메모·만료·셀렉/원본 권한·입장 횟수·평가 장수 설정, 최대 50명 일괄 발급·회수, QR·기기 공유·직접 복사 링크.
- **버전 (셀렉 / n차 보정)** — 프로젝트 폴더를 기본 버전(이름 변경 가능)으로 두고, 1차·2차 보정 등 추가 버전마다 별도 Drive 폴더 링크 또는 프로젝트 폴더의 하위 폴더를 연결합니다. 버전별 게스트 공개·원본 다운로드를 설정하며, 게스트는 하나의 코드로 공개된 버전을 탭으로 전환합니다. 평가와 최종 제출은 기본 버전에서 진행합니다. 공유 코드마다 접근 가능한 버전을 고를 수 있습니다(기본값은 공개된 모든 버전).
- **갤러리와 미디어** — 각 버전 폴더에 바로 들어 있는 파일만 표시(하위 폴더는 소유자 포함 누구에게도 보이지 않음), 불러온 파일 검색·자연 이름/촬영일/크기 정렬·촬영일별 묶기, 좋아요/별점/미평가/선택 필터. 이미지 확대·두 사진 비교, 권한이 있는 비디오/PDF 브라우저 뷰어.
- **평가 워크플로우** — 그리드·릴스 평가, 일괄 평가와 마지막 작업 되돌리기, 자동 저장 상태·실패 재시도, 최종 제출과 관리자 재개, 마감 후 편집 잠금.
- **결과와 협업** — 썸네일·원본 다운로드, 코드/별점/전체 동의 필터·개인별 비교, CSV/JSON/TXT·편집 도구용 파일명 복사, Drive 파일 삭제·이동·이름 변경 확인, 수동/30초 자동 갱신.
- **팀과 활동** — 확인된 Google 이메일로 공동 관리자·결과 열람자 추가. 코드별 최근 활동·평가 수·제출 여부, 변경 이력과 앱 내 완료 알림/수신 설정.
- **다운로드** — 파일명 충돌 없는 ZIP, 최대 3개 동시 수신, bytes·용량·남은 시간·파일별 결과, 부분 성공 ZIP 저장·실패 파일 재시도·취소. 진행 창을 작게 접고 평가를 계속할 수 있으며, 시작할 때 선택한 파일 목록으로 다운로드합니다.
- **계정 관리** — 데이터 JSON 내보내기·직접 탈퇴, 기기별/전체 세션 회수, 비공개 Drive 연결 해제.
- **게스트 접근** — `/s/<slug>?code=<코드>` 인증으로 로그인 없이 입장. 한 코드를 함께 사용하면 평가도 함께 수정됩니다.

## 아키텍처

```
브라우저 ──> Go 서버 (server/, 단일 바이너리)
              ├─ /api/*        REST API (인증·프로젝트·코드·셀렉·Drive 프록시)
              ├─ 정적 서빙      Next.js static export 산출물 (out/)
              │                 동적 라우트는 __shell placeholder 로 rewrite
              ├─ Neon Postgres  (pgx)
              └─ Google Drive API (REST, 공개 API key / 선택적 OAuth)
```

- 프론트엔드는 `next build` (`output: "export"`) 로 정적 산출물만 생성 — 배포 이미지에 Node 런타임 없음
- 소유자 세션: DB에서 회수 가능한 jti를 가진 HS256 JWT 쿠키(`snapshare_session`). 게스트 JWT도 코드의 현재 유효성을 DB에서 검사합니다.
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
   - 기본 Scopes: `openid`, `email`, `profile`
   - 비공개 연결을 사용할 경우 `https://www.googleapis.com/auth/drive.readonly`도 동의 화면에 등록합니다. Google의 공개 배포 검증 요건은 [Drive scope 안내](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)를 확인하세요.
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
   (적용 이력·checksum은 `snapshare_migrations` 테이블. 기존 drizzle DB는 필수 컬럼·제약을 검사한 뒤 baseline 처리)

### 4. 환경변수 설정

```bash
cp .env.local.example .env.local
```

| 변수 | 용도 |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (로그인·선택적 Drive 연결) |
| `NEXTAUTH_SECRET` | JWT 서명·비공개 Drive 토큰 암호화 키 (`openssl rand -base64 32`). 값을 바꾸면 기존 토큰을 해독할 수 없어 Drive 재연결 필요 |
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

핫 리로드 개발은 위 `npm run build`를 한 번 실행한 뒤 두 터미널에서 실행합니다.

```bash
npm run dev:api    # Go API: localhost:3001, OAuth callback origin: localhost:3000
npm run dev        # Next 개발 화면: localhost:3000, /api/*를 Go로 프록시
```

다른 API 주소를 쓰려면 개발 화면 실행 시 `DEV_API_ORIGIN`을 설정합니다. production build에는 이 프록시를 넣지 않습니다.
`npm run preview`는 `127.0.0.1:3100`에서 정적 화면만 서빙하며 API는 제공하지 않습니다.

## 사용 흐름

1. Google 로그인 → `/dashboard`
2. **새 프로젝트** 버튼 → 제목 + 폴더 URL + Drive 연결 방식 + 셀렉/다운로드 권한 입력 → 생성
3. 프로젝트 상세 페이지에서 **공유 코드 발급** (메모/만료일 설정 가능)
4. 발급된 링크 (`/s/<slug>?code=<코드>`) 를 공유
5. 게스트는 코드 검증 후 미디어를 열람하고 허용된 평가·다운로드 수행
6. 셀렉 권한이 있는 게스트가 최종 제출하면 앱 내 완료 알림 확인 → 결과 필터·내보내기
7. 필요하면 `/account`에서 기기·Drive 연결·데이터 관리

## 스크립트

```bash
npm run build        # 프론트엔드 static export (out/)
npm run typecheck    # TypeScript 타입 검사
npm run lint         # ESLint
npm run e2e          # export 빌드 + Go 정적 미리보기 자동 시작 + Playwright fixture 테스트
npm run preview      # 이미 빌드한 정적 화면 확인 (API 없음)

cd server
go build ./...       # 서버 빌드
go test ./...        # 단위 테스트, TEST_DATABASE_URL 설정 시 DB 통합 테스트 포함
go run .             # 서버 실행
```

### 통합 테스트

```bash
npx playwright install chromium
cd server
TEST_DATABASE_URL='postgres://test_user:test_password@127.0.0.1:5432/postgres?sslmode=disable' go test -race ./...
```

`TEST_DATABASE_URL`은 **테스트 전용 PostgreSQL** 연결을 지정합니다. 연결 사용자에게 CREATE DATABASE 권한이 필요합니다. 각 fixture가 고유 DB를 생성하고 migration을 적용한 뒤 삭제합니다. 환경변수가 없으면 DB 통합 테스트만 skip됩니다. Drive 응답은 fake transport를 사용하며 실제 Google 계정은 필요하지 않습니다.
브라우저 테스트는 실제 export/Go 정적 핸들러와 mock API를 사용합니다. 실제 Google 계정과 Drive는 호출하지 않습니다. 서버 통합 테스트는 가짜 Google 응답으로 OAuth 콜백·동의 범위·계정 바인딩과 토큰 갱신 경쟁을 검증합니다. CI는 PostgreSQL 서비스와 함께 build/lint/typecheck/Go race/browser 검증을 실행하도록 구성되어 있습니다.

### 접근·실패 처리

- 프로젝트 권한 변경은 해당 프로젝트의 진행 중 다운로드를, 코드 권한 변경은 해당 코드의 다운로드를 확인합니다. 작업이 있으면 `409 DOWNLOADS_ACTIVE`와 건수를 반환합니다. 확인창 취소 시 기존 권한과 다운로드를 유지하고, 승인 시 전송·ZIP 생성의 중단을 확인한 뒤 변경합니다. 검증 오류가 있는 설정은 중단 전에 거절합니다.
- 다운로드 세션은 `/api/projects/{id}/downloads` 또는 `/api/s/{slug}/downloads`에서 시작하며, 파일 수신과 Worker ZIP 생성을 포함합니다. 원본·원본 미리보기·Range 전송도 서버가 추적합니다. 15초 임대를 브라우저는 3초마다 갱신하고 저장 직전에 다시 검사합니다. 서버 인스턴스들은 PostgreSQL의 전환 상태로 중단을 공유하며 새 다운로드 진입을 잠시 막습니다. 응답 없는 작업은 임대 만료 후 종료로 판단하고, 갱신에 실패한 브라우저는 저장하지 않습니다.
- `0004_independent_permissions.sql`은 기존 용도와 코드별 다운로드 예외를 새 권한으로 이관합니다. 기존 셀렉 프로젝트에 다운로드 허용 코드가 있으면 프로젝트는 두 권한을 허용하고, 기존 기본 코드의 다운로드 차단을 명시적으로 보존합니다. 저장된 평가는 권한을 껐다 켜도 유지합니다.
- 이미 발급한 guest JWT도 새 API 요청마다 코드의 회수·만료 상태를 확인합니다. JWT/쿠키 유효기간은 코드 만료와 24시간 중 이른 시각까지입니다. 이미 받은 파일·미리보기는 회수하지 못합니다.
- 평가 POST는 `driveFileId`, 현재 `codeId`, 변경한 `liked` 또는 `rating`을 보냅니다. `rating: null`은 별점 해제이며 생략한 필드는 유지합니다. Drive에서 확인한 실제 파일명을 저장합니다.
- `resourcekey`가 포함된 Drive 폴더 링크는 키까지 보존합니다. 기존 프로젝트에는 `0002_project_resource_key.sql`이 빈 기본값 컬럼을 추가하므로 필요한 경우 원래 링크를 다시 저장하세요.
- 일반 API와 원본 요청의 권한·메타데이터 조회에는 30초 context 제한을 적용합니다. migration은 트랜잭션 잠금과 2분 전체 제한을 사용합니다. DB pool 크기와 인스턴스별 연결 예산은 배포 환경에 맞춰 설정해야 합니다.
- 원본 스트림은 헤더·본문이 30초간 진행하지 않으면 중단합니다. 클라이언트 쓰기에는 현재 다운로드 임대의 만료 시각까지 제한을 두며, 취소 신호를 받으면 즉시 끊습니다. 진행 중인 장시간 다운로드의 전체 길이에는 별도 제한을 두지 않습니다.
- 시작 시 OAuth/Drive 필수 설정, base URL, 포트, 정적 shell 파일을 검사합니다. 비정상 설정이면 요청을 받기 전에 종료합니다.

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

- **기기 세션 도입 전 소유자 JWT와 기존 NextAuth 세션은 재로그인이 필요합니다** — `0003_feature_workflows.sql` 적용 후 1회 다시 로그인해 주세요.
  게스트 쿠키(공유 코드)는 형식이 동일해 그대로 유효합니다.
- **대용량 폴더**: 수백 장 이상의 이미지를 ZIP으로 받으면 브라우저 메모리 한도에 도달할 수 있음
- DB 스키마 변경 시 `server/migrations/` 에 새 SQL 파일을 추가하면 다음 기동 때 자동 적용됨
  (statement 구분은 `--> statement-breakpoint` 마커)

## 기능 정책과 마이그레이션

- `0003_feature_workflows.sql`은 프로젝트 상태/버전·코드 정책·하위 경로, 팀·즐겨찾기·기기 세션·암호화된 Drive 연결·활동 이력을 추가합니다. 기존 로그인 토큰 컬럼은 더 이상 쓰지 않아 비웁니다. 기존 프로젝트/코드/평가는 유지합니다.
- 소유자만 루트 폴더·공유 방식·멤버·프로젝트 생명주기를 관리합니다. 공동 관리자는 일반 설정·코드·원본·결과·이력을 관리하고, 열람자는 결과·썸네일만 읽습니다.
- 보관은 게스트 접근을 중지합니다. 휴지통 이동은 공유 코드도 회수하며 복원해도 그 코드를 다시 활성화하지 않습니다. 복제는 제목·폴더·용도·연결 방식만 복사하고 코드·평가·멤버·마감은 복사하지 않습니다.
- 최종 제출은 해당 코드의 평가를 잠급니다. 관리자가 재개할 수 있지만 지난 마감도 함께 연장해야 새 평가를 저장할 수 있습니다. 선택 장수는 좋아요 또는 별점이 있는 파일 수입니다.
- `0006_code_versions.sql`은 공유 코드별 접근 버전(`version_ids`)을 추가합니다. 비어 있으면(NULL) 이후 추가되는 버전을 포함한 공개된 모든 버전이고, 목록이면 그 버전만 보입니다. 비공개 버전은 목록에 있어도 보이지 않으며, 기본 버전을 빼면 그 코드는 평가·최종 제출을 할 수 없습니다. 버전을 삭제하면 코드 목록에서도 빠지고, 그 버전만 허용했던 코드는 다른 버전으로 넓어지지 않습니다. 접근 버전 변경은 다른 권한 변경처럼 진행 중인 다운로드 중단 확인을 거칩니다.
- 최대 입장 횟수는 새로운 유효 게스트 세션의 코드 인증 횟수입니다. 동일한 유효 세션의 재인증은 차감하지 않습니다. 게스트 세션이 만료되면 다음 입장은 새 횟수로 계산합니다.
- 검색/정렬/필터의 범위는 현재 불러온 파일입니다. 모두 불러오기는 명시적으로 실행·취소합니다. 대시보드 미디어 수는 첫 페이지 직속 파일 수이며 다음 페이지가 있으면 `+`를 표시합니다. 하위 폴더는 갤러리 목록에 나오지 않고 `?path=` 로 직접 요청해도 404 입니다. 하위 폴더를 보여주려면 버전으로 연결합니다(버전 추가 화면은 편집자 전용 `/subfolders` 목록을 씁니다). 예전에 하위 폴더에서 남긴 평가는 결과에 그대로 남지만 해당 파일은 더 이상 열 수 없습니다. 바로가기 대상은 따라가지 않습니다.
- 썸네일이 없는 형식은 안내를 표시합니다. 이미지 변환 서버는 없으며 비디오/PDF 재생은 브라우저가 지원하는 코덱/형식에 따릅니다. 전체 원본 미리보기는 다운로드 권한이 있어야 사용할 수 있습니다.
- 비공개 토큰은 별도 암호화 저장소에 보관하고 API 응답/내보내기에 포함하지 않습니다. 동시 refresh와 연결 해제/재연결은 원래 암호문 비교로 충돌을 처리합니다. 앱 연결 해제는 로컬 자격 증명을 삭제하며 Google 측 앱 동의 취소는 계정의 연결된 앱 설정에서 별도로 할 수 있습니다.
- 알림은 앱 안에서만 제공합니다. 최근 알림 50건·이력 100건을 보여주며 프로젝트·평가 기록은 계정 삭제까지 보관합니다. 게스트 이력은 자신의 코드로 제한합니다. 기기 기록은 브라우저 정보·생성/최근 활동/만료 시각만 저장하고 IP를 수집하지 않습니다.

기능별 범위·검증·제약은 [추가 기능 작업 보고서](docs/feature-expansion-2026-09-08.md)를 참고하세요.
