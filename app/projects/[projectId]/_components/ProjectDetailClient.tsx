"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useProjectGate } from "@/lib/api/use-project-gate";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NotFoundScreen } from "@/components/NotFoundScreen";
import { ProjectEditSection } from "./ProjectEditSection";
import { ShareCodesSection, type ShareCode } from "./ShareCodesSection";
import { GalleryView } from "@/components/gallery/GalleryView";
import { ProjectMembers } from "./ProjectMembers";

export function ProjectDetailClient() {
  const {
    projectId,
    user,
    authLoading,
    authError,
    retry,
    projectQuery,
    isNotFound,
    enabled,
  } = useProjectGate();

  const codesQuery = useQuery<ShareCode[]>({
    queryKey: ["project-codes", projectId],
    queryFn: ({ signal }) =>
      apiFetch<ShareCode[]>(`/api/projects/${projectId}/codes`, { signal }),
    enabled:
      enabled && !!projectQuery.data && projectQuery.data.role !== "viewer",
  });

  if (authError) {
    return <ErrorScreen message="세션을 확인하지 못했습니다" onRetry={retry} />;
  }

  if (isNotFound) {
    return (
      <NotFoundScreen
        title="프로젝트를 찾을 수 없습니다"
        actionHref="/dashboard"
        actionLabel="대시보드로 돌아가기"
      />
    );
  }

  if (authLoading || !user || projectQuery.isPending) {
    return <LoadingScreen />;
  }

  if (projectQuery.isError) {
    return (
      <ErrorScreen
        message="프로젝트를 불러오지 못했습니다"
        error={projectQuery.error}
        onRetry={() => {
          void projectQuery.refetch();
          void codesQuery.refetch();
        }}
      />
    );
  }

  const project = projectQuery.data;

  return (
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link
            href="/dashboard"
            className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
          >
            ← 대시보드
          </Link>
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50 truncate max-w-xs">
            {project.title}
          </h1>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8 flex flex-col gap-8">
        {/* 1. 편집 섹션 */}
        {project.role !== "viewer" && (
          <ProjectEditSection key={project.id} project={project} />
        )}

        {/* 2. 공유 코드 관리 */}
        {project.role !== "viewer" &&
          (codesQuery.isPending ? (
            <p>공유 코드를 불러오는 중...</p>
          ) : codesQuery.isError ? (
            <ErrorScreen
              compact
              message="공유 코드를 불러오지 못했습니다"
              error={codesQuery.error}
              onRetry={() => void codesQuery.refetch()}
            />
          ) : (
            <ShareCodesSection project={project} codes={codesQuery.data} />
          ))}

        {(!project.role || project.role === "owner") && (
          <ProjectMembers projectId={project.id} />
        )}

        {/* 3. 셀렉 결과 (셀렉용 프로젝트만) */}
        {project.purpose === "select" && (
          <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">
                  셀렉 결과
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  게스트가 부여한 좋아요와 별점을 이미지별로 확인할 수 있습니다.
                </p>
              </div>
              <Link
                href={`/projects/${projectId}/selections`}
                className="shrink-0 rounded-full bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
              >
                결과 보기
              </Link>
            </div>
          </section>
        )}

        {/* 4. 갤러리 미리보기 */}
        <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 overflow-hidden">
          <div className="border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">
              갤러리 미리보기
            </h2>
          </div>
          <div className="h-[700px] flex flex-col">
            <GalleryView
              key={`${project.id}:${project.folderId}:${project.resourceKey ?? ""}:${project.folderVersion ?? 1}`}
              listEndpoint={`/api/projects/${projectId}/files`}
              rawEndpointBase={`/api/projects/${projectId}/files`}
              queryKey={[
                "project-files",
                projectId,
                project.folderId,
                project.resourceKey,
                project.folderVersion,
              ]}
              mode={project.purpose}
              isOwner
              canDownload={project.role !== "viewer"}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
