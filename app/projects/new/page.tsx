"use client";

import Link from "next/link";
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
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-2xl items-center px-4 py-3">
          <Link href="/dashboard" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200">
            <span aria-hidden="true">←</span> 대시보드
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="mb-6 text-2xl font-bold text-zinc-900 dark:text-zinc-50">
          새 프로젝트
        </h1>
        <NewProjectForm />
      </div>
    </main>
  );
}
