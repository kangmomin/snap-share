"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { projectPermissions, type Project } from "@/types/api";
import type { ListImagesResult } from "@/types/drive";
import { ImagePreview } from "@/components/gallery/ImagePreview";

export function ProjectCard({ project }: { project: Project }) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const router = useRouter(),
    qc = useQueryClient();
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const files = useQuery({
    queryKey: ["project-card-files", project.id, project.folderVersion],
    queryFn: ({ signal }) =>
      apiFetch<ListImagesResult>(`/api/projects/${project.id}/files`, {
        signal,
      }),
    enabled: visible && project.lifecycle !== "trashed",
    retry: false,
  });
  const action = useMutation({
    mutationFn: async (
      kind: "favorite" | "archive" | "restore" | "duplicate",
    ) => {
      const path =
        kind === "favorite"
          ? "/favorite"
          : kind === "duplicate"
            ? "/duplicate"
            : "";
      const result = await apiFetch<Project>(
        `/api/projects/${project.id}${path}`,
        {
          method:
            kind === "favorite"
              ? "PUT"
              : kind === "duplicate"
                ? "POST"
                : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            kind === "favorite"
              ? { favorite: !project.favorite }
              : kind === "duplicate"
                ? {}
                : { lifecycle: kind === "archive" ? "archived" : "active" },
          ),
        },
      );
      if (kind === "duplicate") router.push(`/projects/${result.id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
  const lifecycle = project.lifecycle ?? "active";
  const owner = !project.role || project.role === "owner";
  const cover = files.data?.images[0];
  return (
    <article
      ref={ref}
      className="overflow-hidden rounded-xl border bg-white dark:bg-zinc-900"
    >
      <Link
        href={
          project.role === "viewer"
            ? `/projects/${project.id}/selections`
            : `/projects/${project.id}`
        }
        className="block p-4"
      >
        <div className="mb-3 flex h-36 items-center justify-center overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
          {cover ? (
            <ImagePreview
              src={cover.thumbnailUrl}
              fallbackSrc={cover.fullUrl}
              alt=""
              lazy
              className="h-full w-full object-cover"
            />
          ) : (
            <span aria-hidden="true">📁</span>
          )}
        </div>
        <h2 className="truncate font-semibold">{project.title}</h2>
        <p className="mt-1 text-xs text-zinc-500">
          {[
            projectPermissions(project).allowSelection && "셀렉 허용",
            projectPermissions(project).allowDownload && "다운로드 허용",
          ]
            .filter(Boolean)
            .join(" · ")}{" "}
          · {project.shareMode === "private" ? "비공개 연결" : "공개 링크"} ·{" "}
          {lifecycle === "archived"
            ? "보관됨"
            : lifecycle === "trashed"
              ? "휴지통"
              : project.sharingPaused
                ? "공유 중지"
                : "진행 중"}
        </p>
        {files.data && (
          <p className="mt-2 text-xs text-zinc-500">
            직속 미디어 {files.data.images.length}
            {files.data.nextPageToken ? "+" : ""}개 · 하위 폴더 제외
          </p>
        )}
        {files.isError && (
          <p className="mt-2 text-xs text-zinc-500">Drive 상태 확인 필요</p>
        )}
        {(projectPermissions(project).allowSelection ||
          !!project.selectionCount) && (
          <p className="mt-2 text-sm">
            최종 제출 {project.submittedCount ?? 0}/{project.codeCount ?? 0}명 ·
            평가된 파일 {project.selectionCount ?? 0}개
          </p>
        )}
        <time
          className="mt-2 block text-xs text-zinc-400"
          dateTime={project.updatedAt}
        >
          {new Date(project.updatedAt).toLocaleDateString("ko-KR")}
        </time>
      </Link>
      <div className="flex flex-wrap gap-2 border-t px-3 text-sm">
        <button
          className="min-h-11 px-2"
          aria-label={`${project.title} 즐겨찾기`}
          aria-pressed={!!project.favorite}
          disabled={action.isPending}
          onClick={() => action.mutate("favorite")}
        >
          {project.favorite ? "★" : "☆"}
        </button>
        {owner && (
          <>
            {lifecycle === "active" ? (
              <button
                className="min-h-11 px-2 underline"
                disabled={action.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "보관하면 게스트 접근이 중지됩니다. 보관할까요?",
                    )
                  )
                    action.mutate("archive");
                }}
              >
                보관
              </button>
            ) : (
              <button
                className="min-h-11 px-2 underline"
                disabled={action.isPending}
                onClick={() => action.mutate("restore")}
              >
                복원
              </button>
            )}
            <button
              className="min-h-11 px-2 underline"
              disabled={action.isPending}
              onClick={() => action.mutate("duplicate")}
            >
              설정 복제
            </button>
          </>
        )}
      </div>
      {action.isError && (
        <p role="alert" className="px-4 pb-3 text-sm text-red-600">
          {action.error.message}
        </p>
      )}
    </article>
  );
}
