"use client";

import { useMutation } from "@tanstack/react-query";
import { FolderSearch } from "lucide-react";
import { apiFetch } from "@/lib/api/client";

interface Diagnosis {
  name: string;
  mediaCount: number;
  previewCount: number;
  folderCount: number;
  hasMore: boolean;
}
export function FolderDiagnosis({
  folderUrl,
  shareMode,
}: {
  folderUrl: string;
  shareMode: string;
}) {
  const diagnosis = useMutation({
    mutationFn: async () => ({
      key: `${folderUrl}:${shareMode}`,
      result: await apiFetch<Diagnosis>("/api/drive/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderUrl, shareMode }),
      }),
    }),
  });
  const result =
    diagnosis.data?.key === `${folderUrl}:${shareMode}`
      ? diagnosis.data.result
      : undefined;
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/60 p-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 dark:border-zinc-700 dark:bg-zinc-900/40">
      <button
        type="button"
        className="btn btn-secondary self-start"
        disabled={!folderUrl.trim() || diagnosis.isPending}
        onClick={() => diagnosis.mutate()}
      >
        <FolderSearch className="size-4" />
        {diagnosis.isPending ? "폴더 확인 중…" : "폴더 연결 미리 확인"}
      </button>
      <p className="field-hint sm:flex-1">
        파일을 변경하거나 업로드하지 않고 폴더와 미리보기 상태를 확인합니다.
      </p>
      {diagnosis.isError && (
        <p role="alert" className="alert alert-error mt-1 w-full">
          {diagnosis.error.message}
        </p>
      )}
      {result && (
        <p role="status" className="alert alert-success mt-1 w-full">
          {result.name} · 미디어 {result.mediaCount}개 · 미리보기{" "}
          {result.previewCount}개 · 하위 폴더 {result.folderCount}개
          {result.hasMore
            ? " (첫 50개 항목 기준, 더 있음)"
            : " (현재 폴더 기준)"}
        </p>
      )}
    </div>
  );
}
