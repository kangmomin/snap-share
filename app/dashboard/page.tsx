"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { FolderPlus, LogOut, Plus, Search, Star, UserRound } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { logout } from "@/lib/api/use-me";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import { AppHeader } from "@/components/AppHeader";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ProjectCard } from "@/components/ProjectCard";
import { Notifications } from "@/components/Notifications";
import { SiteFooter } from "@/components/SiteFooter";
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
  const displayName = user.name || user.email;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppHeader
        actions={
          <>
            <span
              className="hidden items-center gap-2 pr-1 text-sm text-zinc-600 md:flex dark:text-zinc-300"
              title={user.email}
            >
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-violet-500 text-xs font-semibold text-white"
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="max-w-40 truncate">{displayName}</span>
            </span>
            <Link href="/account" className="btn btn-ghost px-3">
              <UserRound className="size-4" />
              <span className="hidden sm:inline">계정 관리</span>
              <span className="sr-only sm:hidden">계정 관리</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                setLogoutError(false);
                logout().catch(() => setLogoutError(true));
              }}
              className="btn btn-ghost px-3"
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">로그아웃</span>
              <span className="sr-only sm:hidden">로그아웃</span>
            </button>
          </>
        }
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {logoutError && (
          <p role="alert" className="alert alert-error mb-6">
            로그아웃 실패 — 다시 시도해 주세요
          </p>
        )}

        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-50">
              내 프로젝트
            </h1>
            <p className="muted mt-1">
              Drive 폴더를 공유하고 셀렉·다운로드 현황을 확인하세요.
            </p>
          </div>
          <Link href="/projects/new" className="btn btn-primary">
            <Plus className="size-4" />새 프로젝트
          </Link>
        </div>

        <Notifications />

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400"
            />
            <input
              aria-label="프로젝트 검색"
              placeholder="프로젝트 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input w-full pl-10"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="프로젝트 보관 상태"
              value={view}
              onChange={(e) => setView(e.target.value)}
              className="input flex-1 pr-8 sm:flex-none"
            >
              <option value="active">진행 중</option>
              <option value="archived">보관함</option>
              <option value="trashed">휴지통</option>
            </select>
            <label className="inline-flex min-h-11 items-center gap-2 rounded-full border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-700 shadow-xs transition-colors select-none hover:bg-zinc-50 has-checked:border-amber-300 has-checked:bg-amber-50 has-checked:text-amber-800 has-focus-visible:ring-4 has-focus-visible:ring-brand-500/15 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:has-checked:border-amber-700 dark:has-checked:bg-amber-950/40 dark:has-checked:text-amber-200">
              <input
                type="checkbox"
                checked={favorites}
                onChange={(e) => setFavorites(e.target.checked)}
                className="sr-only"
              />
              <Star
                className={`size-4 ${favorites ? "fill-amber-400 text-amber-500" : ""}`}
              />
              즐겨찾기만
            </label>
          </div>
        </div>

        {projectsQuery.isPending ? (
          <div className="flex justify-center py-20">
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
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-zinc-200 bg-white/60 px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300">
              <FolderPlus className="size-7" />
            </span>
            <p className="text-zinc-500 dark:text-zinc-400">
              표시할 프로젝트가 없습니다
            </p>
            <Link href="/projects/new" className="btn btn-primary">
              첫 프로젝트 만들기
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
