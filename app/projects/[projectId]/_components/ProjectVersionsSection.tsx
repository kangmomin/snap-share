"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  FolderTree,
  Layers,
  Link2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type { ProjectVersion } from "@/types/api";
import type { ListImagesResult } from "@/types/drive";

export interface VersionsResponse {
  primaryName: string;
  versions: ProjectVersion[];
}

export function versionsQueryKey(projectId: string) {
  return ["project-versions", projectId] as const;
}

/** 셀렉 / n차 보정 버전 관리 — 버전마다 Drive 폴더 링크 또는 루트의 하위 폴더를 연결한다 */
export function ProjectVersionsSection({
  projectId,
  versions,
}: {
  projectId: string;
  versions: VersionsResponse;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState("");
  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: versionsQueryKey(projectId) }),
      qc.invalidateQueries({ queryKey: ["project", projectId] }),
    ]);
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) =>
      apiFetch(`/api/projects/${projectId}/versions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      setEditing(undefined);
      await invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/projects/${projectId}/versions/${id}`, {
        method: "DELETE",
      }),
    onSuccess: invalidate,
  });
  const list = versions.versions;
  const busy = update.isPending || remove.isPending;

  function startEdit(id: string, current: string) {
    setEditing(id);
    setName(current);
  }
  function saveName(e: FormEvent, id: string) {
    e.preventDefault();
    update.mutate({ id, body: { name } });
  }
  // 이웃 버전과 position 을 맞바꿔 순서를 옮긴다.
  function move(index: number, delta: number) {
    const a = list[index];
    const b = list[index + delta];
    if (!a || !b) return;
    const pa = a.position === b.position ? index : a.position;
    const pb = a.position === b.position ? index + delta : b.position;
    update.mutate({ id: a.id, body: { position: pb } });
    update.mutate({ id: b.id, body: { position: pa } });
  }

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300">
            <Layers className="size-5" />
          </span>
          <div>
            <h2 className="section-title">버전</h2>
            <p className="field-hint mt-1">
              셀렉과 n차 보정본을 버전으로 나눠 공유합니다. 게스트는 하나의
              코드로 공개된 버전을 탭으로 전환해 봅니다. 평가와 최종 제출은 기본
              버전에서 진행됩니다.
            </p>
          </div>
        </div>
        {!adding && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setAdding(true)}
          >
            <Plus className="size-4" />
            버전 추가
          </button>
        )}
      </div>

      <ol className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-2 pl-4">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white dark:bg-white dark:text-zinc-900">
            1
          </span>
          {editing === "primary" ? (
            <NameForm
              value={name}
              onChange={setName}
              onSubmit={(e) => saveName(e, "primary")}
              onCancel={() => setEditing(undefined)}
              busy={busy}
            />
          ) : (
            <>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {versions.primaryName}
              </span>
              <span className="badge badge-neutral">기본 · 프로젝트 폴더</span>
              <button
                type="button"
                className="btn btn-ghost ml-auto px-3"
                disabled={busy}
                onClick={() => startEdit("primary", versions.primaryName)}
              >
                <Pencil className="size-4" />
                이름 변경
              </button>
            </>
          )}
        </li>
        {list.map((version, index) => (
          <li
            key={version.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-2 pl-4"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 ring-inset dark:bg-brand-950/60 dark:text-brand-200 dark:ring-brand-800">
              {index + 2}
            </span>
            {editing === version.id ? (
              <NameForm
                value={name}
                onChange={setName}
                onSubmit={(e) => saveName(e, version.id)}
                onCancel={() => setEditing(undefined)}
                busy={busy}
              />
            ) : (
              <>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {version.name}
                </span>
                <span className="badge badge-neutral">
                  {version.source === "link" ? (
                    <Link2 className="size-3" />
                  ) : (
                    <FolderTree className="size-3" />
                  )}
                  {version.source === "link" ? "Drive 링크" : "하위 폴더"}
                </span>
                {!version.published && (
                  <span className="badge badge-warning">비공개</span>
                )}
                <div className="-mx-2 flex w-full flex-wrap items-center sm:mx-0 sm:ml-auto sm:w-auto">
                  <label className="flex min-h-11 items-center gap-2 px-2 text-sm text-zinc-700 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={version.published}
                      disabled={busy}
                      aria-label={`${version.name} 게스트 공개`}
                      onChange={(e) =>
                        update.mutate({
                          id: version.id,
                          body: { published: e.target.checked },
                        })
                      }
                    />
                    공개
                  </label>
                  <label className="flex min-h-11 items-center gap-2 px-2 text-sm text-zinc-700 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={version.allowDownload}
                      disabled={busy}
                      aria-label={`${version.name} 다운로드 허용`}
                      onChange={(e) =>
                        update.mutate({
                          id: version.id,
                          body: { allowDownload: e.target.checked },
                        })
                      }
                    />
                    다운로드
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`${version.name} 위로`}
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`${version.name} 아래로`}
                    disabled={busy || index === list.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label={`${version.name} 이름 변경`}
                    disabled={busy}
                    onClick={() => startEdit(version.id, version.name)}
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-icon"
                    aria-label={`${version.name} 삭제`}
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `'${version.name}' 버전을 삭제할까요? Drive 파일은 삭제되지 않습니다.`,
                        )
                      )
                        remove.mutate(version.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ol>

      {(update.isError || remove.isError) && (
        <p role="alert" className="alert alert-error">
          {(update.error ?? remove.error)?.message}
        </p>
      )}

      {adding && (
        <AddVersionForm
          projectId={projectId}
          nextIndex={list.length + 2}
          onDone={async () => {
            setAdding(false);
            await invalidate();
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </section>
  );
}

function NameForm({
  value,
  onChange,
  onSubmit,
  onCancel,
  busy,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <form onSubmit={onSubmit} className="flex flex-1 flex-wrap gap-2">
      <input
        aria-label="버전 이름"
        value={value}
        maxLength={40}
        required
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        className="input min-w-0 flex-1"
      />
      <button className="btn btn-primary" disabled={busy || !value.trim()}>
        저장
      </button>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>
        취소
      </button>
    </form>
  );
}

function AddVersionForm({
  projectId,
  nextIndex,
  onDone,
  onCancel,
}: {
  projectId: string;
  nextIndex: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(`${nextIndex - 1}차 보정`);
  const [source, setSource] = useState<"link" | "subfolder">("link");
  const [folderUrl, setFolderUrl] = useState("");
  const [folderId, setFolderId] = useState("");
  const [published, setPublished] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);
  const folders = useQuery({
    queryKey: ["project-subfolders", projectId],
    queryFn: ({ signal }) =>
      apiFetch<ListImagesResult>(
        `/api/projects/${projectId}/files?pageSize=1000`,
        { signal },
      ),
    enabled: source === "subfolder",
    staleTime: 60_000,
  });
  const create = useMutation({
    mutationFn: () =>
      apiFetch(`/api/projects/${projectId}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          source,
          ...(source === "link" ? { folderUrl } : { folderId }),
          published,
          allowDownload,
        }),
      }),
    onSuccess: onDone,
  });
  const subfolders = folders.data?.folders ?? [];

  return (
    <form
      className="space-y-4 rounded-xl border border-brand-200 bg-brand-50/40 p-4 dark:border-brand-900/60 dark:bg-brand-950/20"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="version-name" className="field-label">
          버전 이름
        </label>
        <input
          id="version-name"
          value={name}
          maxLength={40}
          required
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 1차 보정"
          className="input"
        />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="field-label mb-2">사진 가져올 곳</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="choice items-center">
            <input
              type="radio"
              name="version-source"
              className="size-4"
              checked={source === "link"}
              onChange={() => setSource("link")}
            />
            <Link2 className="size-4 shrink-0 text-zinc-500" />
            <span className="text-sm font-medium">Drive 폴더 링크</span>
          </label>
          <label className="choice items-center">
            <input
              type="radio"
              name="version-source"
              className="size-4"
              checked={source === "subfolder"}
              onChange={() => setSource("subfolder")}
            />
            <FolderTree className="size-4 shrink-0 text-zinc-500" />
            <span className="text-sm font-medium">
              프로젝트 폴더의 하위 폴더
            </span>
          </label>
        </div>
      </fieldset>
      {source === "link" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="version-folder-url" className="field-label">
            버전 폴더 URL
          </label>
          <input
            id="version-folder-url"
            value={folderUrl}
            required
            onChange={(e) => setFolderUrl(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            className="input font-mono text-[13px]"
          />
          <p className="field-hint">
            프로젝트와 같은 연결 방식(공개 링크 또는 비공개 연결)으로 읽을 수
            있는 폴더여야 합니다.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="version-subfolder" className="field-label">
            하위 폴더
          </label>
          <select
            id="version-subfolder"
            value={folderId}
            required
            onChange={(e) => setFolderId(e.target.value)}
            className="input"
            disabled={folders.isPending}
          >
            <option value="">
              {folders.isPending ? "폴더 불러오는 중…" : "폴더를 선택하세요"}
            </option>
            {subfolders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
          {folders.isError && (
            <p className="field-hint text-red-600">
              하위 폴더를 불러오지 못했습니다. {folders.error.message}
            </p>
          )}
          {folders.isSuccess && !subfolders.length && (
            <p className="field-hint">
              프로젝트 폴더에 하위 폴더가 없습니다. Drive 링크로 추가해 주세요.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4">
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            className="size-4"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
          />
          게스트에게 공개
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            className="size-4"
            checked={allowDownload}
            onChange={(e) => setAllowDownload(e.target.checked)}
          />
          원본 다운로드 허용
        </label>
      </div>
      {create.isError && (
        <p role="alert" className="alert alert-error">
          {create.error.message}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          취소
        </button>
        <button className="btn btn-primary" disabled={create.isPending}>
          <Plus className="size-4" />
          {create.isPending ? "확인 중…" : "버전 추가"}
        </button>
      </div>
    </form>
  );
}
