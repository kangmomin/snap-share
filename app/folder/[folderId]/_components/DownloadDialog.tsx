"use client";

import { useState, useCallback } from "react";
import JSZip from "jszip";

interface DownloadDialogProps {
  selectedIds: string[];
  onClose: () => void;
}

type DownloadStatus = "idle" | "downloading" | "zipping" | "done" | "error";

export default function DownloadDialog({ selectedIds, onClose }: DownloadDialogProps) {
  const [status, setStatus] = useState<DownloadStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const downloadAsZip = useCallback(async () => {
    setStatus("downloading");
    setProgress(0);
    setErrorMsg(null);

    try {
      const zip = new JSZip();

      for (let i = 0; i < selectedIds.length; i++) {
        const id = selectedIds[i];
        const res = await fetch(`/api/files/${id}/raw`);
        if (!res.ok) throw new Error(`파일 다운로드 실패: ${id}`);

        const blob = await res.blob();
        // Content-Disposition 헤더에서 파일명 추출 시도
        const cd = res.headers.get("content-disposition") ?? "";
        const nameMatch = cd.match(/filename\*=UTF-8''([^;]+)/);
        const filename = nameMatch
          ? decodeURIComponent(nameMatch[1])
          : `image_${i + 1}.jpg`;

        zip.file(filename, blob);
        setProgress(Math.round(((i + 1) / selectedIds.length) * 80));
      }

      setStatus("zipping");
      setProgress(85);

      const content = await zip.generateAsync(
        { type: "blob", compression: "DEFLATE", compressionOptions: { level: 3 } },
        (meta) => setProgress(85 + Math.round(meta.percent * 0.15))
      );

      // 다운로드 트리거
      const url = URL.createObjectURL(content);
      const a = document.createElement("a");
      a.href = url;
      a.download = "snap-share-images.zip";
      a.click();
      URL.revokeObjectURL(url);

      setStatus("done");
      setProgress(100);
    } catch (err) {
      setStatus("error");
      setErrorMsg((err as Error).message);
    }
  }, [selectedIds]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="다운로드 옵션"
    >
      {/* 오버레이 */}
      <div
        className="absolute inset-0 bg-black/50"
        onClick={status === "downloading" || status === "zipping" ? undefined : onClose}
      />

      <div className="relative w-full max-w-md rounded-t-2xl bg-white p-6 shadow-xl dark:bg-zinc-900 sm:rounded-2xl">
        <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          이미지 다운로드
        </h2>

        <p className="mb-4 text-sm text-zinc-500">
          선택된 이미지 {selectedIds.length}개를 다운로드합니다.
        </p>

        {/* 진행률 */}
        {(status === "downloading" || status === "zipping") && (
          <div className="mb-4">
            <div className="mb-1 flex justify-between text-xs text-zinc-500">
              <span>{status === "downloading" ? "다운로드 중..." : "압축 중..."}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {status === "done" && (
          <p className="mb-4 text-sm text-green-600">다운로드 완료!</p>
        )}

        {status === "error" && (
          <p className="mb-4 text-sm text-red-500">{errorMsg}</p>
        )}

        {/* 버튼 */}
        <div className="flex gap-3">
          {/* 개별 파일 다운로드 (첫 번째 파일만 또는 선택 단건 시) */}
          {selectedIds.length === 1 && status === "idle" && (
            <a
              href={`/api/files/${selectedIds[0]}/raw`}
              download
              className="flex-1 rounded-full border border-zinc-300 py-2 text-center text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              onClick={onClose}
            >
              개별 다운로드
            </a>
          )}

          {(status === "idle" || status === "error") && (
            <button
              onClick={downloadAsZip}
              className="flex-1 rounded-full bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              ZIP으로 다운로드
            </button>
          )}

          {status === "done" && (
            <button
              onClick={onClose}
              className="flex-1 rounded-full bg-zinc-900 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
            >
              닫기
            </button>
          )}
        </div>

        {status !== "downloading" && status !== "zipping" && status !== "done" && (
          <button
            onClick={onClose}
            className="mt-3 w-full rounded-full py-2 text-sm text-zinc-400 hover:text-zinc-600"
          >
            취소
          </button>
        )}
      </div>
    </div>
  );
}
