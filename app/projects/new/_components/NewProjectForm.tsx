"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Globe, Lock } from "lucide-react";
import { ProjectPermissions } from "@/components/ProjectPermissions";
import { FolderDiagnosis } from "@/components/FolderDiagnosis";
import { apiFetch } from "@/lib/api/client";

export function NewProjectForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [folderUrl, setFolderUrl] = useState("");
  const [permissions, setPermissions] = useState({
    allowSelection: false,
    allowDownload: true,
  });
  const [shareMode, setShareMode] = useState<"public" | "private">("public");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      if (!permissions.allowSelection && !permissions.allowDownload)
        throw new Error("셀렉 또는 다운로드 권한을 하나 이상 허용해 주세요.");
      const project = await apiFetch<{ id: string }>("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Private access is an explicit owner choice after separate Google consent.
        body: JSON.stringify({
          title: title.trim(),
          folderUrl,
          shareMode,
          ...permissions,
        }),
      });

      // 대시보드 목록 캐시(5분 staleTime)에 새 프로젝트가 반영되도록
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      router.push(`/projects/${project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <section className="card flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <StepBadge n={1} />
          <h2 className="section-title">Drive 폴더 연결</h2>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="field-label mb-2">Drive 연결 방식</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="choice items-center">
              <input
                type="radio"
                name="shareMode"
                value="public"
                checked={shareMode === "public"}
                onChange={() => setShareMode("public")}
                className="size-4"
              />
              <Globe className="size-4 shrink-0 text-zinc-500" />
              <span className="text-sm font-medium">공개 링크</span>
            </label>
            <label className="choice items-center">
              <input
                type="radio"
                name="shareMode"
                value="private"
                checked={shareMode === "private"}
                onChange={() => setShareMode("private")}
                className="size-4"
              />
              <Lock className="size-4 shrink-0 text-zinc-500" />
              <span className="text-sm font-medium">비공개 Drive 연결</span>
            </label>
          </div>
        </fieldset>

        {/* 링크 공유 가이드 */}
        {shareMode === "public" && (
          <aside className="alert alert-info">
            <h3 className="mb-2 font-semibold">
              시작 전에 — Drive 폴더를 &lsquo;링크가 있는 모든 사용자&rsquo;로
              공유하세요
            </h3>
            <ol className="ml-4 list-decimal space-y-1 text-brand-800 dark:text-brand-200">
              <li>
                Google Drive 에서 공유할 폴더를 우클릭하고 <strong>공유</strong>{" "}
                를 선택합니다.
              </li>
              <li>
                <strong>일반 액세스</strong> 항목을{" "}
                <strong>&lsquo;링크가 있는 모든 사용자&rsquo;</strong>로
                변경합니다 (역할은 &lsquo;뷰어&rsquo; 권장).
              </li>
              <li>
                <strong>링크 복사</strong> 버튼을 누른 뒤, 아래 입력란에
                붙여넣습니다.
              </li>
            </ol>
            <p className="mt-2 text-xs text-brand-700 dark:text-brand-300">
              비공개 폴더는 위에서 비공개 연결을 선택하고 읽기 권한을 연결해
              주세요.
            </p>
          </aside>
        )}
        {shareMode === "private" && (
          <p className="alert alert-info">
            연결한 Google 계정이 읽을 수 있는 폴더를 사용합니다. 이 프로젝트의
            코드를 받은 사람에게 폴더와 하위 폴더의 미디어가 공유됩니다.{" "}
            <Link href="/account" className="link-inline">
              계정에서 읽기 권한 연결
            </Link>
          </p>
        )}

        {/* 폴더 URL */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="folderUrl" className="field-label">
            Google Drive 폴더 URL{" "}
            <span aria-hidden="true" className="text-red-500">
              *
            </span>
          </label>
          <input
            id="folderUrl"
            type="text"
            value={folderUrl}
            onChange={(e) => setFolderUrl(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            required
            className="input font-mono text-[13px]"
          />
          <p className="field-hint">
            공개 링크 또는 연결한 계정이 읽을 수 있는 비공개 폴더를 입력하세요.
          </p>
        </div>

        <FolderDiagnosis folderUrl={folderUrl} shareMode={shareMode} />
      </section>

      <section className="card flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <StepBadge n={2} />
          <h2 className="section-title">프로젝트 정보와 권한</h2>
        </div>
        {/* 제목 */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="title" className="field-label">
            프로젝트 제목{" "}
            <span aria-hidden="true" className="text-red-500">
              *
            </span>
          </label>
          <input
            id="title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 2024 여름 여행"
            required
            maxLength={120}
            className="input"
          />
        </div>

        <ProjectPermissions {...permissions} onChange={setPermissions} />
      </section>

      {/* 에러 */}
      {error && (
        <p role="alert" className="alert alert-error">
          {error}
        </p>
      )}

      {/* 제출 버튼 */}
      <button
        type="submit"
        disabled={isSubmitting}
        className="btn btn-primary min-h-12 w-full text-base sm:ml-auto sm:w-auto sm:px-8"
      >
        {isSubmitting ? "생성 중..." : "프로젝트 만들기"}
      </button>
    </form>
  );
}

function StepBadge({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 ring-inset dark:bg-brand-950/60 dark:text-brand-200 dark:ring-brand-800"
    >
      {n}
    </span>
  );
}
