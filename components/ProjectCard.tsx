"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { projectPermissions, type Project } from "@/types/api";
import type { ListImagesResult } from "@/types/drive";
import { ImagePreview } from "@/components/gallery/ImagePreview";
import { Archive, ArchiveRestore, Copy, FolderOpen, Star } from "lucide-react";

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
  const permissions = projectPermissions(project);
  const status =
    lifecycle === "archived"
      ? "보관됨"
      : lifecycle === "trashed"
        ? "휴지통"
        : project.sharingPaused
          ? "공유 중지"
          : "진행 중";
  return (
    <article
      ref={ref}
      className="card group flex flex-col overflow-hidden transition-shadow hover:shadow-lift"
    >
      <Link
        href={
          project.role === "viewer"
            ? `/projects/${project.id}/selections`
            : `/projects/${project.id}`
        }
        className="flex flex-1 flex-col rounded-t-2xl focus-visible:outline-offset-[-2px]"
      >
        <div className="relative flex aspect-[16/10] items-center justify-center overflow-hidden bg-zinc-100 dark:bg-zinc-800">
          {cover ? (
            <ImagePreview
              src={cover.thumbnailUrl}
              fallbackSrc={cover.fullUrl}
              alt=""
              lazy
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <FolderOpen
              className="size-10 text-zinc-300 dark:text-zinc-600"
              strokeWidth={1.5}
            />
          )}
          <span
            aria-hidden="true"
            className={`absolute top-3 left-3 rounded-full px-2.5 py-1 text-xs font-medium shadow-sm backdrop-blur-md ${
              status === "진행 중"
                ? "bg-white/85 text-emerald-700 dark:bg-zinc-900/80 dark:text-emerald-300"
                : "bg-white/85 text-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-300"
            }`}
          >
            <span
              className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${
                status === "진행 중" ? "bg-emerald-500" : "bg-zinc-400"
              }`}
            />
            {status}
          </span>
        </div>
        <div className="flex flex-1 flex-col p-4 sm:p-5">
          <h2 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {project.title}
          </h2>{" "}
          <p className="mt-2 flex flex-wrap gap-1.5">
            {permissions.allowSelection && (
              <span className="badge badge-brand">셀렉 허용</span>
            )}{" "}
            {permissions.allowDownload && (
              <span className="badge badge-neutral">다운로드 허용</span>
            )}{" "}
            <span className="badge badge-neutral">
              {project.shareMode === "private" ? "비공개 연결" : "공개 링크"}
            </span>{" "}
            <span className="sr-only">{status}</span>
          </p>
          {(permissions.allowSelection || !!project.selectionCount) && (
            <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">
              최종 제출{" "}
              <strong className="font-semibold text-zinc-900 dark:text-zinc-50">
                {project.submittedCount ?? 0}/{project.codeCount ?? 0}명
              </strong>{" "}
              · 평가된 파일{" "}
              <strong className="font-semibold text-zinc-900 dark:text-zinc-50">
                {project.selectionCount ?? 0}개
              </strong>
            </p>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-xs text-zinc-500 dark:text-zinc-400">
            {files.data && (
              <span>
                직속 미디어 {files.data.images.length}
                {files.data.nextPageToken ? "+" : ""}개 · 하위 폴더 제외
              </span>
            )}
            {files.isError && (
              <span className="text-amber-700 dark:text-amber-400">
                Drive 상태 확인 필요
              </span>
            )}
            <time className="ml-auto" dateTime={project.updatedAt}>
              {new Date(project.updatedAt).toLocaleDateString("ko-KR")}
            </time>
          </div>
        </div>
      </Link>
      <div className="flex items-center gap-1 border-t border-zinc-100 px-2 dark:border-zinc-800">
        <button
          className="btn btn-ghost btn-icon"
          aria-label={`${project.title} 즐겨찾기`}
          aria-pressed={!!project.favorite}
          disabled={action.isPending}
          onClick={() => action.mutate("favorite")}
        >
          <Star
            className={`size-[18px] ${
              project.favorite ? "fill-amber-400 text-amber-500" : ""
            }`}
          />
        </button>
        {owner && (
          <div className="ml-auto flex items-center">
            {lifecycle === "active" ? (
              <button
                className="btn btn-ghost px-3"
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
                <Archive className="size-4" />
                보관
              </button>
            ) : (
              <button
                className="btn btn-ghost px-3"
                disabled={action.isPending}
                onClick={() => action.mutate("restore")}
              >
                <ArchiveRestore className="size-4" />
                복원
              </button>
            )}
            <button
              className="btn btn-ghost px-3"
              disabled={action.isPending}
              onClick={() => action.mutate("duplicate")}
            >
              <Copy className="size-4" />
              설정 복제
            </button>
          </div>
        )}
      </div>
      {action.isError && (
        <p role="alert" className="alert alert-error mx-3 mb-3">
          {action.error.message}
        </p>
      )}
    </article>
  );
}
