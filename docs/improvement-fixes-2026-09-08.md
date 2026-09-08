# 📋 Task Report: Snap Share 기능 결함·성능 수정

기준: `6be47a9` 이후 작업 트리 변경. [원본 조사 보고서](improvement-audit-2026-09-08.md)의 확인된 결함과 직접 연결된 성능 개선을 구현했다. 원본 보고서는 수정 전 기록으로 보존한다. 커밋·푸시·배포는 수행하지 않았다.

## 1. Pre-Review (Plan)

- **Orchestrator Feedback**: 공유 접근 종료, 평가 데이터 보존, 다운로드 파일 누락부터 수정하고 API·DB·브라우저 회귀를 함께 검증한다.
- **독립 리뷰어 Feedback**: 워크플로우 스킬 밖 작업이므로 fresh-context 리뷰어 1명이 검토했다. 대기 중 평가 요청의 `codeId` 확인, 마지막 변이 종료 후 재조회, PostgreSQL 별도 데이터베이스 격리를 권고했다.
- **Refinement**: 권고를 구현했다. 최종 독립 리뷰에서는 이전 코드 검증 응답의 지연 경쟁을 추가 재현해 취소·중복 제출 방지로 수정했다. 다운로드 방식 전환 시 실패 안내를 초기화했고, Neon pooled 연결과 충돌할 수 있는 startup parameter 자동 추가를 제거했다.

| 태스크 | 난이도 | 완료 내용 |
|---|---|---|
| 접근·파일·평가 일관성 | 높음 | DB guard, 파일 소속, 필드별 SQL 갱신, 코드 신원 확인 |
| 화면 상태·다운로드 | 높음 | 저장 직렬화, 코드 전환 취소, ZIP 충돌/부분 실패/이탈 처리 |
| 직접 성능 개선 | 중간 | 관찰 영역, 지연 로드, 소규모 병렬 다운로드, 조회 취소 |
| 서버 신뢰성·검증 | 중간 | 마이그레이션·스트림 제한, 종료·설정 검사, 실제 PG 통합 테스트 |

## 2. Implementation Details

**Assumptions**: 별도 범위 답변이 없어 명확한 결함과 직접적인 개선을 대상으로 진행했다. 원본 보고서의 제품 확장 I01–I28은 구현하지 않았다. 최대 3개 동시 다운로드, 이미지 ZIP의 STORE 방식, 일반 요청/스트림 정지 30초 및 migration 2분은 구현 기본값 선택이다. 관련 코드의 `[Assumption]` 및 아래 한계를 함께 적용한다.

**Key Changes — 기능 항목**

| 원본 ID | 수정 내용 |
|---|---|
| F01–F02 | 코드 회수·만료·프로젝트 일치를 매 요청 DB에서 확인한다. 만료 쿠키를 제거하며 DB 장애 시에는 삭제하지 않는다. JWT/쿠키를 코드 만료와 24시간 중 이른 시각으로 제한한다. 셀렉용 guest 원본 API는 403, owner 다운로드는 유지한다. |
| F03–F05 | 원본·평가 파일의 MIME/삭제/직속 폴더 소속을 확인하고 실제 이름을 저장한다. parents 미제공 또는 resource key가 필요한 파일은 폴더 목록으로 확인한다. Drive 로그에서 URL·API key를 제외한다. |
| F06, F08, F20 | 같은 guest 신원의 저장을 순서대로 처리하고 변경한 필드만 POST한다. 전체 캐시 rollback을 제거하고 마지막 저장 후 재조회한다. 신원별 캐시와 요청 codeId를 사용한다. 새 URL code는 기존 접근권한이 있어도 검증하며, 이전 검증을 취소한다. |
| F07, F16, F22 | ZIP 이름을 평탄화·정규화하고 대소문자/기존 suffix 충돌도 해소한다. 이탈 시 요청을 중단한다. 실패 파일만 재요청하며 받은 파일만 부분 ZIP으로 저장할 수 있다. 개별 파일의 재시도는 이미 전달한 파일을 제외한다. |
| F09, F12–F13 | 추가 페이지 실패 시 기존 사진을 유지하고 하단에서 재시도한다. 썸네일 없는 사진도 표시·선택한다. 미리보기 실패를 표시하고 대체 URL 및 제한된 수동 재시도를 제공한다. |
| F10–F11 | 중립 평가를 결과에서 제외하고, 같은 표시 이름도 고유 codeId로 평가자 수를 계산한다. |
| F14–F15 | resourcekey를 프로젝트에 보존하고 Drive 요청 헤더로 전달한다. 폴더 변경은 갤러리를 새로 구성해 이전 선택을 초기화한다. 현재 목록에 없는 ID는 다운로드 대상에서 제외한다. |
| F17–F19 | 저장소 접근 실패를 격리한다. 별점 방향키와 사진 이동을 분리하고 라디오 포커스를 처리한다. 릴스의 현재 파일 ID와 그리드를 유지하며 닫을 때 해당 사진으로 포커스를 돌린다. |
| F21, F23–F27 | 선택 범위를 ‘불러온 N개’로 명시한다. Drive quota/429/416과 Content-Range를 처리한다. JSON은 단일 객체만 허용하고 끝까지 검사한다. 코드·제목을 trim하고 새 코드의 과거 만료일을 거부한다. |
| F28–F30 | 공개 Drive 접근 종료·ZIP 규모·로그인 쿠키 설명을 정정한다. 코드 만료 시각에 표시를 갱신한다. owner 조회 오류에 재시도와 401 재로그인 링크를 제공한다. 보관 정책 문제 O11은 별도 보류다. |

**Key Changes — 성능·운영 항목**

| 원본 ID | 적용 범위 |
|---|---|
| P01 | viewport 기준 observer로 guest의 자동 전체 페이지 조회를 막았다. owner의 내부 스크롤도 검증했다. |
| P04–P07 | ZIP 원본 최대 3개 동시 요청, STORE, Reels/DownloadDialog/JSZip 지연 로드, 실제 Geist 폰트 적용. 압축 방식의 시간·용량 절감률은 측정하지 않았다. |
| P13–P15 | 코드 목록 실패와 갤러리 로딩 분리, 모든 query fetch에 AbortSignal 전달, raw HEAD에서 media 요청 제거. |
| P02, P10, P18 일부 | Grid 항목 memo·안정 callback, 결과 집계/정렬 memo 분리, 제목만 변경할 때 파일 재조회 방지와 무변경 프로젝트 저장 생략. 가상화·서버 집계·평가 UPSERT 무변경 최적화까지 구현한 것은 아니다. |
| O01–O02 | 기존 E2E 복구, production export + Go webfs 브라우저 fixture, 실제 PostgreSQL API 통합·migration 회귀, CI 검증 구성. 실제 OAuth/Drive와 WebKit·모바일 실측은 포함하지 않는다. |
| O04 일부, O05 | 일반 API 및 raw 권한/metadata 조회에 context 제한. 상류 헤더/본문과 하류 쓰기의 진행 정지 제한, 잘린 스트림 실패 처리. DB pool 크기·연결 예산 튜닝은 보류다. |
| O06–O09 | transaction advisory lock, migration 2분 제한·checksum·legacy baseline 검사·전체 롤백. graceful 종료 후 context 취소/강제 close. OAuth/Drive/base URL/포트/static shell 시작 검사. 실제 Neon pooler 접속 검증은 수행하지 않았다. |
| O12–O13 | 민감 API/raw no-store, 실제 스택·명령으로 개발 profile/README 갱신, 개발 Next→Go API 프록시와 정적 preview 명령. |

핵심 코드: [guest guard](../server/internal/api/slug.go), [파일 접근](../server/internal/api/files.go), [평가 SQL](../server/internal/store/selections.go), [갤러리](../components/gallery/GalleryView.tsx), [다운로드](../components/gallery/DownloadDialog.tsx), [migration](../server/internal/store/migrate.go).

Drive resource key 헤더와 quota 원인 분기는 [Google resource key 명세](https://developers.google.com/workspace/drive/api/guides/resource-keys), [Drive 오류 명세](https://developers.google.com/workspace/drive/api/guides/handle-errors)를 기준으로 구현했다. Next.js API는 설치된 16.2.6 문서를 확인했다.

## 3. Final Convention Review

- **Layer Analysis**: Presentation은 사용자 상태·입력·오류 안내를 담당한다. API는 owner/guest·용도·파일 소속 검증을 공통 처리한다. Store는 원자적인 필드 갱신·활성 코드 조회·트랜잭션 migration을 담당한다.
- **Simplicity Check**: 기존 Go REST/pgx와 TanStack Query 구조를 유지했다. 무제한 병렬 처리나 새 분산 캐시·다운로드 서비스는 추가하지 않았다. 반복 다운로드 처리는 공통 루프로 통합했다.
- **Style Match**: 기존 TypeScript/Go 파일 구조와 API 응답 형태를 유지하고, Go 포맷·타입·lint를 검사했다. 기존 full-field 평가 POST도 허용하며 새 프론트는 codeId와 부분 필드를 보낸다.
- **독립 최종 검토**: 발견된 코드 검증 경쟁, 다운로드 방식 전환 안내, DB startup 호환성 문제를 반영했다. 추가 중대 회귀는 발견하지 못했다.

## 4. Status

| 검증 | 결과 |
|---|---|
| `npm run e2e -- --workers=2` | production build 성공, Chromium 테스트 **22/22 통과** |
| `npm run lint`, `npm run typecheck` | 모두 통과 |
| `TEST_DATABASE_URL=... go test -race ./...` | 실제 PostgreSQL 17 통합 테스트를 포함해 모두 통과 |
| Go 포맷, `git diff --check` | 통과 |
| 실제 Go 시작·개발 API 프록시 | `/api/me` 200, `user:null`, private/no-store 확인 |
| 실제 Go 종료 + SQL 잠금 대기 | SIGTERM 후 **10.1초**, 요청 종료 및 프로세스 종료 확인 |
| CI | workflow 작성·YAML 파싱 확인. GitHub 원격 실행은 하지 않음 |

브라우저에서 초기 50개 목록은 스크롤 전 **1회만** 요청했고, 다음 페이지 실패 후 50개 사진을 유지했다. 중복·경로·suffix 이름 5개가 ZIP의 5개 파일로 보존됐다. 부분 실패 재시도는 성공 파일을 재요청하지 않았다. JSZip 청크는 초기 화면/다운로드 옵션에서 요청되지 않고 ZIP 생성 시점에 요청됐다. owner 폴더 교체·코드 만료·빠른 A→B 코드 검증 전환도 포함한다.

PostgreSQL 통합 테스트는 fixture마다 별도 DB를 생성·삭제한다. 회수/만료, 평가 부분 저장, 신원 불일치, 잘못된 파일/입력, resource key, migration checksum/롤백/baseline/잠금 제한을 확인한다. 외부 Drive는 fake transport다.

**보류 및 한계**: P03/P08–P12/P16–P17/P19의 대용량 ZIP·CDN 압축·공유 캐시·SQL 집계/페이지네이션·인덱스·반응형 썸네일·쿠키 범위·Docker 캐시, O03/O10/O11의 트래픽 예산·관측·기존 OAuth 토큰/보관 정책은 운영 규모나 별도 정책 확인이 필요해 보류했다. P02/P10/P18/O04는 위에 적은 일부만 적용했다. I01–I28의 신규 제품 기능은 제외했다. 실제 Google/Neon·운영 부하·모바일 Safari는 검증하지 않았다.

**배포 시 적용**: `0002_project_resource_key.sql`이 빈 기본값의 resource_key 컬럼을 추가한다. resourcekey가 필요한 기존 프로젝트는 원래 Drive 링크를 다시 저장해야 한다. 이미 내려받은 데이터는 코드 회수로 삭제되지 않으며, ZIP은 여전히 브라우저 메모리를 사용한다.

**Cleanup**: fixture 데이터베이스가 모두 삭제된 것을 확인했고, 작업 전용 PostgreSQL·Go·Next·preview 서버를 종료했다. 임시 DB 디렉터리·실행 파일·로그·리뷰 spec을 삭제했다. 표준 빌드 산출물은 유지한다.
