"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { apiFetch } from "@/lib/api/client";
import { localDateTime } from "@/lib/datetime";
import { updateWithDownloadConfirmation } from "@/lib/api/update-permissions";
import { projectPermissions, type Project as ProjectModel } from "@/types/api";

export interface ShareCode {
  id: string;
  code: string;
  memo: string | null;
  expiresAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  allowDownload?: boolean | null;
  allowSelection?: boolean | null;
  maxUses?: number | null;
  useCount?: number;
  maxSelections?: number | null;
  submittedAt?: string | null;
  lastActiveAt?: string | null;
  selectionCount?: number;
}
interface Project
  extends Pick<ProjectModel, "purpose" | "allowSelection" | "allowDownload"> {
  id: string;
  slug: string;
}

function CodeEditor({
  projectId,
  permissions,
  initial,
  batch,
  onClose,
  triggerRef,
}: {
  projectId: string;
  permissions: { allowSelection: boolean; allowDownload: boolean };
  initial?: ShareCode;
  batch: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const queryClient = useQueryClient();
  const ref = useRef<HTMLFormElement>(null);
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [expiry, setExpiry] = useState(localDateTime(initial?.expiresAt));
  const [permanent, setPermanent] = useState(!initial?.expiresAt);
  const [selection, setSelection] = useState(
    initial?.allowSelection == null
      ? "default"
      : initial.allowSelection
        ? "yes"
        : "no",
  );
  const [download, setDownload] = useState(
    initial?.allowDownload == null
      ? "default"
      : initial.allowDownload
        ? "yes"
        : "no",
  );
  const [uses, setUses] = useState(initial?.maxUses?.toString() ?? "");
  const [limit, setLimit] = useState(initial?.maxSelections?.toString() ?? "");
  const save = useMutation({
    mutationFn: async () => {
      if (!permanent && (!expiry || Date.parse(expiry) <= Date.now()))
        throw new Error("만료일은 현재보다 이후여야 합니다.");
      const recipients = memo
        .split("\n")
        .map((name) => name.trim())
        .filter(Boolean);
      if (batch && (recipients.length < 1 || recipients.length > 50))
        throw new Error("수신자는 1~50명까지 입력해 주세요.");
      const payload = {
        memo: memo.trim() || null,
        recipients: batch ? recipients : undefined,
        expiresAt: permanent ? null : new Date(expiry).toISOString(),
        allowDownload: download === "default" ? null : download === "yes",
        allowSelection: selection === "default" ? null : selection === "yes",
        maxUses: uses ? Number(uses) : null,
        maxSelections: limit ? Number(limit) : null,
      };
      if (initial)
        return updateWithDownloadConfirmation(
          `/api/projects/${projectId}/codes/${initial.id}`,
          payload,
        );
      return apiFetch(
        `/api/projects/${projectId}/codes${batch ? "/batch" : ""}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: async (result) => {
      if (result === null) {
        setSelection(
          initial?.allowSelection == null
            ? "default"
            : initial.allowSelection
              ? "yes"
              : "no",
        );
        setDownload(
          initial?.allowDownload == null
            ? "default"
            : initial.allowDownload
              ? "yes"
              : "no",
        );
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ["project-codes", projectId],
      });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      onClose();
    },
  });
  const close = useCallback(() => {
    if (!save.isPending) onClose();
  }, [onClose, save.isPending]);
  useModalA11y({ ref, onClose: close, triggerRef });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={initial ? "공유 코드 편집" : "새 공유 코드 발급"}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="max-h-[90vh] w-full max-w-md space-y-4 overflow-auto rounded-xl bg-white p-6 dark:bg-zinc-900"
      >
        <h3 className="font-semibold">
          {initial
            ? "공유 코드 편집"
            : batch
              ? "수신자별 코드 일괄 발급"
              : "새 공유 코드 발급"}
        </h3>
        <label className="block text-sm">
          {batch ? "수신자 이름 (한 줄에 한 명)" : "메모 (선택)"}
          {batch ? (
            <textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={4}
              required
              className="mt-1 w-full rounded border bg-transparent p-2"
            />
          ) : (
            <input
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              maxLength={120}
              className="mt-1 min-h-11 w-full rounded border bg-transparent p-2"
            />
          )}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={permanent}
            onChange={(e) => setPermanent(e.target.checked)}
          />
          영구 (만료 없음)
        </label>
        {!permanent && (
          <input
            type="datetime-local"
            aria-label="만료 일시"
            required
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            className="min-h-11 w-full rounded border bg-transparent p-2"
          />
        )}
        <label className="block text-sm">
          셀렉 권한
          <select
            aria-label="셀렉 권한"
            value={selection}
            onChange={(event) => setSelection(event.target.value)}
            className="mt-1 min-h-11 w-full rounded border bg-transparent p-2"
          >
            <option value="default">프로젝트 권한에 따름</option>
            <option value="yes" disabled={!permissions.allowSelection}>
              허용
            </option>
            <option value="no">차단</option>
          </select>
          {!permissions.allowSelection && (
            <span className="text-xs text-zinc-500">
              현재 프로젝트에서 셀렉이 차단되어 있습니다.
            </span>
          )}
        </label>
        <label className="block text-sm">
          원본 다운로드
          <select
            aria-label="원본 다운로드"
            value={download}
            onChange={(e) => setDownload(e.target.value)}
            className="mt-1 min-h-11 w-full rounded border bg-transparent p-2"
          >
            <option value="default">프로젝트 권한에 따름</option>
            <option value="yes" disabled={!permissions.allowDownload}>
              허용
            </option>
            <option value="no">차단</option>
          </select>
          {!permissions.allowDownload && (
            <span className="text-xs text-zinc-500">
              현재 프로젝트에서 다운로드가 차단되어 있습니다.
            </span>
          )}
        </label>
        <label className="block text-sm">
          최대 입장 횟수 (비우면 무제한)
          <input
            type="number"
            min={1}
            max={1000000}
            value={uses}
            onChange={(e) => setUses(e.target.value)}
            className="mt-1 min-h-11 w-full rounded border bg-transparent p-2"
          />
        </label>
        <p className="text-xs text-zinc-500">
          새 브라우저에서 코드 인증에 성공할 때 차감합니다. 이미 입장한 세션은
          횟수를 추가로 사용하지 않습니다.
        </p>
        <label className="block text-sm">
          평가 가능 파일 수 (비우면 무제한)
          <input
            type="number"
            min={1}
            max={1000000}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            className="mt-1 min-h-11 w-full rounded border bg-transparent p-2"
          />
        </label>
        {save.isError && (
          <p role="alert" className="text-sm text-red-600">
            {save.error.message}
          </p>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            disabled={save.isPending}
            onClick={close}
            className="min-h-11 flex-1 rounded border"
          >
            취소
          </button>
          <button
            disabled={save.isPending}
            className="min-h-11 flex-1 rounded bg-blue-600 text-white disabled:opacity-50"
          >
            {save.isPending ? "처리 중…" : initial ? "저장" : "발급"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ShareLink({ url, onClose }: { url: string; onClose: () => void }) {
  const [qr, setQR] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void import("qrcode")
      .then((m) => m.toDataURL(url, { width: 240, margin: 4 }))
      .then((value) => {
        if (active) setQR(value);
      })
      .catch(() => {
        if (active)
          setMessage("QR을 만들지 못했습니다. 아래 링크를 복사해 주세요.");
      });
    return () => {
      active = false;
    };
  }, [url]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("링크가 복사되었습니다.");
    } catch {
      setMessage("아래 링크를 선택해 직접 복사해 주세요.");
    }
  }
  async function share() {
    if (!navigator.share) {
      await copy();
      return;
    }
    try {
      await navigator.share({ title: "snap-share 갤러리", url });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError"))
        setMessage("공유하지 못했습니다. 링크를 직접 복사해 주세요.");
    }
  }
  return (
    <div className="rounded-lg border p-4 text-sm">
      {qr && (
        // Locally generated data URL; no remote image optimization is needed.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={qr}
          width={240}
          height={240}
          alt="갤러리 공유 QR 코드"
          className="mx-auto"
        />
      )}
      <input
        aria-label="직접 복사할 공유 링크"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-11 w-full rounded border bg-transparent px-2"
      />
      <div className="flex flex-wrap gap-2">
        <button className="min-h-11 px-2 underline" onClick={() => void copy()}>
          링크 복사
        </button>
        <button
          className="min-h-11 px-2 underline"
          onClick={() => void share()}
        >
          기기에서 공유
        </button>
        <button className="min-h-11 px-2" onClick={onClose}>
          공유 닫기
        </button>
      </div>
      <p role="status">{message}</p>
    </div>
  );
}

export function ShareCodesSection({
  project,
  codes,
}: {
  project: Project;
  codes: ShareCode[];
}) {
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<{
    initial?: ShareCode;
    batch: boolean;
  }>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shareId, setShareId] = useState<string>();
  const [copied, setCopied] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const upcoming = codes.flatMap((code) =>
      !code.revokedAt && code.expiresAt && Date.parse(code.expiresAt) > clock
        ? [Date.parse(code.expiresAt)]
        : [],
    );
    if (!upcoming.length) return;
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.min(
        2_147_483_647,
        Math.max(0, Math.min(...upcoming) - Date.now() + 1),
      ),
    );
    return () => clearTimeout(timer);
  }, [codes, clock]);
  const closeEditor = useCallback(() => setEditor(undefined), []);
  const action = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: unknown;
    }) =>
      apiFetch(`/api/projects/${project.id}/codes${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    onSuccess: async () => {
      setSelected(new Set());
      await queryClient.invalidateQueries({
        queryKey: ["project-codes", project.id],
      });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  function revoke(ids: string[]) {
    if (
      !window.confirm(
        `${ids.length}개 공유 코드를 회수할까요? 기존 입장도 종료됩니다.`,
      )
    )
      return;
    action.mutate({ path: "/revoke", method: "POST", body: { codeIds: ids } });
  }
  function shareUrl(code: ShareCode) {
    return `${window.location.origin}/s/${project.slug}?code=${encodeURIComponent(code.code)}`;
  }
  async function copy(code: ShareCode) {
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      setCopied(code.id);
    } catch {
      setShareId(code.id);
      setActionError("아래 링크를 선택해 직접 복사해 주세요.");
    }
  }
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">공유 코드</h2>
        <div className="flex gap-2">
          <button
            ref={triggerRef}
            className="min-h-11 rounded bg-blue-600 px-3 text-sm text-white"
            onClick={() => setEditor({ batch: false })}
          >
            + 새 코드 발급
          </button>
          <button
            className="min-h-11 rounded border px-3 text-sm"
            onClick={() => setEditor({ batch: true })}
          >
            수신자별 일괄 발급
          </button>
        </div>
      </div>
      <p className="my-3 text-xs text-zinc-500">
        한 사람에게 하나의 코드를 전달하세요. 같은 코드를 함께 쓰면 평가도 함께
        수정됩니다. 완료 알림은 앱 안에서 확인하며 메시지를 자동 발송하지
        않습니다.
      </p>
      {selected.size > 0 && (
        <button
          disabled={action.isPending || selected.size > 50}
          className="mb-3 min-h-11 px-3 text-sm text-red-600"
          onClick={() => revoke([...selected])}
        >
          선택 {selected.size}개 회수
        </button>
      )}
      {(action.isError || actionError) && (
        <p role="alert" className="my-2 text-sm text-red-600">
          {action.error?.message ?? actionError}
        </p>
      )}
      {codes.length === 0 ? (
        <p className="text-sm text-zinc-500">아직 공유 코드가 없습니다.</p>
      ) : (
        <ul className="space-y-3">
          {codes.map((code) => {
            const status = code.revokedAt
              ? "취소됨"
              : code.expiresAt && Date.parse(code.expiresAt) <= clock
                ? "만료"
                : "활성";
            return (
              <li key={code.id} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      aria-label={`${code.memo || code.code} 코드 선택`}
                      type="checkbox"
                      disabled={!!code.revokedAt}
                      checked={selected.has(code.id)}
                      onChange={(e) =>
                        setSelected((old) => {
                          const next = new Set(old);
                          if (e.target.checked) next.add(code.id);
                          else next.delete(code.id);
                          return next;
                        })
                      }
                    />
                    <code>{code.code}</code>
                  </label>
                  <span>{status}</span>
                  <strong>{code.memo}</strong>
                  <button
                    disabled={action.isPending}
                    className="min-h-11 px-2 underline"
                    onClick={() => setEditor({ initial: code, batch: false })}
                  >
                    편집
                  </button>
                  {status === "활성" && (
                    <>
                      <button
                        className="min-h-11 px-2 underline"
                        onClick={() => void copy(code)}
                      >
                        {copied === code.id ? "복사됨!" : "링크 복사"}
                      </button>
                      <button
                        className="min-h-11 px-2 underline"
                        onClick={() => setShareId(code.id)}
                      >
                        QR·공유
                      </button>
                      <button
                        disabled={action.isPending}
                        className="min-h-11 px-2 text-red-600"
                        onClick={() => revoke([code.id])}
                      >
                        회수
                      </button>
                    </>
                  )}
                  {code.submittedAt && !code.revokedAt && (
                    <button
                      disabled={action.isPending}
                      className="min-h-11 px-2 underline"
                      onClick={() => {
                        if (
                          window.confirm(
                            "이 수신자가 평가를 다시 수정하도록 열까요?",
                          )
                        )
                          action.mutate({
                            path: `/${code.id}/reopen`,
                            method: "POST",
                          });
                      }}
                    >
                      평가 재개
                    </button>
                  )}
                </div>
                <p className="text-xs text-zinc-500">
                  {code.expiresAt
                    ? `만료: ${new Date(code.expiresAt).toLocaleString("ko-KR")}`
                    : "만료 없음"}{" "}
                  · 입장 {code.useCount ?? 0}
                  {code.maxUses ? `/${code.maxUses}` : "회"} · 평가{" "}
                  {code.selectionCount ?? 0}
                  {code.maxSelections ? `/${code.maxSelections}` : "개"} ·{" "}
                  {code.submittedAt ? "최종 제출됨" : "초안"} ·{" "}
                  {code.lastActiveAt
                    ? `최근 활동 ${new Date(code.lastActiveAt).toLocaleString("ko-KR")}`
                    : "미접속"}
                </p>
                {shareId === code.id && (
                  <ShareLink
                    url={shareUrl(code)}
                    onClose={() => setShareId(undefined)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {action.isPending && (
        <p role="status" className="mt-2 text-sm">
          처리 중…
        </p>
      )}
      {editor && (
        <CodeEditor
          projectId={project.id}
          permissions={projectPermissions(project)}
          initial={editor.initial}
          batch={editor.batch}
          onClose={closeEditor}
          triggerRef={triggerRef}
        />
      )}
    </section>
  );
}
