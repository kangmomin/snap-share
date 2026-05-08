"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useModalA11y } from "@/lib/use-modal-a11y";

interface ShareCode {
  id: string;
  code: string;
  memo: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  revokedAt: Date | null;
}

interface Project {
  id: string;
  slug: string;
}

interface ShareCodesSectionProps {
  project: Project;
  initialCodes: ShareCode[];
}

interface IssueCodeDialogProps {
  memo: string;
  setMemo: (v: string) => void;
  expiresAt: string;
  setExpiresAt: (v: string) => void;
  isPermanent: boolean;
  setIsPermanent: (v: boolean) => void;
  isIssuing: boolean;
  issueError: string | null;
  onCancel: () => void;
  onSubmit: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

/**
 * 코드 발급 모달 — useModalA11y 호출을 hook 일관성 위해 별도 컴포넌트로 분리.
 * 모달이 마운트된 동안만 hook 이 살아있도록 보장.
 */
function IssueCodeDialog({
  memo,
  setMemo,
  expiresAt,
  setExpiresAt,
  isPermanent,
  setIsPermanent,
  isIssuing,
  issueError,
  onCancel,
  onSubmit,
  triggerRef,
}: IssueCodeDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y({ ref: dialogRef, onClose: onCancel, triggerRef });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onCancel} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="issue-code-title"
        className="relative rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900 w-full max-w-sm mx-4 outline-none"
      >
        <h3 id="issue-code-title" className="mb-4 font-semibold text-zinc-900 dark:text-zinc-50">새 공유 코드 발급</h3>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="issue-code-memo" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              메모 (선택)
            </label>
            <input
              id="issue-code-memo"
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 친구 공유용"
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              만료일
            </legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isPermanent}
                onChange={(e) => setIsPermanent(e.target.checked)}
              />
              영구 (만료 없음)
            </label>
            {!isPermanent && (
              <input
                type="datetime-local"
                aria-label="만료 일시"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            )}
          </fieldset>
        </div>

        {issueError && (
          <p role="alert" className="mt-3 text-sm text-red-500">
            {issueError}
          </p>
        )}

        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full border border-zinc-300 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isIssuing}
            className="flex-1 rounded-full bg-blue-600 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isIssuing ? "발급 중..." : "발급"}
          </button>
        </div>
      </div>
    </div>
  );
}

function getCodeStatus(code: ShareCode): "active" | "expired" | "revoked" {
  if (code.revokedAt) return "revoked";
  if (code.expiresAt && new Date(code.expiresAt) < new Date()) return "expired";
  return "active";
}

function buildShareUrl(slug: string, code: string): string {
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}/s/${slug}?code=${code}`;
}

export function ShareCodesSection({ project, initialCodes }: ShareCodesSectionProps) {
  const router = useRouter();
  const [codes, setCodes] = useState<ShareCode[]>(initialCodes);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);
  const [memo, setMemo] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [isPermanent, setIsPermanent] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  // 에러 노출 — convention §3.2: 에러 상태를 명시적으로 처리. 발급/취소/복사 실패 시 인라인 표기.
  const [issueError, setIssueError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // a11y: 모달 닫힘 시 포커스를 복귀시킬 발급 트리거 버튼 ref
  const issueTriggerRef = useRef<HTMLButtonElement>(null);

  const closeIssueModal = useCallback(() => {
    setShowIssueModal(false);
    setIssueError(null);
  }, []);

  async function handleIssue() {
    setIsIssuing(true);
    setIssueError(null);
    try {
      // datetime-local 값은 "YYYY-MM-DDTHH:mm" 형식 (timezone 없음).
      // zod z.string().datetime() 은 ISO 8601 with timezone 을 요구하므로 변환 필요.
      const expiresAtIso =
        !isPermanent && expiresAt
          ? new Date(expiresAt).toISOString()
          : null;

      const res = await fetch(`/api/projects/${project.id}/codes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memo: memo || undefined,
          expiresAt: expiresAtIso,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "코드 발급 실패");
      }
      const newCode = (await res.json()) as ShareCode;
      setCodes((prev) => [...prev, newCode]);
      setShowIssueModal(false);
      setMemo("");
      setExpiresAt("");
      setIsPermanent(true);
      router.refresh();
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : "코드 발급 실패");
    } finally {
      setIsIssuing(false);
    }
  }

  async function handleRevoke(codeId: string) {
    setActionError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/codes/${codeId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error("코드 취소 실패");
      }
      setCodes((prev) =>
        prev.map((c) =>
          c.id === codeId ? { ...c, revokedAt: new Date() } : c
        )
      );
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "코드 취소 실패");
    }
  }

  async function copyToClipboard(text: string, id: string) {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // 보안 정책(secure context 미충족)이나 권한 거부 등으로 clipboard 실패 시 사용자에게 노출
      setActionError("클립보드 복사 실패 — 브라우저 권한을 확인해 주세요.");
    }
  }

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">공유 코드</h2>
        <button
          ref={issueTriggerRef}
          type="button"
          onClick={() => setShowIssueModal(true)}
          className="rounded-full bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          + 새 코드 발급
        </button>
      </div>

      {actionError && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {actionError}
        </p>
      )}

      {codes.length === 0 ? (
        <p className="text-sm text-zinc-500">아직 공유 코드가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {codes.map((code) => {
            const status = getCodeStatus(code);
            const shareUrl = buildShareUrl(project.slug, code.code);
            return (
              <li
                key={code.id}
                className="flex flex-col gap-2 rounded-lg border border-zinc-100 p-3 dark:border-zinc-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="font-mono text-sm text-zinc-800 dark:text-zinc-200">
                        {code.code}
                      </code>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        status === "active"
                          ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                          : status === "expired"
                          ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                          : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800"
                      }`}>
                        {status === "active" ? "활성" : status === "expired" ? "만료" : "취소됨"}
                      </span>
                    </div>
                    {code.memo && (
                      <p className="text-xs text-zinc-500">{code.memo}</p>
                    )}
                    {code.expiresAt && (
                      <p className="text-xs text-zinc-400">
                        만료: {new Date(code.expiresAt).toLocaleString("ko-KR")}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {status === "active" && (
                      <>
                        <span role="status" aria-live="polite" className="sr-only">
                          {copied === code.id ? "링크가 클립보드에 복사되었습니다" : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(shareUrl, code.id)}
                          className="text-xs text-blue-600 hover:underline"
                        >
                          {copied === code.id ? "복사됨!" : "링크 복사"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevoke(code.id)}
                          className="text-xs text-red-500 hover:text-red-700"
                        >
                          취소
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* 코드 발급 모달 — a11y: focus trap + ESC + focus return */}
      {showIssueModal && (
        <IssueCodeDialog
          memo={memo}
          setMemo={setMemo}
          expiresAt={expiresAt}
          setExpiresAt={setExpiresAt}
          isPermanent={isPermanent}
          setIsPermanent={setIsPermanent}
          isIssuing={isIssuing}
          issueError={issueError}
          onCancel={closeIssueModal}
          onSubmit={handleIssue}
          triggerRef={issueTriggerRef}
        />
      )}
    </section>
  );
}
