"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Copy,
  Layers,
  Pencil,
  QrCode,
  RotateCcw,
  Share2,
  Users,
  X,
} from "lucide-react";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { apiFetch } from "@/lib/api/client";
import { localDateTime } from "@/lib/datetime";
import { updateWithDownloadConfirmation } from "@/lib/api/update-permissions";
import { projectPermissions, type Project as ProjectModel } from "@/types/api";
import type { VersionsResponse } from "./ProjectVersionsSection";

/** share_codes.version_ids 에서 기본 버전(프로젝트 폴더)을 가리키는 값 */
const PRIMARY_VERSION = "primary";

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
  /** null 이면 공개된 모든 버전, 배열이면 나열된 버전만 ("primary" = 기본 버전) */
  versionIds?: string[] | null;
}
interface Project extends Pick<
  ProjectModel,
  "purpose" | "allowSelection" | "allowDownload"
> {
  id: string;
  slug: string;
}

/** 기본 버전과 추가 버전을 표시 순서대로 나열한다 */
function versionOptions(versions: VersionsResponse) {
  return [
    { id: PRIMARY_VERSION, name: versions.primaryName, published: true },
    ...versions.versions,
  ];
}

function CodeEditor({
  projectId,
  permissions,
  versions,
  initial,
  batch,
  onClose,
  triggerRef,
}: {
  projectId: string;
  permissions: { allowSelection: boolean; allowDownload: boolean };
  versions: VersionsResponse;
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
  const options = versionOptions(versions);
  const [allVersions, setAllVersions] = useState(initial?.versionIds == null);
  const [chosenVersions, setChosenVersions] = useState(
    () => new Set(initial?.versionIds ?? options.map((option) => option.id)),
  );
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
      // 삭제된 버전은 서버가 이미 목록에서 뺐으므로 현재 버전만 보낸다.
      const versionIds = allVersions
        ? null
        : options
            .map((option) => option.id)
            .filter((id) => chosenVersions.has(id));
      if (versionIds?.length === 0)
        throw new Error("접근할 버전을 하나 이상 선택해 주세요.");
      const payload = {
        memo: memo.trim() || null,
        recipients: batch ? recipients : undefined,
        expiresAt: permanent ? null : new Date(expiry).toISOString(),
        allowDownload: download === "default" ? null : download === "yes",
        allowSelection: selection === "default" ? null : selection === "yes",
        maxUses: uses ? Number(uses) : null,
        maxSelections: limit ? Number(limit) : null,
        versionIds,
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
        setAllVersions(initial?.versionIds == null);
        setChosenVersions(
          new Set(initial?.versionIds ?? options.map((option) => option.id)),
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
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
        className="max-h-[90vh] w-full max-w-md space-y-4 overflow-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-lift outline-none dark:border-zinc-800 dark:bg-zinc-900"
      >
        <h3 className="section-title text-lg">
          {initial
            ? "공유 코드 편집"
            : batch
              ? "수신자별 코드 일괄 발급"
              : "새 공유 코드 발급"}
        </h3>
        <label className="field-label block">
          {batch ? "수신자 이름 (한 줄에 한 명)" : "메모 (선택)"}
          {batch ? (
            <textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={4}
              required
              className="input mt-1.5 w-full py-2.5 font-normal"
            />
          ) : (
            <input
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              maxLength={120}
              className="input mt-1.5 w-full font-normal"
            />
          )}
        </label>
        <label className="choice items-center text-sm font-medium text-zinc-800 dark:text-zinc-200">
          <input
            type="checkbox"
            className="size-4"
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
            className="input w-full"
          />
        )}
        <label className="field-label block">
          셀렉 권한
          <select
            aria-label="셀렉 권한"
            value={selection}
            onChange={(event) => setSelection(event.target.value)}
            className="input mt-1.5 w-full font-normal"
          >
            <option value="default">프로젝트 권한에 따름</option>
            <option value="yes" disabled={!permissions.allowSelection}>
              허용
            </option>
            <option value="no">차단</option>
          </select>
          {!permissions.allowSelection && (
            <span className="field-hint mt-1.5 block font-normal">
              현재 프로젝트에서 셀렉이 차단되어 있습니다.
            </span>
          )}
        </label>
        <label className="field-label block">
          원본 다운로드
          <select
            aria-label="원본 다운로드"
            value={download}
            onChange={(e) => setDownload(e.target.value)}
            className="input mt-1.5 w-full font-normal"
          >
            <option value="default">프로젝트 권한에 따름</option>
            <option value="yes" disabled={!permissions.allowDownload}>
              허용
            </option>
            <option value="no">차단</option>
          </select>
          {!permissions.allowDownload && (
            <span className="field-hint mt-1.5 block font-normal">
              현재 프로젝트에서 다운로드가 차단되어 있습니다.
            </span>
          )}
        </label>
        {(versions.versions.length > 0 || initial?.versionIds != null) && (
          <fieldset className="flex flex-col gap-2">
            <legend className="field-label mb-2">접근 가능한 버전</legend>
            <label className="choice items-center text-sm">
              <input
                type="radio"
                name="code-versions"
                className="size-4"
                checked={allVersions}
                onChange={() => setAllVersions(true)}
              />
              <span>
                공개된 모든 버전
                <span className="field-hint block">
                  나중에 추가하는 버전도 자동으로 볼 수 있습니다.
                </span>
              </span>
            </label>
            <label className="choice items-center text-sm">
              <input
                type="radio"
                name="code-versions"
                className="size-4"
                checked={!allVersions}
                onChange={() => setAllVersions(false)}
              />
              선택한 버전만
            </label>
            {!allVersions && (
              <div className="flex flex-col gap-1 pl-7">
                {options.map((option) => (
                  <label
                    key={option.id}
                    className="flex min-h-11 items-center gap-2.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={chosenVersions.has(option.id)}
                      onChange={(e) =>
                        setChosenVersions((old) => {
                          const next = new Set(old);
                          if (e.target.checked) next.add(option.id);
                          else next.delete(option.id);
                          return next;
                        })
                      }
                    />
                    {option.name}
                    {!option.published && (
                      <span className="field-hint">
                        비공개 — 공개 전에는 보이지 않음
                      </span>
                    )}
                  </label>
                ))}
                {!chosenVersions.has(PRIMARY_VERSION) && (
                  <span className="field-hint">
                    {versions.primaryName} 버전을 빼면 이 코드로는 평가와 최종
                    제출을 할 수 없습니다.
                  </span>
                )}
              </div>
            )}
          </fieldset>
        )}
        <label className="field-label block">
          최대 입장 횟수 (비우면 무제한)
          <input
            type="number"
            min={1}
            max={1000000}
            value={uses}
            onChange={(e) => setUses(e.target.value)}
            className="input mt-1.5 w-full font-normal"
          />
        </label>
        <p className="field-hint -mt-2">
          새 브라우저에서 코드 인증에 성공할 때 차감합니다. 이미 입장한 세션은
          횟수를 추가로 사용하지 않습니다.
        </p>
        <label className="field-label block">
          평가 가능 파일 수 (비우면 무제한)
          <input
            type="number"
            min={1}
            max={1000000}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            className="input mt-1.5 w-full font-normal"
          />
        </label>
        {save.isError && (
          <p role="alert" className="alert alert-error">
            {save.error.message}
          </p>
        )}
        <div className="flex gap-3 pt-2">
          <button
            type="button"
            disabled={save.isPending}
            onClick={close}
            className="btn btn-secondary flex-1"
          >
            취소
          </button>
          <button disabled={save.isPending} className="btn btn-primary flex-1">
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
    <div className="mt-3 space-y-3 rounded-xl border bg-zinc-50 p-4 text-sm dark:bg-zinc-950/40">
      {qr && (
        // Locally generated data URL; no remote image optimization is needed.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={qr}
          width={240}
          height={240}
          alt="갤러리 공유 QR 코드"
          className="mx-auto rounded-lg border bg-white"
        />
      )}
      <input
        aria-label="직접 복사할 공유 링크"
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="input w-full font-mono text-xs"
      />
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary" onClick={() => void copy()}>
          <Copy className="size-4" />
          링크 복사
        </button>
        <button className="btn btn-secondary" onClick={() => void share()}>
          <Share2 className="size-4" />
          기기에서 공유
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          <X className="size-4" />
          공유 닫기
        </button>
      </div>
      <p role="status" className="muted">
        {message}
      </p>
    </div>
  );
}

export function ShareCodesSection({
  project,
  codes,
  versions,
}: {
  project: Project;
  codes: ShareCode[];
  versions: VersionsResponse;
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
  function versionSummary(code: ShareCode) {
    if (code.versionIds == null) return undefined;
    const names = versionOptions(versions)
      .filter((option) => code.versionIds!.includes(option.id))
      .map((option) => option.name);
    return names.length ? names.join(", ") : "없음";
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
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title">공유 코드</h2>
        <div className="flex flex-wrap gap-2">
          <button
            ref={triggerRef}
            className="btn btn-primary"
            onClick={() => setEditor({ batch: false })}
          >
            + 새 코드 발급
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => setEditor({ batch: true })}
          >
            <Users className="size-4" />
            수신자별 일괄 발급
          </button>
        </div>
      </div>
      <p className="muted mt-2 mb-4">
        한 사람에게 하나의 코드를 전달하세요. 같은 코드를 함께 쓰면 평가도 함께
        수정됩니다. 완료 알림은 앱 안에서 확인하며 메시지를 자동 발송하지
        않습니다.
      </p>
      {selected.size > 0 && (
        <button
          disabled={action.isPending || selected.size > 50}
          className="btn btn-danger-ghost mb-3 -ml-2 px-3"
          onClick={() => revoke([...selected])}
        >
          <Ban className="size-4" />
          선택 {selected.size}개 회수
        </button>
      )}
      {(action.isError || actionError) && (
        <p role="alert" className="alert alert-error mb-3">
          {action.error?.message ?? actionError}
        </p>
      )}
      {codes.length === 0 ? (
        <p className="muted rounded-xl border border-dashed px-4 py-8 text-center">
          아직 공유 코드가 없습니다.
        </p>
      ) : (
        <ul className="space-y-3">
          {codes.map((code) => {
            const status = code.revokedAt
              ? "취소됨"
              : code.expiresAt && Date.parse(code.expiresAt) <= clock
                ? "만료"
                : "활성";
            return (
              <li
                key={code.id}
                className={
                  status === "활성"
                    ? "rounded-xl border p-4 text-sm"
                    : "rounded-xl border bg-zinc-50/70 p-4 text-sm dark:bg-zinc-950/30"
                }
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <label className="mr-1 flex min-h-11 items-center gap-2.5">
                    <input
                      className="size-4"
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
                    <code className="rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-sm font-semibold tracking-wide text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
                      {code.code}
                    </code>
                  </label>
                  <span
                    className={
                      status === "활성"
                        ? "badge badge-success"
                        : status === "만료"
                          ? "badge badge-warning"
                          : "badge badge-neutral"
                    }
                  >
                    {status}
                  </span>
                  <strong className="font-medium text-zinc-900 dark:text-zinc-100">
                    {code.memo}
                  </strong>
                  <div className="-mx-2 flex w-full flex-wrap items-center gap-x-0.5 sm:mx-0 sm:ml-auto sm:w-auto">
                    <button
                      disabled={action.isPending}
                      className="btn btn-ghost px-3"
                      onClick={() => setEditor({ initial: code, batch: false })}
                    >
                      <Pencil className="size-4" />
                      편집
                    </button>
                    {status === "활성" && (
                      <>
                        <button
                          className="btn btn-ghost px-3"
                          onClick={() => void copy(code)}
                        >
                          <Copy className="size-4" />
                          {copied === code.id ? "복사됨!" : "링크 복사"}
                        </button>
                        <button
                          className="btn btn-ghost px-3"
                          onClick={() => setShareId(code.id)}
                        >
                          <QrCode className="size-4" />
                          QR·공유
                        </button>
                        <button
                          disabled={action.isPending}
                          className="btn btn-danger-ghost px-3"
                          onClick={() => revoke([code.id])}
                        >
                          <Ban className="size-4" />
                          회수
                        </button>
                      </>
                    )}
                    {code.submittedAt && !code.revokedAt && (
                      <button
                        disabled={action.isPending}
                        className="btn btn-ghost px-3"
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
                        <RotateCcw className="size-4" />
                        평가 재개
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 tabular-nums dark:text-zinc-400">
                  {code.expiresAt
                    ? `만료: ${new Date(code.expiresAt).toLocaleString("ko-KR")}`
                    : "만료 없음"}{" "}
                  · 입장 {code.useCount ?? 0}
                  {code.maxUses ? `/${code.maxUses}` : "회"} · 평가{" "}
                  {code.selectionCount ?? 0}
                  {code.maxSelections ? `/${code.maxSelections}` : "개"} ·{" "}
                  <span
                    className={
                      code.submittedAt ? "badge badge-brand" : undefined
                    }
                  >
                    {code.submittedAt ? "최종 제출됨" : "초안"}
                  </span>{" "}
                  ·{" "}
                  {code.lastActiveAt
                    ? `최근 활동 ${new Date(code.lastActiveAt).toLocaleString("ko-KR")}`
                    : "미접속"}
                </p>
                {versionSummary(code) && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <Layers aria-hidden="true" className="size-3.5 shrink-0" />
                    접근 버전: {versionSummary(code)}
                  </p>
                )}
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
        <p role="status" className="muted mt-3">
          처리 중…
        </p>
      )}
      {editor && (
        <CodeEditor
          projectId={project.id}
          permissions={projectPermissions(project)}
          versions={versions}
          initial={editor.initial}
          batch={editor.batch}
          onClose={closeEditor}
          triggerRef={triggerRef}
        />
      )}
    </section>
  );
}
