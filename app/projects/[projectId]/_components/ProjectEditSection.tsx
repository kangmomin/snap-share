"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { DriveFolderPicker } from "@/components/DriveFolderPicker";

interface Project {
  id: string;
  title: string;
  shareMode: "token" | "public";
  slug: string;
  folderId: string;
}

interface ProjectEditSectionProps {
  project: Project;
}

interface DeleteConfirmDialogProps {
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

/**
 * 삭제 확인 모달 — useModalA11y 를 호출해야 하는데 hook 은 컴포넌트가 마운트된
 * 동안만 의미가 있다. 부모에서 조건부로 렌더링하면 되지만 hook 호출이
 * 부모 렌더 트리 안에서 일관되게 일어나야 하므로 별도 컴포넌트로 분리.
 */
function DeleteConfirmDialog({
  isDeleting,
  onCancel,
  onConfirm,
  triggerRef,
}: DeleteConfirmDialogProps) {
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
        aria-labelledby="delete-project-title"
        className="relative rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900 w-full max-w-sm mx-4 outline-none"
      >
        <h3 id="delete-project-title" className="mb-2 font-semibold text-zinc-900 dark:text-zinc-50">프로젝트 삭제</h3>
        <p className="mb-4 text-sm text-zinc-500">
          이 프로젝트와 모든 공유 코드가 삭제됩니다. 복구할 수 없습니다.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full border border-zinc-300 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="flex-1 rounded-full bg-red-600 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {isDeleting ? "삭제 중..." : "삭제"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProjectEditSection({ project }: ProjectEditSectionProps) {
  const router = useRouter();
  const [title, setTitle] = useState(project.title);
  const [shareMode, setShareMode] = useState<"token" | "public">(project.shareMode);
  const [folderId, setFolderId] = useState(project.folderId);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // a11y: 모달 닫힘 시 포커스를 복귀시킬 삭제 버튼 ref
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);

  const closeDeleteConfirm = useCallback(() => setShowDeleteConfirm(false), []);

  const folderChanged = folderId !== project.folderId;

  async function handleSave() {
    setSaveError(null);
    setSaveSuccess(false);
    setIsSaving(true);

    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          shareMode,
          ...(folderChanged ? { folderId } : {}),
        }),
      });

      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error ?? "저장 실패");
      }

      setSaveSuccess(true);
      router.refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "오류 발생");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("삭제 실패");
      router.push("/dashboard");
    } catch (err) {
      setIsDeleting(false);
      setSaveError(err instanceof Error ? err.message : "삭제 오류");
      setShowDeleteConfirm(false);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold text-zinc-900 dark:text-zinc-50">프로젝트 설정</h2>
        <button
          ref={deleteTriggerRef}
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="text-sm text-red-500 hover:text-red-700"
        >
          프로젝트 삭제
        </button>
      </div>

      <div className="flex flex-col gap-4">
        {/* 제목 */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="edit-project-title" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            제목
          </label>
          <input
            id="edit-project-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        {/* Drive 폴더 (Picker 재선택) */}
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Drive 폴더
          </span>
          <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {folderName ?? folderId}
          </p>
          <DriveFolderPicker
            buttonLabel="Drive 폴더 변경"
            onPicked={({ folderId: id, folderName: name }) => {
              setFolderId(id);
              setFolderName(name);
            }}
          />
          {folderChanged && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              저장 시 폴더가 변경됩니다. 새 폴더의 이미지가 갤러리에 노출됩니다.
            </p>
          )}
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            drive.file scope 로 변경된 후, 권한이 없는 기존 폴더는 여기에서 재선택해 복구하세요.
          </p>
        </div>

        {/* 공유 모드 */}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            공유 모드
          </legend>
          <div className="flex gap-3">
            {(["token", "public"] as const).map((mode) => (
              <label key={mode} className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="editShareMode"
                  value={mode}
                  checked={shareMode === mode}
                  onChange={() => setShareMode(mode)}
                />
                <span className="text-sm text-zinc-700 dark:text-zinc-300">
                  {mode === "token" ? "내 토큰" : "공개 폴더"}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {saveError && (
          <p role="alert" className="text-sm text-red-500">{saveError}</p>
        )}
        {saveSuccess && (
          <p role="status" aria-live="polite" className="text-sm text-green-600">저장되었습니다.</p>
        )}

        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="self-start rounded-full bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-700 transition-colors disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {isSaving ? "저장 중..." : "저장"}
        </button>
      </div>

      {/* 삭제 확인 모달 — a11y: focus trap + ESC + focus return */}
      {showDeleteConfirm && (
        <DeleteConfirmDialog
          isDeleting={isDeleting}
          onCancel={closeDeleteConfirm}
          onConfirm={handleDelete}
          triggerRef={deleteTriggerRef}
        />
      )}
    </section>
  );
}
