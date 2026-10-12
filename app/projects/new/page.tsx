"use client";

import { AppHeader } from "@/components/AppHeader";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NewProjectForm } from "./_components/NewProjectForm";

export default function NewProjectPage() {
  const { user, isLoading, isError, retry } = useRequireAuth();

  if (isError) {
    return <ErrorScreen message="세션을 확인하지 못했습니다" onRetry={retry} />;
  }

  if (isLoading || !user) {
    return <LoadingScreen />;
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader back={{ href: "/dashboard", label: "대시보드" }} width="max-w-3xl" />
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
          새 프로젝트
        </h1>
        <p className="muted mt-1 mb-8">
          Drive 폴더를 연결하고 게스트에게 줄 권한을 정하세요.
        </p>
        <NewProjectForm />
      </main>
    </div>
  );
}
