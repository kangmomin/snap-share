"use client";

import { useMutation } from "@tanstack/react-query";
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
    <div className="rounded-lg border p-3 text-sm">
      <button
        type="button"
        className="min-h-11 px-2 underline disabled:opacity-50"
        disabled={!folderUrl.trim() || diagnosis.isPending}
        onClick={() => diagnosis.mutate()}
      >
        {diagnosis.isPending ? "폴더 확인 중…" : "폴더 연결 미리 확인"}
      </button>
      <p className="text-xs text-zinc-500">
        파일을 변경하거나 업로드하지 않고 폴더와 미리보기 상태를 확인합니다.
      </p>
      {diagnosis.isError && (
        <p role="alert" className="mt-2 text-red-600">
          {diagnosis.error.message}
        </p>
      )}
      {result && (
        <p role="status" className="mt-2">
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
