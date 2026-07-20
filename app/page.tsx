"use client";

import { Suspense, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMe, loginUrl } from "@/lib/api/use-me";
import { LoadingScreen } from "@/components/LoadingScreen";

// OAuth 콜백 실패 시 /?error=auth 로 돌아온다 — 배너로 안내.
// useSearchParams 는 정적 페이지에서 Suspense 경계가 필요해 별도 컴포넌트로 분리.
function AuthErrorBanner() {
  const searchParams = useSearchParams();
  if (searchParams.get("error") !== "auth") return null;
  return (
    <p
      role="alert"
      className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
    >
      Google 로그인에 실패했습니다. 다시 시도해 주세요.
    </p>
  );
}

export default function HomePage() {
  const router = useRouter();
  const me = useMe();

  // 로그인 사용자는 대시보드로 바로 이동
  useEffect(() => {
    if (me.data?.user) {
      router.replace("/dashboard");
    }
  }, [me.data, router]);

  // 세션 확인 결과 로그인 상태면 랜딩 대신 스피너 (리다이렉트 진행 중 flash 방지).
  // 프리렌더/비로그인 방문은 me.data 가 없으므로 랜딩이 즉시 보인다.
  if (me.data?.user) {
    return (
      <LoadingScreen
        label="대시보드로 이동 중"
        className="flex min-h-screen items-center justify-center"
      />
    );
  }

  return (
    <main className="min-h-screen">
      {/* Hero */}
      <section className="mx-auto flex max-w-5xl flex-col items-center px-6 pt-20 pb-12 text-center">
        <Image
          src="/logo.svg"
          alt="snap-share"
          width={88}
          height={88}
          priority
          className="drop-shadow-md"
        />
        <Suspense fallback={null}>
          <AuthErrorBanner />
        </Suspense>
        <h1 className="mt-6 text-4xl font-bold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
          Google Drive 폴더를
          <br className="sm:hidden" /> 한 번에 공유하세요
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">
          내 Drive 폴더의 이미지를 미리보고, 공유 코드 한 줄로 친구·고객에게
          일괄 다운로드를 제공하세요. Google 로그인 한 번이면 시작합니다.
        </p>

        <div className="mt-10 flex flex-col items-center gap-3">
          <SignInButton />
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            공유 코드를 받았다면 받은 링크를 직접 열어주세요
          </p>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-5xl px-6 py-16">
        <h2 className="text-center text-2xl font-bold text-zinc-900 dark:text-zinc-50">
          snap-share 가 하는 일
        </h2>
        <div className="mt-10 grid gap-6 sm:grid-cols-3">
          <FeatureCard
            title="폴더 통째로 미리보기"
            body="Google Drive 폴더 ID 만 등록하면 그 안의 이미지를 썸네일 그리드로 한눈에 확인할 수 있습니다."
          />
          <FeatureCard
            title="원클릭 일괄 다운로드"
            body="원하는 이미지를 골라 ZIP 으로 한 번에 다운로드. 큰 폴더도 안정적으로 내려받습니다."
          />
          <FeatureCard
            title="공유 코드로 게스트 초대"
            body="프로젝트별로 공유 코드를 발급하세요. 게스트는 Google 로그인 없이 코드만으로 접근·다운로드할 수 있습니다."
          />
        </div>
      </section>

      {/* How it works */}
      <section className="bg-zinc-50 dark:bg-zinc-950/50">
        <div className="mx-auto max-w-5xl px-6 py-16">
          <h2 className="text-center text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            사용 흐름
          </h2>
          <ol className="mt-10 grid gap-6 sm:grid-cols-3">
            <Step
              n={1}
              title="Google 로그인"
              body="Google 계정으로 로그인합니다. 본 서비스는 Drive 데이터 접근 권한을 요구하지 않습니다 (이메일/프로필만)."
            />
            <Step
              n={2}
              title="폴더 링크 공유"
              body="Drive 폴더를 '링크가 있는 모든 사용자' 로 공유한 뒤 URL 을 등록해 프로젝트로 만드세요."
            />
            <Step
              n={3}
              title="공유 코드 발급"
              body="공유 코드를 만들어 게스트에게 전달하세요. 만료·회수도 자유롭습니다."
            />
          </ol>
        </div>
      </section>

      {/* Trust / Limited Use */}
      <section className="mx-auto max-w-3xl px-6 py-16 text-center">
        <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
          Drive 데이터는 매개 외 용도로 쓰이지 않습니다
        </h2>
        <p className="mt-4 leading-relaxed text-zinc-600 dark:text-zinc-400">
          snap-share 는 사용자의 Google Drive 데이터에 직접 접근하지
          않습니다. 사용자가 <strong>&lsquo;링크가 있는 모든 사용자&rsquo;</strong> 로
          공유한 폴더만 공개 Drive API 를 통해 읽으며, 다운로드 매개 외의
          용도(광고·AI 학습·제3자 양도)로 사용하지 않습니다. 폴더 공유는
          Drive 설정에서 언제든 해제할 수 있습니다.
        </p>
        <p className="mt-5">
          <Link
            href="/policy#privacy"
            className="text-sm underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            개인정보처리방침 자세히 보기 →
          </Link>
        </p>
      </section>

      {/* Final CTA */}
      <section className="mx-auto flex max-w-3xl flex-col items-center px-6 pb-20 text-center">
        <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
          지금 시작해 보세요
        </h2>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          본인의 Google Drive 폴더 하나만 있으면 됩니다.
        </p>
        <div className="mt-6">
          <SignInButton />
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto flex max-w-5xl gap-4 px-6 pb-8 pt-4 text-sm text-zinc-600 dark:text-zinc-400">
        <Link
          href="/policy#privacy"
          className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          개인정보처리방침
        </Link>
        <span aria-hidden="true" className="text-zinc-400 dark:text-zinc-600">
          ·
        </span>
        <Link
          href="/policy#terms"
          className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          이용약관
        </Link>
      </footer>
    </main>
  );
}

function SignInButton() {
  return (
    <button
      type="button"
      onClick={() => {
        window.location.href = loginUrl("/dashboard");
      }}
      className="flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-6 py-3 text-zinc-800 shadow-sm transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
    >
      <GoogleIcon />
      Google로 시작하기
    </button>
  );
}

function FeatureCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h3 className="font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
        {body}
      </p>
    </div>
  );
}

function Step({
  n,
  title,
  body,
}: {
  n: number;
  title: string;
  body: string;
}) {
  return (
    <li className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
        {n}
      </div>
      <h3 className="mt-4 font-semibold text-zinc-900 dark:text-zinc-50">
        {title}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
        {body}
      </p>
    </li>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
        fill="#4285F4"
      />
      <path
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
        fill="#34A853"
      />
      <path
        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
        fill="#FBBC05"
      />
      <path
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
        fill="#EA4335"
      />
    </svg>
  );
}
