"use client";

import Link from "next/link";
import { ArrowRight, Heart, Images } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useProjectGate } from "@/lib/api/use-project-gate";
import { AppHeader } from "@/components/AppHeader";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NotFoundScreen } from "@/components/NotFoundScreen";
import { ProjectEditSection } from "./ProjectEditSection";
import { ShareCodesSection, type ShareCode } from "./ShareCodesSection";
import { GalleryView } from "@/components/gallery/GalleryView";
import { ProjectMembers } from "./ProjectMembers";
import {
  ProjectVersionsSection,
  versionsQueryKey,
  type VersionsResponse,
} from "./ProjectVersionsSection";
import { VersionTabs } from "@/components/VersionTabs";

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

  const versionsQuery = useQuery<VersionsResponse>({
    queryKey: versionsQueryKey(projectId),
    queryFn: ({ signal }) =>
      apiFetch<VersionsResponse>(`/api/projects/${projectId}/versions`, {
        signal,
      }),
    enabled: enabled && !!projectQuery.data,
  });
  const [previewVersion, setPreviewVersion] = useState("");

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
  const versions = versionsQuery.data ?? {
    primaryName: project.primaryVersionName ?? "셀렉",
    versions: [],
  };
  // 삭제된 버전을 보고 있었다면 기본 버전으로 돌아간다.
  const activeVersion = versions.versions.some((v) => v.id === previewVersion)
    ? previewVersion
    : "";

  return (
    <div className="min-h-screen bg-background">
      <AppHeader
        back={{ href: "/dashboard", label: "대시보드" }}
        title={project.title}
        width="max-w-5xl"
      />

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* 1. 편집 섹션 */}
        {project.role !== "viewer" && (
          <ProjectEditSection key={project.id} project={project} />
        )}

        {/* 2. 공유 코드 관리 */}
        {project.role !== "viewer" &&
          (codesQuery.isPending ? (
            <p className="card muted p-5">공유 코드를 불러오는 중...</p>
          ) : codesQuery.isError ? (
            <ErrorScreen
              compact
              message="공유 코드를 불러오지 못했습니다"
              error={codesQuery.error}
              onRetry={() => void codesQuery.refetch()}
            />
          ) : (
            <ShareCodesSection
              project={project}
              codes={codesQuery.data}
              versions={versions}
            />
          ))}

        {project.role !== "viewer" && versionsQuery.data && (
          <ProjectVersionsSection
            projectId={project.id}
            versions={versionsQuery.data}
          />
        )}

        {(!project.role || project.role === "owner") && (
          <ProjectMembers projectId={project.id} />
        )}

        {/* 권한을 끈 뒤에도 기존 셀렉 결과를 확인할 수 있다. */}
        {
          <section className="card flex flex-col gap-4 bg-linear-to-br from-white to-brand-50/60 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 dark:from-zinc-900 dark:to-brand-950/30">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                <Heart className="size-5" />
              </span>
              <div>
                <h2 className="section-title">셀렉 결과</h2>
                <p className="muted mt-1">
                  게스트가 부여한 좋아요와 별점을 이미지별로 확인할 수 있습니다.
                </p>
              </div>
            </div>
            <Link
              href={`/projects/${projectId}/selections`}
              className="btn btn-primary shrink-0"
            >
              결과 보기
              <ArrowRight className="size-4" />
            </Link>
          </section>
        }

        {/* 4. 갤러리 미리보기 */}
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-100 px-5 py-3 dark:border-zinc-800">
            <div className="flex min-h-11 items-center gap-2">
              <Images className="size-4 text-zinc-400" />
              <h2 className="section-title">갤러리 미리보기</h2>
            </div>
            <VersionTabs
              className="-mx-1 px-1 sm:ml-auto"
              value={activeVersion}
              onChange={setPreviewVersion}
              tabs={[
                { id: "", name: versions.primaryName },
                ...versions.versions.map((v) => ({
                  id: v.id,
                  name: v.name,
                  hint: v.published ? undefined : "비공개",
                })),
              ]}
            />
          </div>
          <div className="flex h-[min(760px,calc(100dvh-8rem))] min-h-[480px] flex-col">
            <GalleryView
              key={`${project.id}:${project.folderId}:${project.resourceKey ?? ""}:${project.folderVersion ?? 1}:${activeVersion}`}
              version={activeVersion || undefined}
              listEndpoint={`/api/projects/${projectId}/files`}
              rawEndpointBase={`/api/projects/${projectId}/files`}
              queryKey={[
                "project-files",
                projectId,
                project.folderId,
                project.resourceKey,
                project.folderVersion,
              ]}
              isOwner
              canDownload={project.role !== "viewer"}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
