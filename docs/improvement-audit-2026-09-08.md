# 📋 Task Report: Snap Share 기능·성능 개선점 조사

조사일: 2026-09-08 · 기준 커밋: `6be47a9` · 조사 시작 시 tracked 변경 없음.

프론트엔드 사용자 흐름, Go API·인증·Drive 연동, PostgreSQL 스키마·조회, 정적 배포 및 테스트 구성을 조사했다. 현재 동작의 결함, 사용량에 따라 드러나는 병목, 제품 기능 제안을 구분했다. 제품 코드는 수정하지 않았으며 이 보고서만 추가했다.

**총 90개 후보**: 기능·정확성 30개, 성능 19개, 운영·검증 13개, 제품 기능 확장 28개. 모든 항목이 현재 결함이라는 뜻은 아니며, 제품 확장 28개는 별도 가정이다.

## 1. Pre-Review (Plan)

- **Orchestrator Feedback**: 단순한 기능 목록보다 공유 접근, 평가 데이터 보존, 파일 누락, 대용량 처리의 실제 실패 경로를 우선 확인한다.
- **독립 리뷰어 Feedback**: 워크플로우 스킬 밖의 조사이므로 fresh-context 리뷰어 1명이 서버를 독립 검토했다. owner·guest·code별 인가 경계, Drive 실패 응답, 동시성 및 같은 원인의 중복 집계 방지를 권고했다.
- **Refinement**: 프론트와 서버를 나눠 조사하고, 같은 문제는 통합했다. 통합 보고서도 독립 재검토를 받아 부정확한 정적 파일 근거 위치를 수정하고 Google 오류 처리 명세 링크를 보강했다. 핵심 프론트 문제는 production static export와 실제 Go 정적 핸들러에 가짜 API를 연결해 재현했다. 서버는 격리 복사본과 가짜 HTTP transport로 추가 확인했다.

| 조사 태스크 | 난이도 | 완료 근거 |
|---|---|---|
| 구조·사용 흐름·설정 파악 | 낮음 | README, 라우트, 의존성, 배포·테스트 설정 확인 |
| 갤러리·선택·다운로드·관리 화면 분석 | 높음 | 컴포넌트·쿼리·상태 전이 검토, 브라우저 시나리오 12개 |
| 서버·인증·DB·Drive 독립 분석 | 높음 | 서버 구현·마이그레이션 확인, 격리 재현 테스트 6개 |
| 빌드 및 기존 검증 실행 | 중간 | build/typecheck/lint/Go test/E2E 결과 확인 |
| 우선순위·근거·제품 제안 통합 | 중간 | 아래 항목별 원인·영향·개선 방향 및 한계 명시 |

## 2. Implementation Details — 조사 결과

**Assumptions**: 기능 확장의 필요성은 `[Assumption]`으로 표시했다. 운영 트래픽, 실제 DB 크기, 배포 프록시 압축 여부, 연결 풀 방식은 가정하지 않았다. 코드에 방어가 없다는 사실과 실제 운영 사고가 발생했다는 주장을 구분한다.

**Key Changes**: 코드 수정 대신 항목별 발생 조건·사용자 영향·개선 방향·소스 위치와 재현 결과를 남겼다.

**읽는 방법**: P1은 먼저 고칠 접근 제어·데이터 손실 문제, P2는 가까운 개선, P3는 편의·규모·제품 방향에 따라 선택할 개선이다. `재현`은 가짜 외부 의존성을 이용한 로컬 재현, `코드`는 구현 경로로 확인, `조건부`는 발생 조건이 필요한 항목이다. 성능 향상률은 실측하지 않았다.

### 먼저 처리할 항목

| 순서 | 항목 | 이유 |
|---|---|---|
| 1 | F01 공유 코드 회수·만료 반영 | 접근 종료를 안내하지만 이미 발급된 JWT가 계속 유효함 |
| 2 | F02 셀렉용 원본 다운로드 차단 | 다운로드 버튼을 숨겨도 API는 원본을 제공함 |
| 3 | F05 Drive API key 로그 마스킹 | 연결 오류 로그에 인증 정보가 포함됨 |
| 4 | F06 평가 저장 순서 보장 | 마지막으로 선택한 별점이 서버에서 되돌아갈 수 있음 |
| 5 | F07 ZIP 파일명 충돌 방지 | 선택한 파일이 오류 없이 ZIP에서 사라짐 |
| 6 | F08 새 공유 코드로 게스트 전환 | 다른 수신자의 코드로 평가할 수 있음 |
| 7 | P01 무한 스크롤의 관찰 영역 수정 | 스크롤 없이 여러 페이지를 연속 조회함 |
| 8 | F03·F04 파일 소속 검증 | 프로젝트 밖 파일 프록시 및 임의 평가 행 생성을 방지 |
| 9 | F09·F15·F16 실패·변경·이탈 처리 | 기존 이미지 소실, 오래된 선택, 불필요한 다운로드 방지 |
| 10 | O01·O02 회귀 검증 기반 정비 | 현재 E2E는 실패하며 핵심 API·사용 흐름을 검증하지 않음 |

### A. 기능·정확성·사용 흐름

| ID | 우선순위·근거 수준 | 현재 문제와 발생 조건 | 개선 방향·코드 근거 |
|---|---|---|---|
| F01 | P1 · 코드 | 코드로 입장한 후 소유자가 회수하거나 만료되어도 요청은 guest JWT만 검사한다. 새 접근이 최대 24시간 계속 가능하다. | 공통 guest guard에서 코드의 프로젝트·회수·만료 상태 확인. JWT 만료도 코드 만료 이내로 제한하고 관련 캐시 정책 정비. 이미 내려받은 파일의 회수와는 별개다. [slug.go:36](/workspace/snap-share/server/internal/api/slug.go:36), [selections.go:70](/workspace/snap-share/server/internal/api/selections.go:70), [guest.go:27](/workspace/snap-share/server/internal/auth/guest.go:27) |
| F02 | P1 · 코드+격리 재현 | 셀렉용 게스트에게 다운로드 UI는 없지만 `/api/s/{slug}/files/{id}/raw`는 원본을 제공한다. 생성·편집 화면의 다운로드 비활성화 안내와 다르다. | raw API에서 용도와 owner 여부 검사. 미리보기 자체를 저장하는 것까지 막을 수 있다는 약속은 피한다. [files.go:146](/workspace/snap-share/server/internal/api/files.go:146), [NewProjectForm.tsx:131](/workspace/snap-share/app/projects/new/_components/NewProjectForm.tsx:131) |
| F03 | P2 · 격리 재현 | metadata에 `parents`가 없으면 폴더 소속 검사를 건너뛰며, 알려진 다른 공개 파일 ID의 PDF도 프록시 가능하다. | 목록에서 확인한 파일 ID 또는 서명된 파일 권한으로 소속 검증. MIME·삭제 상태 확인. 정상 공개 파일의 parents 누락을 일괄 거절하는 회귀는 피한다. 비공개 Drive 파일 유출을 확인한 것은 아니다. [files.go:79](/workspace/snap-share/server/internal/api/files.go:79) |
| F04 | P2 · 코드 | 평가 API는 실제 프로젝트에 없는 `driveFileId`와 임의 `fileName`도 길이만 맞으면 저장한다. 가짜 사진 평가와 결과 오염이 가능하다. | 파일 소속 검증 후 서버가 확인한 파일명 저장. [selections.go:111](/workspace/snap-share/server/internal/api/selections.go:111), [selections.go:128](/workspace/snap-share/server/internal/api/selections.go:128) |
| F05 | P1 · 격리 재현 | Drive 연결 실패의 `url.Error`를 그대로 로그에 쓰면 URL의 `key=` 값이 노출된다. 가짜 key로 재현했다. | URL의 인증 query를 제거한 구조화 로그 사용. [drive.go:68](/workspace/snap-share/server/internal/drive/drive.go:68), [files.go:33](/workspace/snap-share/server/internal/api/files.go:33) |
| F06 | P1 · 브라우저 재현 | 별점 1→5를 누르고 첫 요청을 늦게 완료시키면 UI는 5점, 서버의 최종 상태는 1점이다. 모든 요청이 성공해도 재조정되지 않는다. | 파일별 저장 직렬화·최신 변경 병합, 서버 revision/조건부 갱신 검토. 실패 시 전체 평가 캐시 rollback도 다른 진행 중 변경을 덮지 않도록 파일 단위 처리. [GalleryView.tsx:156](/workspace/snap-share/components/gallery/GalleryView.tsx:156), [selections.go:16](/workspace/snap-share/server/internal/store/selections.go:16) |
| F07 | P1 · 브라우저 재현 | 같은 이름 `same.jpg`인 서로 다른 파일 2개를 ZIP으로 받으면 1개만 남고 나중 파일 내용으로 덮인다. | ZIP entry에 이름 충돌 해소 suffix/ID 적용, 경로 문자 정규화. Drive 파일명은 폴더 안에서도 고유하지 않다. [DownloadDialog.tsx:75](/workspace/snap-share/components/gallery/DownloadDialog.tsx:75), [Google 파일명 명세](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) |
| F08 | P1 · 브라우저 재현 | 기존 guest 접근권한이 있으면 `?code=NEW`를 열어도 검증 요청이 0회다. 코드별 평가 구조에서 기존 코드의 평가를 계속 수정할 수 있다. | 명시적으로 전달된 새 코드를 처리하고 신원 전환 완료 후 해당 신원의 캐시를 사용. 현재 코드/평가자 안내와 전환 동작 제공. [SlugClient.tsx:28](/workspace/snap-share/app/s/[slug]/_components/SlugClient.tsx:28), [SlugClient.tsx:80](/workspace/snap-share/app/s/[slug]/_components/SlugClient.tsx:80) |
| F09 | P2 · 브라우저 재현 | 첫 페이지가 성공해도 다음 페이지가 실패하면 전체 갤러리를 오류 화면으로 바꾼다. 재현에서 기존 이미지 버튼이 0개가 됐다. | 최초 로딩 오류와 추가 페이지 오류 구분. 기존 이미지·선택은 유지하고 하단에서 해당 페이지만 재시도. [GalleryView.tsx:327](/workspace/snap-share/components/gallery/GalleryView.tsx:327) |
| F10 | P2 · 코드+브라우저 재현 | 좋아요와 별점을 모두 취소한 `false/null` 행도 평가된 사진·평가자 수에 포함된다. | 중립 상태 삭제 또는 활성 평가만 집계. 변경 이력이 필요하면 별도 이력으로 보존. [selections.go:13](/workspace/snap-share/server/internal/store/selections.go:13), [SelectionResultsView.tsx:38](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:38) |
| F11 | P2 · 브라우저 재현 | 평가자 수를 memo 또는 코드 뒤 4자리의 표시 문자열로 계산한다. 같은 memo인 서로 다른 코드 2개가 1명으로 집계된다. | API에 고유 `codeId`를 포함하고 식별자와 표시 라벨 분리. [SelectionResultsView.tsx:31](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:31), [SelectionResultsView.tsx:94](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:94) |
| F12 | P2 · 격리 재현 | `thumbnailLink`가 없는 이미지 metadata를 통째로 제거한다. 썸네일 미제공 사진은 선택·다운로드 대상에서도 빠진다. | 사진 자체는 유지하고 미리보기 대기/미지원 placeholder 표시. [drive.go:105](/workspace/snap-share/server/internal/drive/drive.go:105) |
| F13 | P2 · 코드+조건부 | Grid는 이미지 오류 처리가 없고 Reels는 오류를 로드 완료로 처리한다. 임시 썸네일 URL 만료·전송 오류에서 깨진 이미지가 남는다. | 실패 표시, 제한된 URL 재발급·재시도, 실패와 성공 상태 분리. Google은 thumbnailLink 수명을 보통 수시간으로 명시한다. [GridView.tsx:282](/workspace/snap-share/components/gallery/GridView.tsx:282), [ReelsView.tsx:230](/workspace/snap-share/components/gallery/ReelsView.tsx:230), [Google 썸네일 명세](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) |
| F14 | P2 · 조건부·공식 명세 | `resourcekey`가 필요한 공개 Drive 링크에서 ID만 보존하고 키를 버린다. 해당 링크의 정상 접근이 실패할 수 있다. | folder/file resource key 보존 및 `X-Goog-Drive-Resource-Keys` 전달. [util.go:25](/workspace/snap-share/server/internal/api/util.go:25), [drive.go:76](/workspace/snap-share/server/internal/drive/drive.go:76), [Google resource key 안내](https://developers.google.com/workspace/drive/api/guides/resource-keys) |
| F15 | P2 · 브라우저 재현 | 폴더 변경으로 갤러리가 새 파일로 갱신돼도 이전 `selected` ID가 남는다. 새 화면에서 다운로드하면 이전 파일의 raw URL을 요청한다. | 프로젝트/폴더 버전 변경 시 선택을 초기화하거나 최신 목록과 검증해 정리. 페이지 미로딩과 실제 삭제는 구분. [GalleryView.tsx:104](/workspace/snap-share/components/gallery/GalleryView.tsx:104), [ProjectEditSection.tsx:116](/workspace/snap-share/app/projects/[projectId]/_components/ProjectEditSection.tsx:116) |
| F16 | P2 · 브라우저 재현 | 다운로드 도중 SPA 뒤로가기로 대시보드에 돌아와도 다음 파일 요청이 계속된다. unmount cleanup은 포커스만 복귀시킨다. | unmount 시 abort 및 ZIP 작업 중단. 작업을 유지할 제품 의도라면 페이지 밖에서도 진행·취소할 수 있는 작업 관리 UI 제공. [DownloadDialog.tsx:214](/workspace/snap-share/components/gallery/DownloadDialog.tsx:214) |
| F17 | P2 · 브라우저 재현 | localStorage 접근이 차단된 환경에서 로그인 추천 모달의 초기 읽기가 예외를 던져 게스트 페이지 전체가 오류 화면이 된다. | 저장소 읽기·쓰기를 예외 처리하고 실패해도 갤러리 열람은 계속 허용. [LoginRecommendModal.tsx:10](/workspace/snap-share/app/s/[slug]/_components/LoginRecommendModal.tsx:10) |
| F18 | P2 · 브라우저 재현 | 별점 radio에 포커스한 채 ↓를 누르면 별점을 바꾸는 대신 다음 사진으로 넘어간다. 전역 키보드 핸들러는 radio 버튼을 제외하지 않는다. | 별점 그룹의 방향키·포커스 규칙 구현, 해당 키 이벤트와 갤러리 이동 단축키 분리. [ReelsView.tsx:94](/workspace/snap-share/components/gallery/ReelsView.tsx:94), [ReelsView.tsx:248](/workspace/snap-share/components/gallery/ReelsView.tsx:248) |
| F19 | P2 · 코드+브라우저 재현 | 릴스에서 다른 사진으로 이동한 후 닫고 탭으로 다시 열면 마지막 사진 대신 처음 진입 인덱스로 돌아간다. 그리드도 전환 때 unmount되어 내부 스크롤·포커스를 잃는다. | 현재 파일 ID·스크롤 위치를 부모에서 유지하고 닫을 때 해당 썸네일로 포커스 복귀. 인덱스보다 파일 ID로 위치 추적. [GalleryView.tsx:416](/workspace/snap-share/components/gallery/GalleryView.tsx:416), [ReelsView.tsx:40](/workspace/snap-share/components/gallery/ReelsView.tsx:40) |
| F20 | P2 · 코드·조건부 | 게스트 평가 캐시는 `staleTime: Infinity`다. 다른 탭/기기가 같은 코드를 수정해도 갱신되지 않고, 다음 변경이 오래된 다른 필드까지 함께 POST할 수 있다. | 신원별 키, 적절한 재검증/수동 새로고침, 변경 필드만 저장하는 계약 검토. F06은 같은 화면의 요청 순서, 이 항목은 서로 다른 클라이언트의 오래된 상태 문제다. [GalleryView.tsx:128](/workspace/snap-share/components/gallery/GalleryView.tsx:128), [GalleryView.tsx:170](/workspace/snap-share/components/gallery/GalleryView.tsx:170) |
| F21 | P2 · 코드 | '전체 선택'은 현재 로드된 `allImages`만 선택한다. 아직 페이지가 남은 큰 폴더에서는 일부 사진만 받게 된다. | '불러온 N개 선택'으로 정확히 표시하거나 모든 페이지 수집·전체 다운로드를 별도 동작으로 제공. [GalleryView.tsx:311](/workspace/snap-share/components/gallery/GalleryView.tsx:311), [SelectionBar.tsx:35](/workspace/snap-share/components/gallery/SelectionBar.tsx:35) |
| F22 | P2 · 코드 | ZIP/개별 다운로드 도중 파일 하나가 실패하면 전체 루프가 종료된다. 재시작하면 앞에서 성공한 파일도 다시 요청하며 개별 파일은 중복 저장될 수 있다. | 파일별 성공·실패 상태 보존, 실패 파일만 재시도, 가능한 파일만 ZIP 받기와 누락 목록 제공. [DownloadDialog.tsx:57](/workspace/snap-share/components/gallery/DownloadDialog.tsx:57), [DownloadDialog.tsx:141](/workspace/snap-share/components/gallery/DownloadDialog.tsx:141) |
| F23 | P2 · 격리 재현 | 잘못된 이어받기 offset에 대한 Drive의 416 응답이 500으로 바뀐다. 정상적인 범위 거절을 서버 장애로 처리한다. | 416·`Content-Range` 보존. 향후 이어받기는 ETag/If-Range도 전달해 원본 교체 전후 조각 혼합 방지. [drive.go:192](/workspace/snap-share/server/internal/drive/drive.go:192), [drive.go:205](/workspace/snap-share/server/internal/drive/drive.go:205) |
| F24 | P2 · 코드 | Drive 오류 body를 버려 403 quota 오류도 권한 오류로 안내하고 429는 500으로 바꾼다. 사용자에게 잘못된 해결책을 보여준다. | 원인별 error code·Retry-After 유지, 쿼터·권한·페이지 토큰·일시 장애를 구분하고 제한된 재시도. [drive.go:85](/workspace/snap-share/server/internal/drive/drive.go:85), [drive.go:205](/workspace/snap-share/server/internal/drive/drive.go:205), [Google 오류 처리 명세](https://developers.google.com/workspace/drive/api/guides/handle-errors) |
| F25 | P3 · 격리 재현 | 선택적 JSON 디코더가 `null`, `{}garbage`, `{}{...}`도 성공 처리한다. 의도한 만료 설정이 뒤쪽에 있어도 앞 객체만 처리할 수 있다. | 객체/null 허용 정책 명시, 디코딩 후 EOF 확인. [helpers.go:17](/workspace/snap-share/server/internal/api/helpers.go:17), [codes.go:45](/workspace/snap-share/server/internal/api/codes.go:45) |
| F26 | P3 · 코드 | 공유 코드는 버튼 활성화 때만 trim하고 전송값은 원문이다. 공백을 함께 복사하면 올바른 코드도 실패한다. 공백뿐인 프로젝트 제목도 허용한다. | 코드·제목 입력을 서버와 클라이언트에서 일관되게 정규화하고 필드별 오류 표시. [CodeEntryForm.tsx:38](/workspace/snap-share/app/s/[slug]/_components/CodeEntryForm.tsx:38), [projects.go:73](/workspace/snap-share/server/internal/api/projects.go:73) |
| F27 | P3 · 코드 | 새 코드 발급은 과거 만료일을 허용한다. 입력한 직후 사용할 수 없는 코드가 생긴다. | 생성 시 미래 시각 검증, 빠른 기간 선택·명확한 시간대 안내. 과거 만료로 즉시 종료하려는 변경 동작은 별도 정책으로 구분. [ShareCodesSection.tsx:172](/workspace/snap-share/app/projects/[projectId]/_components/ShareCodesSection.tsx:172), [codes.go:50](/workspace/snap-share/server/internal/api/codes.go:50) |
| F28 | P2 · 코드 | 정책에 Google 권한 철회 시 Drive 접근이 불가능하다고 되어 있지만 실제 Drive 접근은 사용자 OAuth와 독립된 API key 방식이다. 홈의 대용량 안정성 안내도 README의 메모리 한계와 다르다. | 제품의 실제 접근 종료 방법과 지원 규모에 맞춰 안내 정정. 법률 준수 판정이 아니라 구현과 설명의 불일치다. [policy/page.tsx:120](/workspace/snap-share/app/policy/page.tsx:120), [drive.go:17](/workspace/snap-share/server/internal/drive/drive.go:17), [page.tsx:91](/workspace/snap-share/app/page.tsx:91), [README.md](/workspace/snap-share/README.md) |
| F29 | P3 · 코드 | 코드 활성/만료 표시는 렌더 시각에만 계산한다. 페이지를 계속 켜둔 채 만료 시각을 지나면 다음 렌더까지 활성·링크 복사가 남는다. | 가장 가까운 만료 시각에 상태 갱신, 서버 시간 기준 오차 처리. [ShareCodesSection.tsx:142](/workspace/snap-share/app/projects/[projectId]/_components/ShareCodesSection.tsx:142) |
| F30 | P3 · 코드 | 대시보드 프로젝트 목록 오류에는 다시 시도 버튼이 없다. owner API 401도 일부 화면에서 일반 조회 오류로만 표시된다. | 목록 재시도와 세션 재확인/재로그인 동작 통일. 서버 오류와 인증 만료를 구분. [dashboard/page.tsx:91](/workspace/snap-share/app/dashboard/page.tsx:91), [use-project-gate.ts:29](/workspace/snap-share/lib/api/use-project-gate.ts:29) |

### B. 성능·대용량 처리

| ID | 우선순위·근거 수준 | 현재 비용·발생 조건 | 개선 방향·코드 근거 |
|---|---|---|---|
| P01 | P1 · 브라우저 재현 | 게스트 페이지의 Grid 높이가 내용에 따라 늘고 그 Grid를 IntersectionObserver root로 사용한다. 스크롤 0 상태에서 50장×5페이지를 모두 요청하고 250개 img DOM을 생성했다. | viewport를 root로 쓰거나 실제 높이가 제한된 스크롤 컨테이너를 구성. 첫 화면에서 필요한 페이지 수만 조회하도록 검증. [GridView.tsx:73](/workspace/snap-share/components/gallery/GridView.tsx:73), [GridView.tsx:199](/workspace/snap-share/components/gallery/GridView.tsx:199), [SlugClient.tsx:70](/workspace/snap-share/app/s/[slug]/_components/SlugClient.tsx:70) |
| P02 | P2 · 코드·규모 조건 | 모든 로드된 사진을 계속 렌더한다. 드래그 때마다 state가 갱신되고 전체 GridItem이 다시 평가되며, 드래그 종료 시 모든 요소의 위치를 읽는다. | 가상화·화면 주변 overscan, 항목별 안정 props/memo, 드래그 overlay의 프레임 단위 갱신. P01을 고쳐도 끝까지 탐색한 큰 폴더에는 별도로 필요하다. [GridView.tsx:136](/workspace/snap-share/components/gallery/GridView.tsx:136), [GridView.tsx:153](/workspace/snap-share/components/gallery/GridView.tsx:153), [GridView.tsx:205](/workspace/snap-share/components/gallery/GridView.tsx:205) |
| P03 | P2 · 코드·규모 조건 | ZIP 생성 전에 모든 원본 Blob을 보관하고 결과 ZIP Blob도 만든다. 사진 총량에 비례해 브라우저 메모리/임시 저장소 부담이 늘며 상한·사전 용량 안내가 없다. | 파일 크기 metadata 제공, 분할 ZIP·용량 안내, 큰 작업은 서버 스트리밍 또는 비동기 작업 검토. 현재 기본 JSZip 방식의 대용량 확장은 README에도 v2 범위로 유보되어 있다. [DownloadDialog.tsx:55](/workspace/snap-share/components/gallery/DownloadDialog.tsx:55), [types/drive.ts:4](/workspace/snap-share/types/drive.ts:4), [README.md](/workspace/snap-share/README.md) |
| P04 | P2 · 코드·네트워크 조건 | ZIP 원본을 한 장씩 순차 fetch한다. 파일 수가 많고 왕복 지연이 크면 각 요청 대기가 누적된다. | 메모리·쿼터를 고려한 소규모 병렬 큐와 취소·실패 처리. 병렬 수를 무제한으로 늘리지 않는다. [DownloadDialog.tsx:57](/workspace/snap-share/components/gallery/DownloadDialog.tsx:57) |
| P05 | P2 · 코드·파일 종류 조건 | 이미 압축된 사진까지 DEFLATE level 3으로 처리하고 같은 브라우저 스레드에서 진행률 setState를 반복한다. | JPEG/WebP 등은 STORE와 실제 크기·시간 비교, 필요 시 압축을 worker로 이동하고 진행률 갱신을 제한. 절감률은 사진 유형별 측정 필요. [DownloadDialog.tsx:87](/workspace/snap-share/components/gallery/DownloadDialog.tsx:87) |
| P06 | P2 · 코드+브라우저 계측 | 초기 그리드만 열어도 JSZip·릴스 애니메이션을 포함한 갤러리 청크를 받는다. 해당 청크 전송량은 로컬 무압축 환경에서 349,932 bytes였다. 전부 JSZip 크기라는 뜻은 아니다. | DownloadDialog/JSZip은 다운로드 시점, ReelsView는 전환 시점에 지연 로드. [GalleryView.tsx:17](/workspace/snap-share/components/gallery/GalleryView.tsx:17), [SelectionBar.tsx:4](/workspace/snap-share/components/gallery/SelectionBar.tsx:4), [DownloadDialog.tsx:4](/workspace/snap-share/components/gallery/DownloadDialog.tsx:4) |
| P07 | P3 · 브라우저 계측 | 게스트 그리드에서 폰트 리소스 2개가 로드됐지만 body의 실제 글꼴은 Arial/Helvetica다. Geist Sans를 가져오면서 본문 CSS가 덮어쓴다. | 실제 사용하는 글꼴 적용을 통일하거나 불필요한 폰트와 preload 제거. 관리자 코드 영역의 mono 사용은 보존 여부를 별도 판단. [layout.tsx:2](/workspace/snap-share/app/layout.tsx:2), [globals.css:25](/workspace/snap-share/app/globals.css:25) |
| P08 | P2 · 배포 조건부 | Go 자체에는 JS/CSS/HTML/JSON 압축이 없다. 앞단 프록시도 압축하지 않으면 초기 리소스 전송량이 커진다. | 실제 운영 Content-Encoding 확인 후 정적 파일 사전 gzip/br 및 JSON 압축 적용. 이미 CDN이 처리하면 중복 구현하지 않는다. [webfs.go:126](/workspace/snap-share/server/internal/webfs/webfs.go:126), [helpers.go:25](/workspace/snap-share/server/internal/api/helpers.go:25) |
| P09 | P2 · 코드·트래픽 조건 | 방문자마다 같은 Drive 목록을 재조회하고 raw마다 metadata+media 2회 호출한다. 브라우저 캐시는 다른 방문자와 공유되지 않는다. | 권한 확인 뒤 짧은 목록/metadata cache와 동일 요청 병합. 폴더 교체·회수·썸네일 수명과 맞춘 무효화 설계. [files.go:60](/workspace/snap-share/server/internal/api/files.go:60), [files.go:75](/workspace/snap-share/server/internal/api/files.go:75) |
| P10 | P2 · 코드·규모 조건 | 결과 API가 사진×코드의 모든 raw 평가를 보내고 브라우저가 집계한다. 접힌 평가자 목록도 DOM에 만들어진다. 정렬 변경 때 집계까지 다시 한다. | SQL 집계와 사진 단위 페이지네이션, 펼칠 때 평가자 상세 조회. 프론트 집계와 정렬의 메모이제이션 분리. [store/selections.go:73](/workspace/snap-share/server/internal/store/selections.go:73), [SelectionResultsView.tsx:77](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:77) |
| P11 | P2 · 코드·규모 조건 | 프로젝트·공유 코드 목록은 개수 제한 없이 전부 내려받고 렌더한다. 회수된 코드도 계속 쌓인다. | 안정적인 tie-breaker를 둔 cursor pagination, 활성/만료 필터와 기본 조회 범위. [projects.go:29](/workspace/snap-share/server/internal/store/projects.go:29), [sharecodes.go:43](/workspace/snap-share/server/internal/store/sharecodes.go:43) |
| P12 | P2 · 실행계획 검증 필요 | 프로젝트·코드의 기존 인덱스는 필터 열 중심이며 정렬 열은 없다. selections의 `code_id` 단독 FK 탐색을 위한 선두 인덱스도 없다. | 실제 큰 fixture와 EXPLAIN으로 `(user_id, updated_at, id)`, `(project_id, created_at, id)`, `selections(code_id)` 후보의 효용·쓰기 비용 비교. '인덱스가 전혀 없다'는 주장은 아니다. [0000 SQL:79](/workspace/snap-share/server/migrations/0000_clumsy_true_believers.sql:79), [0001 SQL:16](/workspace/snap-share/server/migrations/0001_futuristic_reaper.sql:16) |
| P13 | P2 · 코드·지연 조건 | 처음 owner 상세 화면은 `/api/me` 후 프로젝트·코드를 받고, 둘이 끝나야 갤러리가 mount되어 Drive 조회를 시작한다. 코드 목록 실패도 미리보기를 막는다. | 섹션별 로딩·오류 분리, 인증 후 필요한 요청의 병렬화 또는 상세 bootstrap 응답 검토. API 인가는 유지. [use-project-gate.ts:21](/workspace/snap-share/lib/api/use-project-gate.ts:21), [ProjectDetailClient.tsx:36](/workspace/snap-share/app/projects/[projectId]/_components/ProjectDetailClient.tsx:36) |
| P14 | P3 · 코드 | Query 함수가 TanStack Query의 AbortSignal을 fetch로 전달하지 않는다. 화면 전환·취소 후 쓸모없는 목록/평가 조회가 계속될 수 있다. | queryFn의 signal을 apiFetch/fetchImages까지 연결. 변이의 서버 처리 취소 보장과는 구분. [GalleryView.tsx:251](/workspace/snap-share/components/gallery/GalleryView.tsx:251), [client.ts:18](/workspace/snap-share/lib/api/client.ts:18) |
| P15 | P2 · 격리 재현 | raw에 HEAD를 보내도 upstream GET으로 본문 전량을 읽는다. 격리 실험에서 HEAD 1회로 2 MiB를 소비했다. | HEAD를 metadata/헤더만 반환하도록 분리. [api.go:53](/workspace/snap-share/server/internal/api/api.go:53), [files.go:92](/workspace/snap-share/server/internal/api/files.go:92), [files.go:110](/workspace/snap-share/server/internal/api/files.go:110) |
| P16 | P3 · 코드·기기 조건 | 썸네일은 일괄 400px, 릴스는 1600px이며 인접 3장을 고정 preload한다. 화면 크기·DPR·데이터 절약 설정을 고려하지 않는다. | responsive sizes/srcset, 첫 화면 우선순위, 느린 연결의 preload 예산 조절. 긴 변 1600px로 모든 원본 디테일이 보인다고 안내하지 않는다. [drive.go:112](/workspace/snap-share/server/internal/drive/drive.go:112), [ReelsView.tsx:72](/workspace/snap-share/components/gallery/ReelsView.tsx:72) |
| P17 | P3 · 코드·방문량 조건 | 프로젝트별 guest JWT를 Path=/ 쿠키로 만들어 다른 프로젝트 API·정적 asset에도 함께 보낸다. 하루에 많은 프로젝트를 방문하면 헤더가 커진다. | 해당 slug API 범위로 쿠키 path를 좁히거나 단일 guest 세션 방식 검토, 만료·전환 시 정리. [guest.go:60](/workspace/snap-share/server/internal/auth/guest.go:60) |
| P18 | P3 · 코드 | 제목만 저장해도 모든 프로젝트 파일 페이지를 무효화해 Drive 재조회를 유발한다. 변경이 없는 프로젝트 PATCH와 같은 값 평가 UPSERT도 갱신을 수행한다. | 바뀐 필드에 맞춰 캐시 무효화하고 무변경 저장 방지. 평가 batching은 F06의 순서 보장과 함께 적용. [ProjectEditSection.tsx:116](/workspace/snap-share/app/projects/[projectId]/_components/ProjectEditSection.tsx:116), [store/projects.go:94](/workspace/snap-share/server/internal/store/projects.go:94), [store/selections.go:16](/workspace/snap-share/server/internal/store/selections.go:16) |
| P19 | P3 · CI 환경 조건부 | Docker 소스 변경 시 Go 컴파일 캐시를 빌드 간 보존할 mount가 없다. 반복 빌드 비용을 줄일 여지가 있다. | BuildKit Go build/npm 다운로드 캐시 적용 전후 시간 비교. 런타임 이미지에는 캐시를 넣지 않는다. [Dockerfile:21](/workspace/snap-share/Dockerfile:21) |

### C. 안정성·운영·검증

| ID | 우선순위·근거 수준 | 현재 공백·조건 | 개선 방향·코드 근거 |
|---|---|---|---|
| O01 | P2 · 실제 테스트 실패 | 유일한 E2E가 `/Snap Share/` 제목을 기대하지만 실제는 `snap-share — Google Drive 이미지 공유`다. 후속 heading·버튼 문구도 현재 화면과 다르다. | 현재 사용자 화면에 맞춘 의미 있는 locator/기대값으로 복구. 단순 이름 수정만으로 핵심 기능 검증이 되는 것은 아니다. [smoke.spec.ts:11](/workspace/snap-share/tests/e2e/smoke.spec.ts:11), [page.tsx:193](/workspace/snap-share/app/page.tsx:193) |
| O02 | P2 · 코드 | E2E webServer는 API 없는 `next dev`만 기동한다. 동적 shell rewrite와 Go API, DB migration/cascade, 코드 회수, 평가 순서 등의 통합 회귀 테스트가 없다. | production export+Go 서버·격리 DB·가짜 Drive로 주요 흐름 테스트. 모바일/WebKit도 포함. CI에서 build/lint/typecheck/Go/E2E를 실제 게이트로 실행. retries=0인데 on-first-retry trace만 켜둔 설정도 실패 수집 목적에 맞게 조정. [playwright.config.ts:19](/workspace/snap-share/playwright.config.ts:19), [review_fixes_test.go:34](/workspace/snap-share/server/internal/api/review_fixes_test.go:34) |
| O03 | P2 · 코드·트래픽 조건 | 검증·평가·원본 프록시에 rate limit/동시 스트림 상한이 없다. 공유 Drive quota·DB·대역폭이 다른 프로젝트까지 영향을 받는다. | IP·신원·프로젝트별 요청 예산, 다운로드 동시성·대기열 상한, 429/Retry-After. 코드 길이를 고려할 때 추측 공격의 성공률을 근거 없이 높게 평가하지 않는다. [api.go:23](/workspace/snap-share/server/internal/api/api.go:23) |
| O04 | P2 · 코드·지연 조건 | 일반 DB 쿼리는 request cancellation 외 deadline이 없고 pool 크기는 기본값/DSN에 의존한다. 잠금·풀 포화가 요청을 오래 붙잡을 수 있다. | API별 timeout, statement/lock timeout, pool acquire 대기와 인스턴스별 연결 예산 설정·관찰. [store.go:13](/workspace/snap-share/server/internal/store/store.go:13), [selections.go:12](/workspace/snap-share/server/internal/store/selections.go:12) |
| O05 | P2 · 코드·실패 조건 | 스트림 HTTP client에 응답 헤더 timeout이 없고 서버 쓰기 정지 제한도 없다. `io.Copy` 오류를 버려 중단·일부 전송을 파악하기 어렵다. | 전체 대용량 전송 시간을 무조건 제한하기보다 헤더·진행 정지 timeout, bytes/error 기록, 잘린 스트림의 명시적 실패 처리. [drive.go:25](/workspace/snap-share/server/internal/drive/drive.go:25), [files.go:110](/workspace/snap-share/server/internal/api/files.go:110), [main.go:54](/workspace/snap-share/server/main.go:54) |
| O06 | P2 · 배포 조건부 | migration은 session-level advisory lock을 사용한다. PgBouncer transaction pooling 연결에서는 이 방식이 지원되지 않는다. 실제 배포 DSN은 조사하지 않았다. | migration은 direct connection/단일 배포 작업 사용 또는 같은 트랜잭션 내 xact lock으로 재설계. [migrate.go:35](/workspace/snap-share/server/internal/store/migrate.go:35), [PgBouncer 공식 지원표](https://www.pgbouncer.org/features.html) |
| O07 | P2 · 코드·실패 조건 | 서버 리슨 전에 실행하는 migration의 lock/DDL 대기에 별도 기한이 없다. 부분 스키마도 테이블 하나만 존재하면 전체 baseline으로 인정한다. 파일 checksum도 기록하지 않는다. | migration timeout·진행 로그, baseline 필수 컬럼/제약 검증, 적용 이력 checksum. 성공 전 readiness를 열지 않는다. [migrate.go:19](/workspace/snap-share/server/internal/store/migrate.go:19), [migrate.go:35](/workspace/snap-share/server/internal/store/migrate.go:35), [migrate.go:83](/workspace/snap-share/server/internal/store/migrate.go:83) |
| O08 | P2 · 코드·종료 조건 | Shutdown 10초 후에도 활성 요청 강제 종료·context 취소가 없다. 장기 DB 작업이 connection을 잡으면 뒤의 pool.Close도 기다릴 수 있다. | graceful 대기 이후 요청 cancel/강제 close와 DB pool 종료 순서 명확화. 활성 스트림·잠긴 SQL이 있는 종료 검증. [main.go:66](/workspace/snap-share/server/main.go:66), [store.go:21](/workspace/snap-share/server/internal/store/store.go:21) |
| O09 | P2 · 코드 | OAuth ID/secret·Drive key·base URL·정적 산출물의 유효성을 시작 시 충분히 확인하지 않는다. 서버가 떠도 첫 사용에서 실패할 수 있다. | 지원 기능에 필요한 설정의 fail-fast 검증. 값 자체를 로그에 남기지 않는다. [config.go:76](/workspace/snap-share/server/internal/config/config.go:76), [config.go:111](/workspace/snap-share/server/internal/config/config.go:111) |
| O10 | P2 · 코드 | 명시적 health/readiness가 없고 요청 지연·Drive 오류·pool 대기·원본 전송량도 집계하지 않는다. 홈 HTML 성공만으로 API 정상 여부를 알 수 없다. | liveness와 제한된 DB readiness 분리, request ID·지연·upstream 상태·전송량 지표 추가. p95와 오류율을 확인한 뒤 성능 투자 결정. [main.go:43](/workspace/snap-share/server/main.go:43), [api.go:23](/workspace/snap-share/server/internal/api/api.go:23) |
| O11 | P3 · 코드 | 런타임에서 쓰지 않는 OAuth access/id token을 재로그인마다 DB에 저장한다. 정책의 권한 철회 시 즉시 삭제를 수행하는 경로도 코드에서 찾을 수 없다. | 식별에 필요한 provider/sub 중심으로 보관 최소화 또는 토큰 수명·삭제 정책 구현. 정책의 접속 로그 90일 보존도 실제 호스팅 설정과 대조 필요. [users.go:45](/workspace/snap-share/server/internal/store/users.go:45), [users.go:97](/workspace/snap-share/server/internal/store/users.go:97), [policy/page.tsx:132](/workspace/snap-share/app/policy/page.tsx:132) |
| O12 | P2 · HTTP 캐시 조건부 | 사용자·코드·평가 JSON 응답에 명시적인 private/no-store 정책이 없다. raw에는 private max-age=300이 있어 접근 종료 정책과 함께 검토가 필요하다. | 인증·공유 코드·평가 응답별 캐시 정책 명시 및 로그아웃/회수 이후 캐시 동작 검증. 실제 CDN이 비공개 응답을 캐싱한다는 증거는 없다. [helpers.go:25](/workspace/snap-share/server/internal/api/helpers.go:25), [files.go:101](/workspace/snap-share/server/internal/api/files.go:101) |
| O13 | P3 · 코드 | 개발 profile은 존재하지 않는 `npm run test`·Vitest·NextAuth·googleapis 구조를 전제로 한다. README는 Go 구조로 바뀌어 자동화와 설명이 어긋난다. | profile의 실제 실행 명령·스택·API 경로·의도적 v2 범위를 현재 프로젝트에 맞춰 동기화. 로컬 프론트+Go 동시 실행과 API 프록시 명령도 제공. [.claude/fe-harness.local.md:16](/workspace/snap-share/.claude/fe-harness.local.md:16), [package.json:5](/workspace/snap-share/package.json:5), [README.md](/workspace/snap-share/README.md) |

### D. 제품 기능 확장 후보

이 절의 모든 항목은 **[Assumption]**이다. 현재 결함으로 집계하지 않으며, 제품 목적·사용자 규모에 맞춰 선택할 수 있는 후보다. 특히 하위 폴더·다른 미디어·정렬/필터·대용량 ZIP 등은 기존 문서가 v2로 유보한 범위를 고려해야 한다.

| ID | 우선순위 | 제안·사용자 가치 | 현재 구현과의 연결 |
|---|---|---|---|
| I01 | P2 | 파일명 검색과 이름·촬영일·크기·자연 정렬. 수백 장에서 원하는 사진을 빨리 찾는다. 전체 폴더와 현재 로드분의 검색 범위를 구분한다. | [drive.go:64](/workspace/snap-share/server/internal/drive/drive.go:64), [GalleryView.tsx:354](/workspace/snap-share/components/gallery/GalleryView.tsx:354) |
| I02 | P2 | 좋아요·별점·미평가·선택됨 필터와 남은 평가 수 표시. 사진 선별을 이어하기 쉽게 한다. | [GalleryView.tsx:139](/workspace/snap-share/components/gallery/GalleryView.tsx:139) |
| I03 | P2 | 그리드에서 바로 좋아요·별점 변경, 여러 사진 일괄 평가와 되돌리기. 지금은 그리드 평가 배지가 읽기 전용이다. | [GridView.tsx:291](/workspace/snap-share/components/gallery/GridView.tsx:291) |
| I04 | P2 | 확대/축소·원본 디테일 보기·두 사진 비교. 비슷한 컷에서 초점·표정을 비교한다. 다운로드 권한과 미리보기 품질 정책을 함께 정한다. | [ReelsView.tsx:224](/workspace/snap-share/components/gallery/ReelsView.tsx:224) |
| I05 | P2 | 평가 '저장 중/저장됨/실패' 표시, 초안과 최종 제출, 마감 이후 잠금. 사용자가 작업 완료와 전달 완료를 구분할 수 있다. | [GalleryView.tsx:156](/workspace/snap-share/components/gallery/GalleryView.tsx:156), [models.go](/workspace/snap-share/server/internal/store/models.go) |
| I06 | P2 | 코드와 실제 평가자 신원 분리 또는 '1인 1코드' 발급 흐름. 동일 코드를 여러 사람이 쓰면 한 평가 행을 덮어쓰는 현 구조의 의미를 명확히 한다. | [selections.go:15](/workspace/snap-share/server/internal/store/selections.go:15) |
| I07 | P2 | owner 결과에 썸네일·크게 보기·상위 사진 선택 다운로드 추가. 현재 파일명과 점수만 보며 결과에서 실제 사진을 확인하기 어렵다. | [SelectionResultsView.tsx:142](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:142) |
| I08 | P2 | 결과 CSV/JSON·파일명 목록 복사·편집 도구로 넘길 목록 내보내기. 사진가의 후속 작업에 연결한다. | [api.go:54](/workspace/snap-share/server/internal/api/api.go:54), [SelectionResultsView.tsx:111](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:111) |
| I09 | P2 | 결과의 코드별/별점별 필터, 전체 동의·개인별 선택 비교, 동점 처리 기준. 단순 총점 외 실제 선별 의사결정을 돕는다. | [SelectionResultsView.tsx:29](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:29) |
| I10 | P2 | owner 결과 수동 새로고침, 마지막 동기화 시각, 필요 시 polling/알림. 페이지를 열어둔 동안 들어온 평가를 확인한다. | [SelectionsClient.tsx:29](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionsClient.tsx:29), [Providers.tsx:19](/workspace/snap-share/components/Providers.tsx:19) |
| I11 | P2 | 공유 코드 memo·만료일 편집 UI. 백엔드 PATCH는 이미 있으므로 새 코드 발급 없이 수신자 정보·기간을 바꿀 수 있다. | [codes.go:73](/workspace/snap-share/server/internal/api/codes.go:73), [ShareCodesSection.tsx:153](/workspace/snap-share/app/projects/[projectId]/_components/ShareCodesSection.tsx:153) |
| I12 | P2 | 여러 수신자 코드 일괄 발급·선택 회수, 회수 확인과 처리 중 표시. 수신자가 많은 프로젝트의 반복 작업과 오조작을 줄인다. | [ShareCodesSection.tsx:209](/workspace/snap-share/app/projects/[projectId]/_components/ShareCodesSection.tsx:209) |
| I13 | P3 | QR 코드·모바일 공유 시트·클립보드 실패 시 직접 복사할 링크 제공. 휴대폰과 현장 공유를 편하게 한다. | [ShareCodesSection.tsx:223](/workspace/snap-share/app/projects/[projectId]/_components/ShareCodesSection.tsx:223) |
| I14 | P2 | 프로젝트 일시 비공개, 코드별 원본 다운로드 권한·사용 횟수·선택 가능 장수. 현재 purpose/만료/회수보다 세밀한 납품 조건을 표현한다. | [models.go](/workspace/snap-share/server/internal/store/models.go), [api.go:56](/workspace/snap-share/server/internal/api/api.go:56) |
| I15 | P2 | 폴더 교체를 새 프로젝트/버전으로 다루거나 기존 권한·평가 유지 여부를 명시적으로 선택. 현재 A→B로 바꿔도 기존 코드로 B에 접근하고 A의 평가가 남는다. 유지 자체를 무조건 결함으로 단정하지 않는다. | [projects.go:110](/workspace/snap-share/server/internal/store/projects.go:110), [ProjectEditSection.tsx:91](/workspace/snap-share/app/projects/[projectId]/_components/ProjectEditSection.tsx:91) |
| I16 | P2 | Drive 동기화 상태와 삭제·이동·이름 변경된 파일 표시. 평가 파일명은 요청 당시 값이며 삭제된 파일의 결과도 남을 수 있다. 사진 삭제를 평가 삭제와 자동으로 동일시하지 않는다. | [selections.go:16](/workspace/snap-share/server/internal/store/selections.go:16), [SelectionResultsView.tsx:43](/workspace/snap-share/app/projects/[projectId]/selections/_components/SelectionResultsView.tsx:43) |
| I17 | P3 | 하위 폴더 탐색·breadcrumb·세션/날짜별 묶음. 현재는 폴더 직속 image만 조회하며 기존 v2 유보 범위다. 재귀 탐색 시 폴더별 인가·페이지네이션이 필요하다. | [drive.go:60](/workspace/snap-share/server/internal/drive/drive.go:60), [.claude/fe-harness.local.md](/workspace/snap-share/.claude/fe-harness.local.md) |
| I18 | P3 | 비디오/PDF 등 별도 미디어 뷰어, 미리보기 불가 이미지 형식의 변환/대체 안내. 현재 image/* 중심이며 미디어 확장은 v2 후보로 다룬다. | [drive.go:64](/workspace/snap-share/server/internal/drive/drive.go:64), [types/drive.ts:4](/workspace/snap-share/types/drive.ts:4) |
| I19 | P3 | 비공개 폴더 연결을 별도 선택 기능으로 검토. 공개 공유가 어려운 업무에 유용하지만 현재 공개 폴더 전용 계약을 바꾸는 큰 작업이며 OAuth 권한·토큰 수명·정책을 새로 설계해야 한다. | [README.md](/workspace/snap-share/README.md), [auth.go:26](/workspace/snap-share/server/internal/api/auth.go:26) |
| I20 | P2 | 프로젝트 카드에 대표 사진·다운로드/셀렉 용도·사진 수·진행 상태 표시, 검색·즐겨찾기. 지금의 folder ID보다 사용자가 프로젝트를 식별하기 쉽다. | [dashboard/page.tsx:103](/workspace/snap-share/app/dashboard/page.tsx:103) |
| I21 | P3 | 프로젝트 보관함·복제·휴지통/복원. 즉시 영구 삭제하는 구조에서 실수 복구와 반복 촬영 설정 재사용을 지원한다. 복구 시 공유 권한까지 되살릴지는 별도 정책이다. | [store/projects.go:119](/workspace/snap-share/server/internal/store/projects.go:119), [ProjectEditSection.tsx:49](/workspace/snap-share/app/projects/[projectId]/_components/ProjectEditSection.tsx:49) |
| I22 | P3 | 공동 관리자·읽기 전용 결과 열람 권한. 팀으로 사진을 관리할 수 있다. 현재 단일 `user_id` 소유 구조를 유지할지 먼저 결정한다. | [0000 SQL:31](/workspace/snap-share/server/migrations/0000_clumsy_true_believers.sql:31), [projects.go:51](/workspace/snap-share/server/internal/store/projects.go:51) |
| I23 | P3 | 코드별 최근 활동·평가 진행률·완료 알림·변경 이력. 미접속과 미평가를 구분한다. 추적 정보 범위와 알림 수신 설정을 함께 설계한다. | [models.go](/workspace/snap-share/server/internal/store/models.go), [selections.go:16](/workspace/snap-share/server/internal/store/selections.go:16) |
| I24 | P2 | 계정 데이터 내보내기·셀프 탈퇴 화면. 현재 정책은 연락처로 삭제 요청할 수 있으므로 UI 부재를 계약 위반으로 보지 않는다. | [policy/page.tsx:174](/workspace/snap-share/app/policy/page.tsx:174), [api.go:32](/workspace/snap-share/server/internal/api/api.go:32) |
| I25 | P2 | 기기별 세션 확인·모든 기기 로그아웃. 현재 signout은 현재 브라우저 쿠키만 삭제하며 이미 복사된 JWT를 서버에서 회수하지 않는다. | [auth.go:270](/workspace/snap-share/server/internal/api/auth.go:270), [session.go:35](/workspace/snap-share/server/internal/auth/session.go:35) |
| I26 | P3 | 업로드 없이 읽기 전용으로 폴더 연결을 사전 진단하는 화면. ID 파싱 뒤 폴더 metadata·공개 접근·사진/미리보기 수를 구분해 잘못된 링크와 빈 폴더를 설명한다. 현재 ListImages 1회만으로 접근을 시험한다. | [projects.go:22](/workspace/snap-share/server/internal/api/projects.go:22) |
| I27 | P3 | 다운로드 용량·실제 수신 bytes·남은 시간·파일별 결과 표시. 현재 진행률은 파일 개수 기준이고 단일 큰 파일 수신 중에는 움직이지 않는다. '완료'도 브라우저 다운로드 시작과 디스크 저장 완료를 구분해 안내한다. | [DownloadDialog.tsx:67](/workspace/snap-share/components/gallery/DownloadDialog.tsx:67), [DownloadDialog.tsx:105](/workspace/snap-share/components/gallery/DownloadDialog.tsx:105) |
| I28 | P3 | 모바일 터치 영역·드래그 취소·동작 줄이기 설정 보완. 작은 체크박스/별점, 전역 제스처, pointercancel 미처리, 고정 애니메이션을 실제 터치·키보드·모션 감소 환경에서 개선한다. | [GridView.tsx:200](/workspace/snap-share/components/gallery/GridView.tsx:200), [GridView.tsx:305](/workspace/snap-share/components/gallery/GridView.tsx:305), [ReelsView.tsx:220](/workspace/snap-share/components/gallery/ReelsView.tsx:220) |

## 3. Final Convention Review

- **Presentation**: 로딩·오류·인증 전환, 라디오 키보드 동작, 선택 보존, 부분 실패와 사용자 안내를 확인했다. lazy loading·기존 focus trap은 이미 존재하며, 없는 기능인 것처럼 제안하지 않았다.
- **Service**: owner/guest 인가와 프로젝트 purpose, 코드 유효성, Drive 소속, 평가 저장 순서를 추적했다. F01/F02/F04/F06은 공통 서비스 경계에서 보완하는 것이 적절하다.
- **Repository**: 현재 파라미터화된 SQL, FK cascade, unique/단일 열 인덱스를 확인했다. 전체 결과 반환·평가 중립 행·정렬·마이그레이션 조건을 개선 후보로 정리했다. 실제 EXPLAIN 결과 없이 특정 쿼리가 운영 병목이라고 단정하지 않았다.
- **Simplicity Check**: 전체 구조 교체보다 접근 검사·상태 보존·오류 분기·지연 로드를 먼저 제안한다. 큐·캐시·가상화·서버 ZIP 등은 규모와 측정을 근거로 선택한다.
- **Style Match / Cleanup**: 앱 구현·설정·테스트 파일 변경 없이 Markdown 조사 보고서만 추가한다. 임시 실행 코드·서버·재현 파일 정리를 완료했다. 설치 의존성과 표준 빌드 산출물은 유지했다.

## 4. Status — 검증 결과와 한계

| 검증 | 결과 | 의미 |
|---|---|---|
| `npm ci --no-audit --no-fund` | 성공 | lockfile 기준 설치; 취약점 감사 실행을 의미하지 않음 |
| `npm run build` | 통과 | Next.js 16.2.6 production static export 생성 |
| `npm run typecheck` | 통과 | TypeScript 정적 검사 |
| `npm run lint` | 통과 | 현재 ESLint 규칙 |
| `cd server && go test ./...` | 통과 | 현재 서버 테스트 통과, store는 테스트 없음 |
| `npm run e2e` | **1개 중 1개 실패** | 실제 title과 기대값 불일치: `/Snap Share/` 대 `snap-share — Google Drive 이미지 공유` |
| 추가 브라우저 시나리오 | 12개 실행 | 아래 실제 결과 기록; mock API이므로 실제 DB 통합 성공을 의미하지 않음 |
| 서버 격리 재현 | 6개 PASS | 현재 문제 동작을 확인하는 테스트. 수정 후 정상 동작 테스트가 아님 |

### 브라우저 재현 기록

환경: production `out/`, 제품의 `webfs.New` 정적 핸들러, 로컬 loopback 서버, headless Chromium, 기본 viewport 1280×800. API와 이미지 데이터는 가짜 값이고 실제 Google/DB에 연결하지 않았다.

| 시나리오 | 관찰한 결과 |
|---|---|
| 기존 접근권한 + 새 `?code=NEW-CODE` | verify 요청 **0회**, query도 URL에 유지. F08 |
| 50장씩 5페이지, 스크롤 없음 | 목록 요청 **5회**, img DOM **250개**, `scrollY=0`, 문서 높이 **12,786px**. P01. 썸네일 바이너리 250개가 모두 네트워크 다운로드됐다는 의미는 아님 |
| 동일 파일명 2개 ZIP | archive entry는 `same.jpg` **1개**, 내용은 두 번째 파일. F07 |
| 별점 1→5, 첫 응답만 늦게 완료 | POST body 1점/5점, mock 서버 최종 **1점**, UI 5점 `aria-checked=true`. F06 |
| 같은 memo의 서로 다른 코드 + 중립 행 | 서로 다른 코드 2개를 **평가자 1명**, false/null만 있는 사진도 **평가된 이미지**로 표시. F10/F11 |
| 프로젝트 폴더 교체 | 새 사진 노출 후에도 **1개 선택됨**, 다운로드 요청은 이전 `/files/old/raw`. F15 |
| 대시보드→p1→대시보드→p2 SPA 이동 | 올바른 실제 ID API 호출·URL 유지, pageerror 없음. 이 경로의 shell rewrite 실패 주장은 제외 |
| 다음 페이지가 계속 500 | 3회 시도 후 기존 사진 버튼 **0개**, 전체 오류 화면. F09 |
| ZIP 시작 후 SPA 뒤로가기 | 두 번째 raw 요청 시 현재 URL은 **/dashboard**. F16 |
| 그리드 초기 리소스/폰트 | JSZip 포함 청크 전송량 **349,932 bytes**, font 2개 전송, body 실제 폰트 **Arial, Helvetica, sans-serif**. P06/P07. 이 환경은 Go 직접 서빙으로 무압축 |
| localStorage getter가 SecurityError | `Storage disabled` pageerror, 갤러리 대신 전체 오류 화면. F17 |
| 별점 radio에서 ↓ / 릴스 재진입 | ↓로 다음 사진 이동, 닫고 탭 재진입 시 최초 사진으로 복귀. F18/F19 |

### 서버 격리 재현 기록

제품 서버 복사본에 fake `RoundTripper`와 loopback `httptest`를 사용했다. 실행한 `go test ./internal/api -run TestAudit -count=1 -v`의 6개 테스트는 다음 현재 동작을 확인했다.

1. 썸네일 없는 image 1개 → 목록 0개: F12.
2. parents 없는 PDF metadata, select 프로젝트 → raw helper가 PDF 본문 200 반환: F02/F03. guest 라우트의 purpose 검사 부재는 원본 코드에서도 별도 확인.
3. 가짜 연결 실패 → 로그에 `AUDIT_FAKE_KEY` 포함: F05.
4. upstream 416 → 앱 오류 매핑 500: F23.
5. HEAD 요청 → upstream GET **2 MiB 전량 읽기**: P15.
6. `null`, `{}garbage`, `{}{"expiresAt":"wrong"}` 디코딩 성공: F25.

### 확인 범위에서 제외한 단정

- 실제 OAuth 로그인, Google 공개 폴더·Neon DB 연결, 운영 부하, 모바일 Safari는 실측하지 않았다. 조건부 항목은 이 한계를 유지한다.
- owner 조회/변경은 소유자 ID를 검사하며, JWT는 서명·만료·프로젝트 일치를 검사한다. 무조건적인 타인 프로젝트 접근이나 JWT 위조 가능성을 주장하지 않는다.
- `parents` 미확인 프록시 문제는 알려진 **공개** 파일 범위의 문제이며 비공개 Drive 파일 탈취로 확대하지 않는다.
- client 컴포넌트가 SSR되지 않는다는 기존 모달 주석은 일반적으로 정확하지 않지만, 현재 모달은 API 데이터 이후 mount되므로 이 주석만으로 hydration 결함을 집계하지 않았다.
- 동적 static shell이 일반적으로 동작하지 않는다는 추측은 실제 SPA 이동 검증 결과와 달라 제외했다.
- Google 썸네일의 직접 img 사용이 CORS 때문에 항상 실패한다는 주장, API key만으로 모든 파일의 소유권을 증명할 수 있다는 주장, 낮은 확률의 랜덤 코드 충돌을 주요 버그로 세는 주장은 제외했다.
- 서버 ZIP·비공개 폴더·협업·알림은 현재 제품 요구를 확정한 변경이 아니다. 기존 v2 유보 항목을 포함해 탐색 후보로 제안했다.

우선 F01/F02/F05/F06/F07/F08/P01과 그 회귀 테스트를 처리하고, 이후 실제 사용량을 기준으로 P02/P03/P09/P10을 검증하는 순서가 적절하다.
