# 📋 Task Report: 추가 기능 I01–I28 구현

2026-09-08 사용자가 추가 기능 제안을 수락하여 [개선점 보고서](improvement-audit-2026-09-08.md)의 I01–I28을 구현했다. 앞서 완료한 [결함 수정](improvement-fixes-2026-09-08.md)을 유지한 상태에서 진행했다. 배포·커밋·푸시는 수행하지 않았다.

## 1. Pre-Review (Plan)

- **Orchestrator Feedback**: 기존 Next.js static export + Go/pgx 구조를 유지한다. 단순 UI 확장과 함께 권한·제출·마감·폴더 교체의 서버 계약을 먼저 정의한다. 세부 작업 7개와 난이도는 [실행 계획](feature-expansion-plan-2026-09-08.md)에 기록했다.
- **독립 리뷰어 Feedback**: 스킬 밖 작업이므로 프로젝트 AGENTS 지침에 따라 별도 문맥의 독립 서브에이전트가 계획과 최종 구현을 검토했다. 외부 CLI 리뷰어는 사용하지 않았다. 코드 원문 노출 방지, Google 계정·세션 바인딩, project→code 잠금 순서, Drive 갱신/연결 해제 경쟁, 제출 전 저장 완료 조건을 점검했다.
- **Refinement**: 모든 평가·제출·코드 정책·폴더 변경을 같은 잠금 순서로 처리한다. 파일 검사 중 폴더가 바뀌면 이전 검사를 무효화한다. 세션 jti는 갱신 후에도 유지한다. 토큰 refresh는 원래 암호문과 비교하므로 연결 해제 후 재연결된 토큰을 덮어쓰지 않는다. 동시 refresh 충돌 시 현재 유효 토큰을 다시 읽는다.

## 2. Implementation Details

### Assumptions

다음 기본 정책을 `[Assumption]`으로 계획에 명시하고 구현했다.

- **1인 1코드**: 수신자별 코드 발급을 제공한다. 같은 코드를 여럿이 사용하면 평가 상태도 공유된다. 일괄 발급·회수는 최대 50개이며 이메일이나 외부 메시지를 발송하지 않는다.
- **초안·제출**: 자동 저장은 초안이다. 제출 후에는 해당 코드의 편집이 잠기고 관리자가 재개한다. 마감이 지났다면 마감도 연장해야 한다. 장수 제한은 좋아요 또는 별점이 있는 파일 수다.
- **폴더와 프로젝트**: 폴더 변경 시 코드·평가 유지 또는 코드 회수·평가 초기화를 선택한다. 보관은 게스트 접근을 중지하고 휴지통은 코드도 회수한다. 복원해도 회수된 코드는 살아나지 않는다. 복제는 제목·폴더·용도·연결 방식만 복사한다.
- **공개·비공개**: 기본은 공개 링크다. 비공개 폴더는 별도 Google 읽기 동의로 연결한다. 전체 원본 미리보기는 다운로드 권한이 있어야 한다.
- **팀과 기록**: Google에서 이메일이 확인된 가입자만 구성원으로 추가한다. 알림은 앱 안에서 표시한다. 기기·코드 활동·변경 기록을 저장하고 IP를 수집하지 않는다. 게스트 이력은 자신의 코드로 제한한다.
- **검색 범위**: 현재 불러온 파일에서 검색·정렬·필터한다. 모든 파일 불러오기는 명시적으로 실행·취소한다. 하위 폴더는 단계별로 탐색하고 깊이 10단계까지 검사한다. 바로가기는 따라가지 않는다.

### Key Changes — 기능별 완료 내역

| ID | 구현한 동작 | 주요 코드 |
|---|---|---|
| I01 | 파일명 검색·이름/자연 이름/촬영일/크기 정렬, 불러온 범위 표시·전체 로드/취소 | [GalleryView](../components/gallery/GalleryView.tsx), [Drive metadata](../server/internal/drive/drive.go) |
| I02 | 좋아요·별점·미평가·선택 필터와 불러온 파일 중 미평가 수 | [GalleryView](../components/gallery/GalleryView.tsx) |
| I03 | 그리드 직접 평가, 선택 파일 일괄 평가, 변경한 필드만 되돌리기 | [GridView](../components/gallery/GridView.tsx), [GalleryView](../components/gallery/GalleryView.tsx) |
| I04 | 확대/축소·원본 디테일·두 사진 비교, 모달 포커스 복귀 | [MediaDetail](../components/gallery/MediaDetail.tsx) |
| I05 | 저장 중/성공/실패·재시도, 제출 잠금·재개·마감, 동시 요청 서버 검사 | [워크플로우](../server/internal/store/workflows.go), [평가 저장](../server/internal/store/selections.go) |
| I06 | 수신자 메모와 1인 1코드 일괄 발급, 동일 코드 공유 의미 안내 | [ShareCodesSection](../app/projects/[projectId]/_components/ShareCodesSection.tsx) |
| I07 | 결과 썸네일·확대·현재 페이지 상위 10개 선택·다운로드 | [SelectionResultsView](../app/projects/[projectId]/selections/_components/SelectionResultsView.tsx) |
| I08 | 현재 필터의 전체 결과 CSV/JSON/TXT, 파일명·확장자 제외 목록 복사, CSV 수식 시작 문자 처리 | [결과 화면](../app/projects/[projectId]/selections/_components/SelectionResultsView.tsx), [CSV 처리](../lib/export.ts) |
| I09 | 코드·최소 별점·모두 좋아요 필터, 미평가자 포함 분모·개인별 비교, 파일명/ID 동점 기준 | [결과 화면](../app/projects/[projectId]/selections/_components/SelectionResultsView.tsx) |
| I10 | 수동 결과 갱신·마지막 동기화 시각·선택적 30초 polling | [SelectionsClient](../app/projects/[projectId]/selections/_components/SelectionsClient.tsx) |
| I11 | 코드 메모·만료·원본/입장/평가 제한 편집 | [코드 UI](../app/projects/[projectId]/_components/ShareCodesSection.tsx), [코드 API](../server/internal/api/codes.go) |
| I12 | 최대 50명 일괄 발급·선택 회수, 확인 및 처리 중 표시, 원자적 회수 | [코드 저장소](../server/internal/store/sharecodes.go) |
| I13 | 로컬 QR 생성, 지원 브라우저의 기기 공유, 실패 시 직접 선택·복사 링크 | [ShareCodesSection](../app/projects/[projectId]/_components/ShareCodesSection.tsx) |
| I14 | 공유 일시 중지, 코드별 원본 권한·입장 횟수·평가 장수, 요청마다 정책 검사 | [slug 접근](../server/internal/api/slug.go), [코드 저장소](../server/internal/store/sharecodes.go) |
| I15 | 폴더 교체 keep/reset 선택, 폴더 버전과 늦게 도착한 평가 차단 | [ProjectEditSection](../app/projects/[projectId]/_components/ProjectEditSection.tsx), [프로젝트 저장소](../server/internal/store/projects.go) |
| I16 | 결과의 삭제/이동·권한 오류·이름 변경 상태 확인, 평가 기록 유지 | [파일 상태 API](../server/internal/api/drive_features.go) |
| I17 | 하위 폴더 탐색·경로 표시·촬영일별 묶기, 각 부모 관계 검증 | [파일 API](../server/internal/api/files.go), [GalleryView](../components/gallery/GalleryView.tsx) |
| I18 | 이미지·비디오·PDF 구분, 브라우저 뷰어, 미리보기 불가 형식 안내 | [MediaDetail](../components/gallery/MediaDetail.tsx), [Drive](../server/internal/drive/drive.go) |
| I19 | 비공개 Drive 별도 동의·PKCE·세션/계정 바인딩, 암호화 토큰·갱신·연결 해제, 권한 검사 후 프록시 | [OAuth](../server/internal/api/auth.go), [Drive 연결](../server/internal/api/drive_auth.go), [암호화](../server/internal/auth/seal.go) |
| I20 | 대표 썸네일·용도·직속 미디어 수·제출 현황, 프로젝트 검색·즐겨찾기 | [ProjectCard](../components/ProjectCard.tsx), [dashboard](../app/dashboard/page.tsx) |
| I21 | 보관함·설정 복제·휴지통·복원, 복원 시 코드 회수 유지 | [프로젝트 저장소](../server/internal/store/projects.go), [복제 API](../server/internal/api/drive_features.go) |
| I22 | 소유자·공동 관리자·결과 열람자, 등록된 확인 이메일 구성원 관리 | [멤버 API](../server/internal/api/members.go), [ProjectMembers](../app/projects/[projectId]/_components/ProjectMembers.tsx) |
| I23 | 코드 최근 활동·평가 수·제출 상태, 앱 내 완료 알림과 읽음/수신 설정, 코드별 변경 이력 | [Notifications](../components/Notifications.tsx), [ActivityHistory](../components/ActivityHistory.tsx), [기록 저장소](../server/internal/store/account.go) |
| I24 | 토큰·코드 원문 없는 계정 JSON 내보내기, DELETE 입력 후 계정 탈퇴 | [account 화면](../app/account/page.tsx), [계정 API](../server/internal/api/account.go) |
| I25 | 기기별 세션·최근 활동, 현재/다른 기기/전체 회수, 같은 jti의 슬라이딩 갱신 | [세션 저장소](../server/internal/store/sessions.go), [인증 가드](../server/internal/api/api.go) |
| I26 | 저장 전 읽기 전용 폴더 진단, 폴더·미디어·썸네일 수와 첫 페이지 여부 | [FolderDiagnosis](../components/FolderDiagnosis.tsx), [진단 API](../server/internal/api/drive_features.go) |
| I27 | 예상 용량·실제 수신 bytes·조건부 ETA·파일별 결과, 브라우저 전달 완료 문구 | [DownloadDialog](../components/gallery/DownloadDialog.tsx), [스트림 읽기](../lib/download.ts) |
| I28 | 갤러리 44px 터치 선택/평가, pointercancel, 확대 시 제스처 구분, 동작 줄이기 | [GridView](../components/gallery/GridView.tsx), [ReelsView](../components/gallery/ReelsView.tsx), [CSS](../app/globals.css) |

### 데이터·사용 환경

[0003_feature_workflows.sql](../server/migrations/0003_feature_workflows.sql)을 서버 시작 시 적용한다. 프로젝트·코드 정책 컬럼과 팀/즐겨찾기/세션/Drive 자격 증명/이력 테이블을 추가하며 기존 프로젝트·평가를 유지한다. 사용하지 않는 과거 로그인 토큰 컬럼은 비운다. 기기 세션 jti가 없는 기존 소유자 쿠키는 1회 재로그인이 필요하다.

비공개 연결을 실제 운영하려면 Google OAuth 동의 화면에 `drive.readonly`를 설정해야 한다. 기본 로그인에는 이 권한을 요청하지 않는다. Google의 [Drive OAuth 범위 안내](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [웹 서버 OAuth 흐름](https://developers.google.com/identity/protocols/oauth2/web-server)을 기준으로 구현했다. 실제 Google 계정으로 동의하거나 외부 폴더를 변경하지 않았다.

### 명시적 제약

- 검색·그룹·필터와 남은 평가 수는 불러온 범위다. 카드의 미디어 수는 첫 페이지 직속 파일 수이고 더 있으면 `+`로 표시한다. 정확한 전체/하위 폴더 합계를 몰래 탐색하지 않는다.
- Drive 상태 확인은 결과 페이지 24개씩 수행하며 API 한 번에 최대 50개다. 삭제/폴더 밖 이동은 API 정보상 함께 표시될 수 있고 실패한 파일의 평가를 자동 삭제하지 않는다.
- 브라우저 ZIP은 메모리를 사용한다. ETA는 전체 용량과 수신 속도를 알 때만 표시한다. 완료는 브라우저에 저장을 요청했다는 뜻이며 디스크 저장 결과는 확인할 수 없다.
- 이미지 변환 서버는 없다. 비디오/PDF 재생은 브라우저 지원에 따르고 미리보기 불가 형식에는 대체 안내를 표시한다.
- 최근 이력은 100건, 알림은 50건을 보여준다. 자동 외부 알림 발송은 없다. 보관·휴지통은 기록을 유지하고 계정 삭제가 관련 기록을 지운다.
- 원본·미리보기를 이미 받은 사용자의 사본은 코드 회수나 연결 해제로 회수할 수 없다.
- `NEXTAUTH_SECRET`은 서명뿐 아니라 Drive 토큰 암호화에도 사용한다. 변경하면 기존 Drive 연결을 다시 해야 한다.
- 브라우저 검증은 Chromium과 터치/동작 줄이기 에뮬레이션이다. 실제 iOS/Android, WebKit·Firefox, 실제 Google 동의·Drive 데이터로는 검증하지 않았다.

## 3. Final Convention Review

- **Layer Analysis — Presentation**: 화면은 REST 응답·TanStack 캐시에 연결하고 권한에 맞는 조작을 노출한다. viewer의 원본 버튼과 제출 중 일괄 편집/되돌리기를 차단했다. 비교 모달의 포커스 복귀와 스트림 취소를 회귀 테스트했다.
- **Layer Analysis — Service**: Go API에서 사용자·역할·유효 코드·다운로드 권한·폴더 관계를 확인한다. private OAuth는 동일 계정·동일 시작 세션·PKCE·동의 범위를 검사한다. 세션 저장소 오류는 503으로 보고하며 로그아웃 성공으로 처리하지 않는다.
- **Layer Analysis — Repository**: 프로젝트→코드 순서로 잠근 뒤 제출·장수·마감·폴더 버전을 다시 확인한다. 토큰 갱신은 암호문 비교, 기기 세션은 기존 jti 회수, 계정 삭제는 외래키 관계로 처리한다.
- **Simplicity Check**: 기존 pgx/표준 HTTP·React 구조를 사용했다. 신규 런타임 라이브러리는 QR 생성용 `qrcode`이며 필요할 때 로드한다. 사용하지 않는 대표 사진 설정 컬럼과 로그인 토큰 입력 필드를 제거했다. 별도 작업 큐·메일 서비스·변환 서버를 추가하지 않았다.
- **독립 최종 리뷰**: viewer 버튼 권한, 제출 중 편집, 동시 토큰 갱신, 연결 해제/재연결 경쟁, 이력 접근 권한, 세션 오류와 원본 요청의 인증 timeout을 수정·재검토했다. 최종 백엔드 리뷰에서 추가 주요 지적은 없었다.

## 4. Status

### Verification

| 검증 | 결과 |
|---|---|
| `npm run build` | 통과 — 정적 `/account`와 기존 동적 shell 포함 |
| `npm run lint` | 통과 — 오류/경고 없음 |
| `npm run typecheck` | 통과 |
| `TEST_DATABASE_URL=... go test -race ./...` | 통과 — PostgreSQL 17의 독립 DB, 새 OAuth/정책/세션/경쟁 조건 시나리오 포함 |
| `npm run e2e -- --workers=2` | **36/36 통과** — 기존 22개 + 새 기능 14개, 19.4초(빌드 제외) |
| `git diff --check`, Go 포맷 | 통과 |
| 원격 CI·배포 | 실행하지 않음 |

새 서버 테스트는 [features_test.go](../server/internal/api/features_test.go), [drive_features_test.go](../server/internal/api/drive_features_test.go), [feature_security_test.go](../server/internal/api/feature_security_test.go)에 있다. 입장·장수 제한 경쟁, 제출/폴더 교체 중 늦은 평가, 코드 회수 원자성, viewer 제한, 비공개 하위 폴더 탈출, OAuth 잘못된 state/계정/세션/권한, 동시 refresh·재연결, 로그아웃 저장소 실패와 슬라이딩 세션 회수를 검증했다.

브라우저 추가 시나리오는 [features-gallery.spec.ts](../tests/e2e/features-gallery.spec.ts), [features-owner.spec.ts](../tests/e2e/features-owner.spec.ts)에 있다. 일괄 평가/되돌리기·실패 복구·제출 중 조작 금지, 검색 범위·폴더 경로, 확대 비교·포커스·터치, 비디오/PDF·bytes·취소, 코드 편집/일괄 발급/회수/QR 대체, CSV·수신자 비교, 계정·알림·보관·진단을 확인했다. API 응답은 fixture이며 브라우저는 실제 Go 정적 핸들러와 production export를 사용했다.

### Cleanup

각 통합 테스트의 DB 삭제를 확인한 뒤 작업 전용 PostgreSQL을 종료하고 임시 데이터·명세 파일을 삭제했다. Playwright의 정적 미리보기 서버도 종료되었다. 소스·테스트·문서는 작업 트리에 남겼다.
