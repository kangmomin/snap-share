"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { apiFetch } from "@/lib/api/client";
import type { Project } from "@/types/api";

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
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(project.title);
  const [folderUrl, setFolderUrl] = useState("");
  const [purpose, setPurpose] = useState(project.purpose);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // a11y: 모달 닫힘 시 포커스를 복귀시킬 삭제 버튼 ref
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);

  const closeDeleteConfirm = useCallback(() => setShowDeleteConfirm(false), []);

  // 'token' 모드는 더 이상 지원되지 않음. 기존 row 가 있으면 사용자에게 안내
  // 후 새 URL 입력으로 'public' 모드로 마이그레이션할 수 있도록 한다.
  const isLegacyTokenMode = project.shareMode === "token";

  async function handleSave() {
    setSaveError(null);
    setSaveSuccess(false);
    setIsSaving(true);

    try {
      const body: Record<string, unknown> = { title };
      // 폴더 URL 을 새로 입력한 경우에만 변경 (빈 값이면 기존 folderId 유지)
      if (folderUrl.trim()) {
        body.folderUrl = folderUrl.trim();
        // 레거시 token 모드 row 라면 동시에 public 으로 마이그레이션
        if (isLegacyTokenMode) body.shareMode = "public";
      }
      // 용도를 변경한 경우에만 포함
      if (purpose !== project.purpose) body.purpose = purpose;

      await apiFetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      setSaveSuccess(true);
      setFolderUrl("");
      // 폴더 변경 시 갤러리 미리보기, 제목 변경 시 대시보드 목록까지 함께 갱신
      void queryClient.invalidateQueries({ queryKey: ["project", project.id] });
      void queryClient.invalidateQueries({ queryKey: ["project-files", project.id] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "오류 발생");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    try {
      await apiFetch(`/api/projects/${project.id}`, { method: "DELETE" });
      // 대시보드 목록이 5분 staleTime 캐시라 무효화 없이는 삭제된 항목이 남는다
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      router.push("/dashboard");
    } catch {
      setIsDeleting(false);
      setSaveError("삭제 실패");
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

      {isLegacyTokenMode && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100"
        >
          이 프로젝트는 더 이상 지원되지 않는 &lsquo;내 토큰&rsquo; 모드입니다. 폴더를{" "}
          <strong>&lsquo;링크가 있는 모든 사용자&rsquo;</strong> 로 공유한 뒤
          아래에 새 폴더 URL 을 입력하고 저장하면 공개 폴더 모드로 전환됩니다.
        </div>
      )}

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

        {/* Drive 폴더 — URL 재입력으로 변경 */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="edit-folder-url" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Drive 폴더 URL <span className="font-normal text-zinc-500">(변경 시에만 입력)</span>
          </label>
          <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400 truncate">
            현재: {project.folderId}
          </p>
          <input
            id="edit-folder-url"
            type="text"
            value={folderUrl}
            onChange={(e) => setFolderUrl(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            폴더는 반드시 &lsquo;링크가 있는 모든 사용자&rsquo; 로 공유되어 있어야 합니다.
          </p>
        </div>

        {/* 용도 */}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            용도
          </legend>
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
            <input
              type="radio"
              name="edit-purpose"
              value="download"
              checked={purpose === "download"}
              onChange={() => setPurpose("download")}
              className="mt-0.5"
            />
            <span className="text-sm">
              <span className="font-medium text-zinc-900 dark:text-zinc-50">다운로드용</span>
              <span className="block text-xs text-zinc-500">
                일반 갤러리. 게스트가 이미지를 선택해 다운로드할 수 있습니다.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
            <input
              type="radio"
              name="edit-purpose"
              value="select"
              checked={purpose === "select"}
              onChange={() => setPurpose("select")}
              className="mt-0.5"
            />
            <span className="text-sm">
              <span className="font-medium text-zinc-900 dark:text-zinc-50">셀렉용</span>
              <span className="block text-xs text-zinc-500">
                게스트가 좋아요(♡)와 별점(★ 1–5)을 매깁니다. 결과는 관리자만 확인할 수 있고 다운로드는 비활성화됩니다.
              </span>
            </span>
          </label>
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
