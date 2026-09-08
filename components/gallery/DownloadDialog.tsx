"use client";

import {
  useState,
  useCallback,
  useRef,
  useEffect,
  type RefObject,
} from "react";
import {
  readDownloadBody,
  responseFileName,
  saveBlob,
  uniqueDownloadNames,
} from "@/lib/download";
import { fileURL, formatBytes } from "@/lib/media";
import type { DriveImage } from "@/types/drive";
import {
  beginDownloadSession,
  type DownloadSession,
} from "@/lib/download-session";
import { ApiError } from "@/lib/api/client";
import { generateZip } from "@/lib/zip";

interface DownloadDialogProps {
  selectedIds: string[];
  images?: DriveImage[];
  onClose: () => void;
  /** raw 파일 엔드포인트 베이스. 예: /api/projects/abc/files 또는 /api/s/<slug>/files */
  rawEndpointBase: string;
  /**
   * 다이얼로그 닫힘 시 포커스를 복귀시킬 트리거 요소.
   * a11y: 모달 닫힘 후 키보드 사용자가 흐름을 잃지 않도록 직전 트리거(다운로드 버튼)로 포커스 이동.
   */
  triggerRef?: RefObject<HTMLButtonElement | null>;
  minimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
}

type DownloadStatus =
  | "idle"
  | "downloading"
  | "zipping"
  | "done"
  | "error"
  | "cancelled"
  | "partial";

type DownloadMode = "zip" | "individual";

export function DownloadDialog({
  selectedIds,
  onClose,
  rawEndpointBase,
  triggerRef,
  images,
  minimized = false,
  onMinimizedChange,
}: DownloadDialogProps) {
  const [status, setStatus] = useState<DownloadStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<DownloadMode>("zip");
  const abortRef = useRef<AbortController | null>(null);
  const zipFiles = useRef(new Map<string, { blob: Blob; name: string }>());
  const downloadedIds = useRef(new Map<string, number>());
  const [zipCount, setZipCount] = useState(0);
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [transfers, setTransfers] = useState<
    Record<string, { bytes: number; total?: number; status: string }>
  >({});
  const [transferStarted, setTransferStarted] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [initialBytes, setInitialBytes] = useState(0);

  const saveZip = useCallback(
    async (
      controller: AbortController,
      checkPermission: () => Promise<void>,
    ) => {
      controller.signal.throwIfAborted();
      setStatus("zipping");
      const files = selectedIds.flatMap((id) => {
        const file = zipFiles.current.get(id);
        return file ? [file] : [];
      });
      const names = uniqueDownloadNames(files.map((file) => file.name));
      const content = await generateZip(
        files.map((file, index) => ({ ...file, name: names[index] })),
        controller.signal,
        (percent) => setProgress(80 + Math.round(percent * 0.2)),
      );
      controller.signal.throwIfAborted();
      await checkPermission();
      saveBlob(
        content,
        files.length === selectedIds.length
          ? "snap-share-images.zip"
          : "snap-share-images-partial.zip",
      );
      setStatus(files.length === selectedIds.length ? "done" : "partial");
      setProgress(100);
    },
    [selectedIds],
  );

  const runDownload = useCallback(
    async (partialZip = false) => {
      if (abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setStatus("downloading");
      setErrorMsg(null);
      setProgress(0);
      const started = Date.now();
      setTransferStarted(started);
      setElapsed(0);
      const initial = Object.fromEntries(
        selectedIds.map((id) => {
          const saved =
            mode === "zip"
              ? zipFiles.current.get(id)?.blob.size
              : downloadedIds.current.get(id);
          return [
            id,
            {
              bytes: saved ?? 0,
              total: saved,
              status:
                saved === undefined
                  ? "대기"
                  : mode === "zip"
                    ? "ZIP에 포함"
                    : "브라우저로 전달",
            },
          ];
        }),
      );
      setTransfers(initial);
      setInitialBytes(
        Object.values(initial).reduce((sum, item) => sum + item.bytes, 0),
      );
      let session: DownloadSession | undefined;
      try {
        session = await beginDownloadSession(rawEndpointBase, controller);
        if (partialZip) {
          await saveZip(controller, session.check);
          return;
        }
        const pending = selectedIds.filter((id) =>
          mode === "zip"
            ? !zipFiles.current.has(id)
            : !downloadedIds.current.has(id),
        );
        const failures: string[] = [];
        let cursor = 0;
        let completed = selectedIds.length - pending.length;
        const worker = async () => {
          while (cursor < pending.length) {
            controller.signal.throwIfAborted();
            const id = pending[cursor++];
            const image = images?.find((image) => image.id === id);
            let lastPaint = 0;
            setTransfers((old) => ({
              ...old,
              [id]: {
                bytes: 0,
                total: image?.size ? Number(image.size) : undefined,
                status: "수신 중",
              },
            }));
            try {
              const response = await fetch(
                image
                  ? fileURL(rawEndpointBase, image, "raw")
                  : `${rawEndpointBase}/${id}/raw`,
                {
                  signal: controller.signal,
                  headers: { "X-Download-Id": session!.id },
                },
              );
              if (!response.ok)
                throw new Error(`파일 다운로드 실패 (${response.status})`);
              const blob = await readDownloadBody(
                response,
                controller.signal,
                (bytes, total) => {
                  if (Date.now() - lastPaint < 100 && bytes !== total) return;
                  lastPaint = Date.now();
                  setElapsed(lastPaint - started);
                  setTransfers((old) => ({
                    ...old,
                    [id]: {
                      bytes,
                      total: total ?? old[id]?.total,
                      status: "수신 중",
                    },
                  }));
                },
              );
              controller.signal.throwIfAborted();
              const name = responseFileName(
                response,
                image?.name ?? `${id}.jpg`,
              );
              if (mode === "zip") zipFiles.current.set(id, { blob, name });
              else {
                await session!.check();
                saveBlob(blob, uniqueDownloadNames([name])[0]);
                downloadedIds.current.set(id, blob.size);
              }
              setTransfers((old) => ({
                ...old,
                [id]: {
                  bytes: blob.size,
                  total: blob.size,
                  status: mode === "zip" ? "ZIP에 포함" : "브라우저로 전달",
                },
              }));
            } catch (err) {
              if (controller.signal.aborted) throw err;
              failures.push(id);
              setTransfers((old) => ({
                ...old,
                [id]: {
                  ...old[id],
                  bytes: old[id]?.bytes ?? 0,
                  status: "실패",
                },
              }));
            }
            completed++;
            setProgress(
              Math.round(
                (completed / selectedIds.length) * (mode === "zip" ? 80 : 100),
              ),
            );
            if (mode === "individual" && cursor < pending.length) {
              await new Promise<void>((resolve) => {
                const finish = () => {
                  clearTimeout(timer);
                  controller.signal.removeEventListener("abort", finish);
                  resolve();
                };
                const timer = setTimeout(finish, 200);
                controller.signal.addEventListener("abort", finish, {
                  once: true,
                });
              });
            }
          }
        };
        // At most three concurrent raw downloads balance latency and browser memory.
        await Promise.allSettled(
          Array.from(
            { length: mode === "zip" ? Math.min(3, pending.length) : 1 },
            worker,
          ),
        );
        controller.signal.throwIfAborted();
        setFailedIds(failures);
        setZipCount(zipFiles.current.size);
        if (failures.length) {
          setStatus("partial");
          setErrorMsg(
            `${failures.length}개 파일을 받지 못했습니다. 다시 시도하면 실패한 파일만 요청합니다.`,
          );
        } else if (mode === "zip") {
          await saveZip(controller, session.check);
        } else {
          setStatus("done");
          setProgress(100);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setStatus("cancelled");
          if (controller.signal.reason instanceof ApiError) {
            setErrorMsg(
              "권한 변경 또는 연결 종료로 다운로드가 중단되었습니다.",
            );
          } else if (
            controller.signal.reason instanceof Error &&
            controller.signal.reason.name !== "AbortError"
          ) {
            setErrorMsg("다운로드 권한을 확인하지 못해 작업을 중단했습니다.");
          }
        } else {
          setStatus("error");
          setErrorMsg(err instanceof Error ? err.message : "다운로드 실패");
        }
      } finally {
        await session?.finish();
        abortRef.current = null;
      }
    },
    [mode, rawEndpointBase, selectedIds, saveZip, images],
  );

  function changeMode(next: DownloadMode) {
    setMode(next);
    setStatus("idle");
    setErrorMsg(null);
    setFailedIds([]);
    setProgress(0);
    setTransfers({});
    setElapsed(0);
  }

  const handleStart = useCallback(() => {
    void runDownload();
  }, [runDownload]);

  const handleCancel = useCallback(() => {
    // 진행 중이면 abort, 아니면 그냥 닫기
    if (abortRef.current) {
      abortRef.current.abort();
    } else if (status !== "zipping") {
      onClose();
    }
  }, [status, onClose]);

  const inProgress = status === "downloading" || status === "zipping";
  const receivedBytes = Object.values(transfers).reduce(
    (sum, item) => sum + item.bytes,
    0,
  );
  const knownSizes = selectedIds.map(
    (id) =>
      transfers[id]?.total ??
      (images?.find((image) => image.id === id)?.size
        ? Number(images.find((image) => image.id === id)!.size)
        : undefined),
  );
  const totalBytes = knownSizes.every(
    (size) => size !== undefined && Number.isFinite(size),
  )
    ? knownSizes.reduce<number>((sum, size) => sum + (size ?? 0), 0)
    : undefined;
  const byteProgress =
    totalBytes && status === "downloading"
      ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100))
      : undefined;
  const newBytes = receivedBytes - initialBytes;
  const eta =
    totalBytes && elapsed > 1000 && newBytes > 0 && receivedBytes < totalBytes
      ? Math.ceil((totalBytes - receivedBytes) / (newBytes / (elapsed / 1000)))
      : undefined;

  // a11y: 마운트 시 다이얼로그 컨테이너로 포커스 이동, 닫힘 시 트리거로 복귀
  useEffect(() => {
    dialogRef.current?.focus();
    const previousTrigger = triggerRef?.current ?? null;
    const files = zipFiles.current;
    return () => {
      abortRef.current?.abort();
      files.clear();
      if (previousTrigger?.isConnected) previousTrigger.focus();
    };
  }, [triggerRef]);

  // a11y: ESC 닫기 + Tab/Shift+Tab 포커스 트랩 — 다이얼로그 내부에서만 포커스 순환
  useEffect(() => {
    if (minimized) return;
    dialogRef.current?.focus();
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
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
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
  }, [handleCancel, minimized]);

  if (minimized)
    return (
      <aside
        aria-label="다운로드 진행"
        className="fixed bottom-4 right-4 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl border bg-white p-4 shadow-xl dark:bg-zinc-900"
      >
        <p className="text-sm font-semibold">
          {inProgress
            ? "다운로드 진행 중"
            : status === "done"
              ? "다운로드 완료"
              : "다운로드 중단 또는 확인 필요"}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          {selectedIds.length}개 · {progress}% · {formatBytes(receivedBytes)}
        </p>
        {errorMsg && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {errorMsg}
          </p>
        )}
        <div className="mt-2 flex gap-2">
          <button
            className="min-h-11 rounded border px-3 text-sm"
            onClick={() => onMinimizedChange?.(false)}
          >
            상세 보기
          </button>
          <button className="min-h-11 px-3 text-sm" onClick={handleCancel}>
            {inProgress ? "중단" : "닫기"}
          </button>
        </div>
      </aside>
    );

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

        {inProgress && onMinimizedChange && (
          <button
            className="mb-3 min-h-11 rounded border px-3 text-sm"
            onClick={() => {
              onMinimizedChange(true);
              requestAnimationFrame(() => triggerRef?.current?.focus());
            }}
          >
            다운로드를 계속하며 갤러리 보기
          </button>
        )}

        <p className="mb-4 text-sm text-zinc-500">
          선택된 이미지 {selectedIds.length}개를 다운로드합니다.
        </p>
        <p className="mb-3 text-xs text-zinc-500">
          {totalBytes === undefined
            ? "전체 용량을 알 수 없습니다"
            : `예상 용량 ${formatBytes(totalBytes)}`}{" "}
          · ZIP은 브라우저 메모리를 사용합니다.
        </p>

        {/* 다운로드 방식 선택 (idle / error / cancelled 상태에서만) */}
        {(status === "idle" ||
          status === "error" ||
          status === "cancelled" ||
          status === "partial") && (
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
                onChange={() => changeMode("zip")}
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
                onChange={() => changeMode("individual")}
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
              <span>
                {status === "downloading" ? "다운로드 중..." : "압축 중..."}
              </span>
              <span>{byteProgress ?? progress}%</span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
              role="progressbar"
              aria-valuenow={byteProgress ?? progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="다운로드 진행률"
            >
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${byteProgress ?? progress}%` }}
              />
            </div>
            {transferStarted > 0 && (
              <p className="mt-2 text-xs text-zinc-500">
                수신 {formatBytes(receivedBytes)}
                {totalBytes !== undefined
                  ? ` / ${formatBytes(totalBytes)}`
                  : ""}
                {eta !== undefined ? ` · 약 ${eta}초 남음` : ""}
              </p>
            )}
          </div>
        )}

        {/* 상태 메시지 영역: aria-live 로 SR 즉시 안내 */}
        <div role="status" aria-live="polite">
          {status === "done" && (
            <p className="mb-4 text-sm text-green-600">
              브라우저에 다운로드를 전달했습니다.
            </p>
          )}

          {(status === "error" || status === "partial") && (
            <p className="mb-4 text-sm text-red-500">{errorMsg}</p>
          )}

          {status === "cancelled" && (
            <p className="mb-4 text-sm text-zinc-500">
              {errorMsg ?? "다운로드가 취소되었습니다."}
            </p>
          )}
        </div>
        {Object.keys(transfers).length > 0 && (
          <details className="mb-4 text-xs">
            <summary className="min-h-11 cursor-pointer py-3">
              파일별 전송 결과
            </summary>
            <ul className="max-h-40 overflow-auto">
              {selectedIds.map((id) => (
                <li key={id} className="py-1">
                  {images?.find((image) => image.id === id)?.name ?? id} ·{" "}
                  {transfers[id]?.status ?? "대기"} ·{" "}
                  {formatBytes(transfers[id]?.bytes ?? 0)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-zinc-500">
              완료 표시는 브라우저에 저장을 요청했다는 뜻입니다. 디스크 저장
              여부는 브라우저에서 확인해 주세요.
            </p>
          </details>
        )}

        {/* 버튼 */}
        <div className="flex gap-3">
          {(status === "idle" ||
            status === "error" ||
            status === "cancelled" ||
            status === "partial") && (
            <button
              onClick={handleStart}
              className="flex-1 rounded-full bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              {status === "partial"
                ? `실패한 ${failedIds.length}개 다시 시도`
                : mode === "zip"
                  ? "ZIP으로 다운로드"
                  : "개별 다운로드"}
            </button>
          )}

          {status === "partial" && mode === "zip" && zipCount > 0 && (
            <button
              onClick={() => void runDownload(true)}
              className="flex-1 rounded-full border px-3 py-2 text-sm"
            >
              받은 {zipCount}개만 ZIP 저장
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
