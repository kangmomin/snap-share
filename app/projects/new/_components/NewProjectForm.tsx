"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function NewProjectForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [folderUrl, setFolderUrl] = useState("");
  const [purpose, setPurpose] = useState<"download" | "select">("download");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // shareMode 는 항상 public — '링크가 있는 모든 사용자' 공유 폴더 + API key 흐름
        body: JSON.stringify({ title, folderUrl, shareMode: "public", purpose }),
      });

      if (!res.ok) {
        // 서버는 VALIDATION 에러 시 { error: 'VALIDATION', message } 형태로 응답한다.
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };
        throw new Error(body.message ?? body.error ?? "프로젝트 생성 실패");
      }

      const project = (await res.json()) as { id: string };
      router.push(`/projects/${project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {/* 링크 공유 가이드 */}
      <aside className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-100">
        <h2 className="mb-2 font-semibold">
          시작 전에 — Drive 폴더를 &lsquo;링크가 있는 모든 사용자&rsquo;로 공유하세요
        </h2>
        <ol className="ml-4 list-decimal space-y-1 text-blue-800 dark:text-blue-200">
          <li>Google Drive 에서 공유할 폴더를 우클릭하고 <strong>공유</strong> 를 선택합니다.</li>
          <li>
            <strong>일반 액세스</strong> 항목을 <strong>&lsquo;링크가 있는 모든 사용자&rsquo;</strong>
            로 변경합니다 (역할은 &lsquo;뷰어&rsquo; 권장).
          </li>
          <li>
            <strong>링크 복사</strong> 버튼을 누른 뒤, 아래 입력란에 붙여넣습니다.
          </li>
        </ol>
        <p className="mt-2 text-xs text-blue-700 dark:text-blue-300">
          비공개 폴더는 지원되지 않습니다. 공유 설정이 잘못된 경우 프로젝트 생성 시 오류가 표시됩니다.
        </p>
      </aside>

      {/* 제목 */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="title" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          프로젝트 제목 <span aria-hidden="true" className="text-red-500">*</span>
        </label>
        <input
          id="title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="예: 2024 여름 여행"
          required
          maxLength={120}
          className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
      </div>

      {/* 폴더 URL */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="folderUrl" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Google Drive 폴더 URL <span aria-hidden="true" className="text-red-500">*</span>
        </label>
        <input
          id="folderUrl"
          type="text"
          value={folderUrl}
          onChange={(e) => setFolderUrl(e.target.value)}
          placeholder="https://drive.google.com/drive/folders/..."
          required
          className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          위 안내처럼 &lsquo;링크가 있는 모든 사용자&rsquo; 로 공유된 폴더의 URL 만 작동합니다.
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
            name="purpose"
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
            name="purpose"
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

      {/* 에러 */}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </p>
      )}

      {/* 제출 버튼 */}
      <button
        type="submit"
        disabled={isSubmitting}
        className="rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
      >
        {isSubmitting ? "생성 중..." : "프로젝트 만들기"}
      </button>
    </form>
  );
}
