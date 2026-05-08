"use client";

import { useState, useCallback, useRef, useEffect, type RefObject } from "react";
import JSZip from "jszip";

interface DownloadDialogProps {
  selectedIds: string[];
  onClose: () => void;
  /** raw 파일 엔드포인트 베이스. 예: /api/projects/abc/files 또는 /api/s/<slug>/files */
  rawEndpointBase: string;
  /**
   * 다이얼로그 닫힘 시 포커스를 복귀시킬 트리거 요소.
   * a11y: 모달 닫힘 후 키보드 사용자가 흐름을 잃지 않도록 직전 트리거(다운로드 버튼)로 포커스 이동.
   */
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

type DownloadStatus =
  | "idle"
  | "downloading"
  | "zipping"
  | "done"
  | "error"
  | "cancelled";

type DownloadMode = "zip" | "individual";

export function DownloadDialog({
  selectedIds,
  onClose,
  rawEndpointBase,
  triggerRef,
}: DownloadDialogProps) {
  const [status, setStatus] = useState<DownloadStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<DownloadMode>("zip");
  // ZIP 진행 중 fetch 와 JSZip 작업을 중단하기 위한 컨트롤러
  const abortRef = useRef<AbortController | null>(null);
  // 개별 다운로드 모드는 AbortController 로 중단할 수 없는 동기 click 트리거이므로
  // 별도의 boolean ref 로 다음 iteration 진입 전 취소 여부를 확인한다.
  const cancelledRef = useRef<boolean>(false);
  // a11y: 다이얼로그 컨테이너 ref. 마운트 시 포커스 이동 + 포커스 트랩 기준점.
  const dialogRef = useRef<HTMLDivElement>(null);

  const downloadAsZip = useCallback(async () => {
    setStatus("downloading");
    setProgress(0);
    setErrorMsg(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const zip = new JSZip();

      for (let i = 0; i < selectedIds.length; i++) {
        if (controller.signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const id = selectedIds[i];
        const res = await fetch(`${rawEndpointBase}/${id}/raw`, {
          signal: controller.signal,
        });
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

      if (controller.signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      setStatus("zipping");
      setProgress(85);

      // JSZip 자체에는 cancel API 가 없으므로 generateAsync 진행 콜백에서 abort 시그널 확인 후 throw
      const content = await zip.generateAsync(
        { type: "blob", compression: "DEFLATE", compressionOptions: { level: 3 } },
        (meta) => {
          if (controller.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          setProgress(85 + Math.round(meta.percent * 0.15));
        }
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
      const error = err as Error;
      if (
        error.name === "AbortError" ||
        controller.signal.aborted
      ) {
        setStatus("cancelled");
      } else {
        setStatus("error");
        setErrorMsg(error.message);
      }
    } finally {
      abortRef.current = null;
    }
  }, [selectedIds, rawEndpointBase]);

  /**
   * 각 파일마다 동적 <a download> 를 생성/클릭해 순차 다운로드한다.
   * 200ms 간격을 두는 이유: 한 번에 다수의 다운로드를 트리거하면
   * 브라우저가 일부를 차단(특히 Chrome)하므로 약간의 간격이 필요하다.
   */
  const downloadIndividually = useCallback(async () => {
    setStatus("downloading");
    setProgress(0);
    setErrorMsg(null);
    cancelledRef.current = false;

    try {
      for (let i = 0; i < selectedIds.length; i++) {
        const id = selectedIds[i];
        const a = document.createElement("a");
        a.href = `${rawEndpointBase}/${id}/raw`;
        a.setAttribute("download", "");
        // Safari 등 일부 브라우저는 DOM 에 부착되어 있어야 click 동작
        document.body.appendChild(a);
        a.click();
        a.remove();

        setProgress(Math.round(((i + 1) / selectedIds.length) * 100));

        if (i < selectedIds.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          // 대기 후 취소 여부 확인 → 다음 iteration 진입 전 중단
          if (cancelledRef.current) {
            setStatus("cancelled");
            return;
          }
        }
      }

      setStatus("done");
      setProgress(100);
    } catch (err) {
      setStatus("error");
      setErrorMsg((err as Error).message);
    }
  }, [selectedIds, rawEndpointBase]);

  const handleStart = useCallback(() => {
    if (mode === "zip") void downloadAsZip();
    else void downloadIndividually();
  }, [mode, downloadAsZip, downloadIndividually]);

  const handleCancel = useCallback(() => {
    // 진행 중이면 abort, 아니면 그냥 닫기
    if (abortRef.current) {
      // ZIP 모드: AbortController 로 fetch/JSZip 중단
      abortRef.current.abort();
    } else if (status === "downloading") {
      // 개별 다운로드 모드: 진행 중이지만 abortRef 가 없는 경우
      // → cancelledRef 로 다음 iteration 진입을 막는다.
      cancelledRef.current = true;
      setStatus("cancelled");
    } else if (status !== "zipping") {
      onClose();
    }
  }, [status, onClose]);

  const inProgress = status === "downloading" || status === "zipping";

  // a11y: 마운트 시 다이얼로그 컨테이너로 포커스 이동, 닫힘 시 트리거로 복귀
  useEffect(() => {
    dialogRef.current?.focus();
    const previousTrigger = triggerRef?.current ?? null;
    return () => {
      // unmount 시점에 트리거가 여전히 DOM 에 있으면 포커스 복귀
      previousTrigger?.focus();
    };
  }, [triggerRef]);

  // a11y: ESC 닫기 + Tab/Shift+Tab 포커스 트랩 — 다이얼로그 내부에서만 포커스 순환
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        handleCancel();
        return;
      }
      if (e.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      // 다이얼로그 내부에서 포커스 가능한 요소만 추출 (disabled, tabindex=-1 제외)
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute("disabled"));

      if (focusables.length === 0) {
        // 포커스 가능한 요소가 없다면 컨테이너 자체에 포커스 유지
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        // Shift+Tab: 첫 요소(또는 컨테이너) → 마지막 요소로 순환
        if (active === first || active === dialog || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: 마지막 요소 → 첫 요소로 순환
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleCancel]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center outline-none"
      role="dialog"
      aria-modal="true"
      aria-label="다운로드 옵션"
    >
      {/* 오버레이 (진행 중에는 외부 클릭 무시) */}
      <div
        className="absolute inset-0 bg-black/50"
        onClick={inProgress ? undefined : onClose}
      />

      <div className="relative w-full max-w-md rounded-t-2xl bg-white p-6 shadow-xl dark:bg-zinc-900 sm:rounded-2xl">
        <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          이미지 다운로드
        </h2>

        <p className="mb-4 text-sm text-zinc-500">
          선택된 이미지 {selectedIds.length}개를 다운로드합니다.
        </p>

        {/* 다운로드 방식 선택 (idle / error / cancelled 상태에서만) */}
        {(status === "idle" || status === "error" || status === "cancelled") && (
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-200">
              다운로드 방식
            </legend>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
              <input
                type="radio"
                name="download-mode"
                value="zip"
                checked={mode === "zip"}
                onChange={() => setMode("zip")}
                className="mt-0.5"
              />
              <span className="text-sm">
                <span className="font-medium text-zinc-900 dark:text-zinc-50">
                  ZIP 한 파일
                </span>
                <span className="block text-xs text-zinc-500">
                  하나의 압축 파일로 받습니다 (권장)
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
              <input
                type="radio"
                name="download-mode"
                value="individual"
                checked={mode === "individual"}
                onChange={() => setMode("individual")}
                className="mt-0.5"
              />
              <span className="text-sm">
                <span className="font-medium text-zinc-900 dark:text-zinc-50">
                  개별 파일
                </span>
                <span className="block text-xs text-zinc-500">
                  파일을 하나씩 다운로드합니다. 브라우저 설정에 따라 차단될 수
                  있습니다.
                </span>
              </span>
            </label>
          </fieldset>
        )}

        {/* 진행률 */}
        {inProgress && (
          <div className="mb-4">
            <div className="mb-1 flex justify-between text-xs text-zinc-500">
              <span>{status === "downloading" ? "다운로드 중..." : "압축 중..."}</span>
              <span>{progress}%</span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="다운로드 진행률"
            >
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* 상태 메시지 영역: aria-live 로 SR 즉시 안내 */}
        <div role="status" aria-live="polite">
          {status === "done" && (
            <p className="mb-4 text-sm text-green-600">다운로드 완료!</p>
          )}

          {status === "error" && (
            <p className="mb-4 text-sm text-red-500">{errorMsg}</p>
          )}

          {status === "cancelled" && (
            <p className="mb-4 text-sm text-zinc-500">다운로드가 취소되었습니다.</p>
          )}
        </div>

        {/* 버튼 */}
        <div className="flex gap-3">
          {(status === "idle" ||
            status === "error" ||
            status === "cancelled") && (
            <button
              onClick={handleStart}
              className="flex-1 rounded-full bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              {mode === "zip" ? "ZIP으로 다운로드" : "개별 다운로드"}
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

        {/* 취소 버튼: 진행 중일 때도 노출되어야 abort 가능 */}
        {status !== "done" && (
          <button
            onClick={handleCancel}
            className="mt-3 w-full rounded-full py-2 text-sm text-zinc-600 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            취소
          </button>
        )}
      </div>
    </div>
  );
}
