"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { logout } from "@/lib/api/use-me";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ProjectCard } from "@/components/ProjectCard";
import { Notifications } from "@/components/Notifications";
import { Spinner } from "@/components/Spinner";
import type { Project } from "@/types/api";

export default function DashboardPage() {
  const { user, isLoading, isError, retry } = useRequireAuth();
  const [search, setSearch] = useState("");
  const [view, setView] = useState("active");
  const [favorites, setFavorites] = useState(false);
  const [logoutError, setLogoutError] = useState(false);

  const projectsQuery = useQuery<Project[]>({
    queryKey: ["projects"],
    queryFn: ({ signal }) => apiFetch<Project[]>("/api/projects", { signal }),
    enabled: !!user,
  });

  if (isError) {
    return <ErrorScreen message="세션을 확인하지 못했습니다" onRetry={retry} />;
  }

  if (isLoading || !user) {
    return <LoadingScreen />;
  }

  const projects = (projectsQuery.data ?? []).filter(
    (p) =>
      (p.lifecycle ?? "active") === view &&
      (!favorites || p.favorite) &&
      p.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/dashboard" aria-label="snap-share 대시보드">
            <Image
              src="/logo-wordmark.svg"
              alt="snap-share"
              width={140}
              height={32}
              priority
            />
          </Link>
          <div className="flex items-center gap-4">
            <Link href="/account" className="min-h-11 py-3 text-sm underline">
              계정 관리
            </Link>
            <span className="text-sm text-zinc-500">
              {user.name || user.email}
            </span>
            {logoutError && (
              <span role="alert" className="text-sm text-red-500">
                로그아웃 실패 — 다시 시도해 주세요
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setLogoutError(false);
                logout().catch(() => setLogoutError(true));
              }}
              className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              로그아웃
            </button>
          </div>
        </div>
      </header>

      {/* 본문 */}
      <div className="mx-auto max-w-5xl px-4 py-8">
        <Notifications />
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
            내 프로젝트
          </h1>
          <Link
            href="/projects/new"
            className="rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            <span aria-hidden="true">+</span> 새 프로젝트
          </Link>
        </div>

        <div className="mb-5 flex flex-wrap gap-3 text-sm">
          <input
            aria-label="프로젝트 검색"
            placeholder="프로젝트 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-h-11 rounded border bg-transparent px-3"
          />
          <select
            aria-label="프로젝트 보관 상태"
            value={view}
            onChange={(e) => setView(e.target.value)}
            className="min-h-11 rounded border bg-transparent px-3"
          >
            <option value="active">진행 중</option>
            <option value="archived">보관함</option>
            <option value="trashed">휴지통</option>
          </select>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={favorites}
              onChange={(e) => setFavorites(e.target.checked)}
            />
            즐겨찾기만
          </label>
        </div>
        {projectsQuery.isPending ? (
          <div className="flex justify-center py-16">
            <Spinner size="sm" label="프로젝트 불러오는 중" />
          </div>
        ) : projectsQuery.isError ? (
          <ErrorScreen
            compact
            message="프로젝트 목록을 불러오지 못했습니다"
            error={projectsQuery.error}
            onRetry={() => void projectsQuery.refetch()}
          />
        ) : projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-zinc-300 py-16 text-center dark:border-zinc-700">
            <p className="text-zinc-500">표시할 프로젝트가 없습니다</p>
            <Link
              href="/projects/new"
              className="rounded-full bg-blue-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              첫 프로젝트 만들기
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </div>

      <footer className="mx-auto flex max-w-5xl gap-4 px-4 pb-8 pt-4 text-sm text-zinc-600 dark:text-zinc-400">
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
