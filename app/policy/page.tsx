import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";

export const metadata: Metadata = {
  title: "개인정보처리방침 · 이용약관 — snap-share",
  description: "snap-share 의 개인정보 수집/이용 및 이용약관",
};

const EFFECTIVE_DATE = "2026-09-08";
const SERVICE_NAME = "snap-share";
const OPERATOR = "snap-share 운영자";
const CONTACT_EMAIL = "alex108902@naver.com";

export default function PolicyPage() {
  return (
    <main className="min-h-screen bg-background">
      <AppHeader back={{ href: "/", label: "홈으로" }} width="max-w-3xl" />

      <article className="mx-auto max-w-3xl px-4 py-10 text-[15px] text-zinc-700 sm:px-6 sm:py-14 dark:text-zinc-300 [&_code]:rounded-md [&_code]:bg-zinc-100 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-zinc-800 dark:[&_code]:bg-zinc-800 dark:[&_code]:text-zinc-200 marker:text-zinc-400 dark:marker:text-zinc-500 [&_strong]:font-semibold [&_strong]:text-zinc-900 dark:[&_strong]:text-zinc-100">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-50">
          개인정보처리방침 · 이용약관
        </h1>
        <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
          시행일: {EFFECTIVE_DATE}
        </p>

        <nav aria-label="목차" className="card mt-8 p-5 text-sm sm:p-6">
          <p className="section-title text-sm">목차</p>
          <ol className="mt-1 list-decimal pl-5">
            <li>
              <a href="#privacy" className="link">
                개인정보처리방침
              </a>
            </li>
            <li>
              <a href="#terms" className="link">
                이용약관
              </a>
            </li>
          </ol>
        </nav>

        {/* 개인정보처리방침 */}
        <section id="privacy" className="card mt-10 scroll-mt-24 p-6 sm:p-8">
          <h2 className="border-b pb-3 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            1. 개인정보처리방침
          </h2>
          <p className="mt-5 leading-7">
            {OPERATOR}(이하 “운영자”)는 사용자의 개인정보를 중요하게 여기며, 「개인정보 보호법」을 준수합니다. 본 방침은 {SERVICE_NAME}(이하 “서비스”) 이용 과정에서 수집되는 개인정보의 항목, 이용 목적, 보관 기간 및 사용자의 권리를 안내합니다.
          </p>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.1 수집하는 개인정보 항목
          </h3>
          <p className="mt-3 leading-7">
            서비스는 다음 정보를 수집·처리합니다.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>
              <strong>Google 계정 식별 정보</strong>: Google OAuth 로그인 시 사용자의 이메일 주소, 이름, 프로필 이미지 URL, Google 사용자 ID
            </li>
            <li>
              <strong>Google OAuth 토큰</strong>: 기본 로그인은 사용자 식별(<code>openid</code>, <code>email</code>, <code>profile</code>) 권한만 사용하고 로그인 토큰을 보관하지 않습니다. 사용자가 비공개 Drive 연결을 선택한 경우에만 별도의 파일 읽기 권한(<code>drive.readonly</code>)을 요청하고 액세스·리프레시 토큰을 암호화해 보관합니다.
            </li>
            <li>
              <strong>서비스 이용 정보</strong>: 사용자가 등록한 프로젝트(제목, Drive 폴더 ID, 공유 모드), 발급한 공유 코드(코드 값, 수신자 메모, 만료일, 입장 횟수, 다운로드·평가 제한), 구성원 권한과 즐겨찾기, 파일별 좋아요·별점·제출 상태
            </li>
            <li>
              <strong>세션 쿠키</strong>: 인증된 사용자의 로그인 세션 쿠키, 게스트의 공유 코드 검증 쿠키(<code>snapshare_guest_*</code>)
            </li>
            <li>
              <strong>기기·활동 기록</strong>: 기기를 구분하기 위한 브라우저 정보(User-Agent), 세션 생성·최근 활동·만료·회수 시각, 코드별 최근 활동·평가 변경·제출 이력 및 알림 설정. 이 기능은 IP 주소를 수집하지 않습니다.
            </li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.2 개인정보 이용 목적
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>사용자 인증 및 로그인 세션 관리</li>
            <li>
              사용자가 등록한 Google Drive 폴더와 하위 미디어의 메타데이터 조회·미리보기·다운로드 매개(프록시), 평가 결과와 변경 이력 제공
            </li>
            <li>프로젝트 및 공유 코드 발급/관리</li>
            <li>게스트의 공유 코드 검증 및 단기 게스트 세션 발급</li>
            <li>서비스 운영, 보안 사고 대응, 부정 이용 방지</li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.3 Google API 데이터 사용에 관한 고지
          </h3>
          <p className="mt-3 leading-7">
            서비스는 Google API Services User Data Policy(<a className="link-inline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">링크</a>)를 준수하며, 그 안의 Limited Use 요건을 따릅니다. 구체적으로:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>
공개 링크 폴더는 API key로 읽습니다. 사용자가 비공개 연결을 선택하고 Google에서 별도로 동의하면 OAuth 읽기 권한으로 등록한 프로젝트 폴더와 그 하위 미디어를 조회합니다. 연결한 계정의 다른 폴더를 게스트에게 제공하지 않으며 Drive 파일을 수정하거나 업로드하지 않습니다.
            </li>
            <li>
              원본 파일은 브라우저로 전달하며 서버에 파일 사본을 보관하지 않습니다. 평가 기능을 위해 파일 ID·이름·폴더 경로와 좋아요·별점·변경 시각을 저장합니다.
            </li>
            <li>
              Drive 데이터는 광고 등 마케팅 목적, AI 학습, 또는 외부 제3자에게 양도/판매되지 않습니다.
            </li>
            <li>
              서비스의 새 접근은 코드 회수·공유 일시 중지·보관·휴지통 이동으로 중지할 수 있습니다. 비공개 연결은 계정 화면에서 해제할 수 있습니다. Drive 자체의 공개 링크나 Google 앱 동의는 Google 계정 설정에서 별도로 관리하세요. 이미 내려받은 파일과 미리보기는 회수되지 않습니다.
            </li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.4 보관 기간
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>
              <strong>회원 정보</strong>: 회원 탈퇴 시 즉시 삭제. 단, 관련 법령상 의무 보관 기간이 있는 경우 그 기간 동안만 보관 후 파기
            </li>
            <li>
              <strong>비공개 Drive 토큰</strong>: 앱의 Drive 연결 해제 또는 회원 탈퇴 시 삭제. Google에서만 권한을 철회하면 다음 접근이 실패하며, 앱에서 연결 해제하면 저장된 토큰도 삭제됩니다.
            </li>
            <li>
              <strong>프로젝트·코드·평가·변경 이력</strong>: 보관함·휴지통에서는 복원을 위해 기록을 유지합니다. 폴더 교체 시 평가 초기화를 선택하면 현재 평가가 삭제되고 변경 이력은 남습니다. 계정 탈퇴 시 소유 프로젝트와 관련 기록을 삭제합니다.
            </li>
            <li>
              <strong>게스트 세션 쿠키</strong>: 발급 후 24시간 이내 자동 만료
            </li>
            <li>
              <strong>기기 세션 기록</strong>: 로그아웃하면 세션을 회수하며 최근 기기 목록에는 활성 세션만 표시합니다. 회수·만료된 기기 기록은 계정 삭제 시 함께 삭제합니다.
            </li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.5 제3자 제공 및 위탁
          </h3>
          <p className="mt-3 leading-7">
            운영자는 사용자의 개인정보를 외부에 제공하지 않습니다. 다만 서비스 운영을 위해 다음 인프라 제공자를 통해 데이터가 처리됩니다.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>
              <strong>Google LLC</strong>: 사용자 인증 (Google OAuth) 및 Drive 데이터 조회
            </li>
            <li>
              <strong>호스팅/배포 인프라</strong>: 애플리케이션 서버 호스팅, 데이터베이스 (Postgres) 운영
            </li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.6 사용자의 권리
          </h3>
          <p className="mt-3 leading-7">
            사용자는 언제든지 다음 권리를 행사할 수 있습니다.
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>본인 정보의 열람·정정·삭제 요청</li>
            <li>처리 정지 또는 회원 탈퇴 요청</li>
            <li>
              Google 계정 설정에서 서비스의 권한 철회 (<a className="link-inline" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>)
            </li>
          </ul>
          <p className="mt-3 leading-7">
            <Link href="/account" className="link-inline">계정 관리</Link>에서 데이터 내보내기·탈퇴·기기 로그아웃·Drive 연결 해제를 직접 할 수 있습니다. 그 밖의 요청은 아래 연락처로 보내주세요.
          </p>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.7 보안 조치
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>전 구간 HTTPS 통신</li>
            <li>세션 쿠키는 HttpOnly + Secure + SameSite 속성 적용</li>
            <li>비밀 키는 환경변수로 분리하고 비공개 Drive 토큰은 암호화해 데이터베이스에 보관</li>
            <li>소유자·공동 관리자·결과 열람자·게스트의 권한을 구분하고 요청마다 접근 가능 여부 확인</li>
          </ul>

          <h3 className="mt-10 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            1.8 문의처
          </h3>
          <p className="mt-3 leading-7">
            개인정보 관련 문의: <a className="link-inline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </section>

        {/* 이용약관 */}
        <section id="terms" className="card mt-10 scroll-mt-24 p-6 sm:p-8">
          <h2 className="border-b pb-3 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            2. 이용약관
          </h2>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제1조 (목적)
          </h3>
          <p className="mt-3 leading-7">
            본 약관은 사용자가 {SERVICE_NAME}(이하 “서비스”)을 이용함에 있어 운영자와 사용자의 권리·의무 및 책임 사항을 규정함을 목적으로 합니다.
          </p>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제2조 (정의)
          </h3>
          <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
            <li>
              <strong>서비스</strong>: 사용자가 본인 Google Drive 폴더의 이미지를 미리보고, 선택적으로 다운로드하거나 공유 코드를 통해 제3자에게 공유할 수 있게 하는 웹 서비스
            </li>
            <li>
              <strong>회원</strong>: Google OAuth 로 로그인하여 서비스를 이용하는 사용자
            </li>
            <li>
              <strong>게스트</strong>: 회원이 발급한 공유 코드를 입력해 한정된 범위로 서비스를 이용하는 비로그인 사용자
            </li>
            <li>
              <strong>프로젝트</strong>: 회원이 등록한 Drive 폴더 단위
            </li>
            <li>
              <strong>공유 코드</strong>: 프로젝트별로 발급되는 임의 문자열 인증 토큰
            </li>
          </ul>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제3조 (약관의 효력 및 변경)
          </h3>
          <p className="mt-3 leading-7">
            본 약관은 서비스 화면에 게시함으로써 효력을 발생합니다. 운영자는 관련 법령을 위반하지 않는 범위에서 약관을 개정할 수 있으며, 개정 시 변경 사항과 시행일을 공지합니다. 사용자가 시행일 이후 서비스를 계속 이용하면 변경된 약관에 동의한 것으로 간주합니다.
          </p>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제4조 (서비스의 제공 및 변경)
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-6 leading-7">
            <li>운영자는 본인 Drive 이미지의 미리보기 및 일괄 다운로드, 공유 코드 발급/관리 기능을 제공합니다.</li>
            <li>운영자는 안정적 운영을 위해 사전 공지 후 서비스 내용을 변경하거나 일시 중단할 수 있습니다. 다만 긴급한 경우 사후 통지할 수 있습니다.</li>
          </ol>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제5조 (회원가입 및 계정 관리)
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-6 leading-7">
            <li>회원가입은 Google OAuth 로그인 1회로 완료됩니다.</li>
            <li>회원은 본인의 계정 보안 유지에 책임을 지며, 계정 도용이 의심될 경우 즉시 운영자에게 통지해야 합니다.</li>
            <li>회원은 언제든지 탈퇴할 수 있으며, 탈퇴 시 본 약관 1.4조에 따라 데이터가 삭제됩니다.</li>
          </ol>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제6조 (사용자의 의무)
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-6 leading-7">
            <li>
              회원은 본인이 정당한 권리(저작권, 초상권 등)를 보유하거나 적법하게 공유 권한을 위임받은 폴더만 등록·공유해야 합니다.
            </li>
            <li>
              다음 행위는 금지됩니다.
              <ul className="mt-2 list-disc space-y-1.5 pl-6">
                <li>저작권, 초상권, 사생활 등 타인의 권리를 침해하는 콘텐츠 공유</li>
                <li>음란물, 폭력적 콘텐츠 등 법령에 위반되는 콘텐츠 공유</li>
                <li>서비스의 정상적 운영을 방해하는 행위 (자동화 스크립팅, 비정상 트래픽, 보안 우회 시도 등)</li>
                <li>타인의 계정이나 공유 코드를 무단으로 사용하는 행위</li>
              </ul>
            </li>
            <li>
              위반 시 운영자는 사전 통지 없이 해당 콘텐츠 / 계정 / 공유 코드를 비활성화 또는 삭제할 수 있습니다.
            </li>
          </ol>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제7조 (게스트 이용)
          </h3>
          <p className="mt-3 leading-7">
            게스트는 유효한 공유 코드로 해당 프로젝트의 미디어를 열람하고 코드 정책에 따라 평가·다운로드할 수 있습니다. 같은 코드를 함께 사용하면 평가 상태도 공유됩니다. 최종 제출 또는 마감 이후에는 평가가 잠기며 관리자가 재개할 수 있습니다. 코드의 만료 또는 회원의 코드 회수 시 게스트의 접근 권한도 함께 종료됩니다. 게스트의 사용 행위에 대한 1차 책임은 코드를 발급한 회원에게 있습니다.
          </p>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제8조 (책임 제한)
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-6 leading-7">
            <li>운영자는 천재지변, 외부 인프라 장애, Google API 장애 등 운영자의 합리적 통제를 벗어난 사유로 인한 서비스 중단에 대해 책임을 지지 않습니다.</li>
            <li>운영자는 회원이 등록한 Drive 폴더의 콘텐츠 자체에 대한 책임을 지지 않으며, 콘텐츠로 인한 분쟁의 1차 책임은 해당 회원에게 있습니다.</li>
            <li>운영자는 게스트가 다운로드한 파일을 자체 보관하지 않으며, 다운로드 후의 사용·재배포에 대한 책임을 지지 않습니다.</li>
            <li>본 서비스는 “있는 그대로” 제공되며, 특정 목적 적합성 또는 무중단 운영을 보장하지 않습니다.</li>
          </ol>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제9조 (서비스 종료)
          </h3>
          <p className="mt-3 leading-7">
            운영자는 합리적 기간(최소 30일) 전에 공지한 후 서비스를 종료할 수 있습니다. 종료 시 회원의 데이터는 본 약관 1.4조에 따라 삭제됩니다.
          </p>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제10조 (준거법 및 분쟁 해결)
          </h3>
          <p className="mt-3 leading-7">
            본 약관은 대한민국 법률에 따라 해석되며, 서비스 이용과 관련하여 분쟁이 발생할 경우 양 당사자는 신의성실의 원칙에 따라 우선 협의로 해결하도록 노력합니다. 협의가 이루어지지 않을 경우 민사소송법상 관할 법원에 소를 제기할 수 있습니다.
          </p>

          <h3 className="mt-8 text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            제11조 (문의)
          </h3>
          <p className="mt-3 leading-7">
            서비스 이용 관련 문의: <a className="link-inline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </section>

        <p className="mt-10 text-center text-xs leading-relaxed text-zinc-400 dark:text-zinc-500">
          본 문서는 {EFFECTIVE_DATE} 부로 시행됩니다. 운영자는 필요 시 본 문서를 개정할 수 있으며, 변경 시 본 페이지에 공지합니다.
        </p>
      </article>
    </main>
  );
}
