"use client";

import { Suspense, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMe, loginUrl } from "@/lib/api/use-me";
import {
  Check,
  Download,
  Heart,
  Images,
  KeyRound,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SiteFooter } from "@/components/SiteFooter";

// OAuth 콜백 실패 시 /?error=auth 로 돌아온다 — 배너로 안내.
// useSearchParams 는 정적 페이지에서 Suspense 경계가 필요해 별도 컴포넌트로 분리.
function AuthErrorBanner() {
  const searchParams = useSearchParams();
  if (searchParams.get("error") !== "auth") return null;
  return (
    <p
      role="alert"
      className="alert alert-error mt-6"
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
    <main className="min-h-screen overflow-x-clip">
      {/* Nav */}
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Image
          src="/logo-wordmark.svg"
          alt="snap-share"
          width={140}
          height={32}
          priority
        />
        <button
          type="button"
          onClick={() => {
            window.location.href = loginUrl("/dashboard");
          }}
          className="btn btn-ghost px-3"
        >
          로그인
        </button>
      </nav>

      {/* Hero */}
      <section className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-24 -z-10 mx-auto h-[520px] max-w-4xl bg-[radial-gradient(closest-side,theme(--color-brand-200/70%),transparent)] blur-2xl dark:bg-[radial-gradient(closest-side,theme(--color-brand-900/60%),transparent)]"
        />
        <div className="mx-auto flex max-w-5xl flex-col items-center px-4 pt-12 pb-16 text-center sm:px-6 sm:pt-20">
          <Image
            src="/logo.svg"
            alt="snap-share"
            width={72}
            height={72}
            priority
            className="drop-shadow-lg"
          />
          <Suspense fallback={null}>
            <AuthErrorBanner />
          </Suspense>
          <span className="badge badge-brand mt-6 px-3 py-1">
            <Sparkles className="size-3.5" />
            로그인 없이 공유 코드로 입장
          </span>
          <h1 className="mt-5 text-4xl leading-tight font-bold tracking-tight text-balance text-zinc-900 sm:text-6xl sm:leading-[1.1] dark:text-zinc-50">
            Google Drive 폴더를
            <br />
            <span className="text-gradient">한 번에 공유하세요</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-balance text-zinc-600 sm:text-lg dark:text-zinc-400">
            내 Drive 폴더의 이미지를 미리보고, 공유 코드 한 줄로 친구·고객에게
            일괄 다운로드를 제공하세요. Google 로그인 한 번이면 시작합니다.
          </p>

          <div className="mt-9 flex flex-col items-center gap-3">
            <SignInButton />
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              공유 코드를 받았다면 받은 링크를 직접 열어주세요
            </p>
          </div>

          <HeroPreview />
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <SectionHeading eyebrow="Features">snap-share 가 하는 일</SectionHeading>
        <div className="mt-10 grid gap-4 sm:grid-cols-3 sm:gap-6">
          <FeatureCard
            icon={<Images className="size-5" />}
            title="폴더 통째로 미리보기"
            body="Google Drive 폴더 ID 만 등록하면 그 안의 이미지를 썸네일 그리드로 한눈에 확인할 수 있습니다."
          />
          <FeatureCard
            icon={<Download className="size-5" />}
            title="원클릭 일괄 다운로드"
            body="불러온 이미지 중 원하는 사진을 골라 ZIP으로 다운로드하세요. 용량이 크면 여러 번 나누거나 개별 파일로 받을 수 있습니다."
          />
          <FeatureCard
            icon={<KeyRound className="size-5" />}
            title="공유 코드로 게스트 초대"
            body="프로젝트별로 공유 코드를 발급하세요. 게스트는 Google 로그인 없이 코드만으로 접근·다운로드할 수 있습니다."
          />
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-zinc-200/70 bg-white dark:border-zinc-800/80 dark:bg-zinc-900/40">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <SectionHeading eyebrow="How it works">사용 흐름</SectionHeading>
          <ol className="mt-10 grid gap-4 sm:grid-cols-3 sm:gap-6">
            <Step
              n={1}
              title="Google 로그인"
              body="기본 로그인은 이메일·프로필만 사용합니다. 비공개 폴더는 계정 화면에서 별도 읽기 권한을 연결하세요."
            />
            <Step
              n={2}
              title="폴더 링크 공유"
              body="공개 링크 또는 별도로 연결한 비공개 Drive 폴더 URL을 등록해 프로젝트를 만드세요."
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
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="card mx-auto flex max-w-3xl flex-col items-center p-6 text-center sm:p-10">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
            <ShieldCheck className="size-6" />
          </span>
          <h2 className="mt-5 text-xl font-bold tracking-tight text-balance text-zinc-900 sm:text-2xl dark:text-zinc-50">
            Drive 데이터는 매개 외 용도로 쓰이지 않습니다
          </h2>
          <p className="mt-4 leading-relaxed text-zinc-600 dark:text-zinc-400">
            공개 링크 또는 사용자가 별도로 읽기 권한을 연결한 비공개 폴더를
            미리보기·평가·다운로드에 사용합니다. Drive 파일을 수정하거나
            업로드하지 않으며 광고·AI 학습·판매에 사용하지 않습니다. 프로젝트
            공유와 비공개 Drive 연결은 앱에서 언제든 중지할 수 있습니다.
          </p>
          <Link href="/policy#privacy" className="link mt-3">
            개인정보처리방침 자세히 보기 →
          </Link>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-brand-600 to-violet-600 px-6 py-14 text-center text-white shadow-lift sm:py-16">
          <div
            aria-hidden="true"
            className="absolute -top-24 -right-24 size-72 rounded-full bg-white/10 blur-2xl"
          />
          <h2 className="relative text-2xl font-bold tracking-tight sm:text-3xl">
            지금 시작해 보세요
          </h2>
          <p className="relative mt-3 text-brand-100">
            본인의 Google Drive 폴더 하나만 있으면 됩니다.
          </p>
          <div className="relative mt-7 flex justify-center">
            <SignInButton />
          </div>
        </div>
      </section>

      <SiteFooter />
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
      className="btn min-h-12 border border-zinc-200 bg-white px-6 text-base text-zinc-800 shadow-soft hover:border-zinc-300 hover:shadow-lift dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-zinc-600"
    >
      <GoogleIcon />
      Google로 시작하기
    </button>
  );
}

function SectionHeading({
  eyebrow,
  children,
}: {
  eyebrow: string;
  children: React.ReactNode;
}) {
  return (
    <div className="text-center">
      <p className="text-sm font-semibold tracking-wide text-brand-600 uppercase dark:text-brand-300">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
        {children}
      </h2>
    </div>
  );
}

/** 히어로 하단 장식용 갤러리 목업 — 실제 데이터 없이 그라데이션 타일로 구성 */
function HeroPreview() {
  const tiles = [
    "from-orange-400 to-amber-200",
    "from-sky-500 to-emerald-200",
    "from-violet-500 to-pink-300",
    "from-emerald-500 to-yellow-200",
    "from-rose-500 to-orange-300",
    "from-brand-500 to-sky-300",
    "from-teal-500 to-violet-300",
    "from-amber-500 to-rose-300",
  ];
  return (
    <div aria-hidden="true" className="mt-14 w-full max-w-4xl">
      <div className="card overflow-hidden p-2 shadow-lift sm:p-3">
        <div className="flex items-center gap-1.5 px-2 pb-2 sm:pb-3">
          <span className="size-2.5 rounded-full bg-zinc-200 dark:bg-zinc-700" />
          <span className="size-2.5 rounded-full bg-zinc-200 dark:bg-zinc-700" />
          <span className="size-2.5 rounded-full bg-zinc-200 dark:bg-zinc-700" />
          <span className="ml-3 h-5 flex-1 rounded-full bg-zinc-100 sm:max-w-xs dark:bg-zinc-800" />
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2">
          {tiles.map((tile, i) => (
            <div
              key={tile}
              className={`relative aspect-square overflow-hidden rounded-lg bg-linear-to-br sm:rounded-xl ${tile} ${
                i >= 6 ? "hidden sm:block" : ""
              }`}
            >
              <div className="absolute inset-x-0 bottom-0 h-1/2 bg-[linear-gradient(160deg,transparent_45%,rgb(0_0_0/0.15)_46%)]" />
              {(i === 1 || i === 4) && (
                <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-brand-600 text-white ring-2 ring-white sm:top-2 sm:right-2 sm:size-6">
                  <Check className="size-3 sm:size-3.5" strokeWidth={3} />
                </span>
              )}
              {i === 2 && (
                <Heart className="absolute bottom-1.5 left-1.5 size-4 fill-rose-500 text-rose-500 drop-shadow sm:bottom-2 sm:left-2 sm:size-5" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="card p-6">
      <span className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300">
        {icon}
      </span>
      <h3 className="mt-4 font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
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
    <li className="relative rounded-2xl border border-zinc-200/80 bg-background p-6 dark:border-zinc-800">
      <div className="flex size-9 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-violet-600 text-sm font-semibold text-white shadow-sm shadow-brand-600/30">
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
