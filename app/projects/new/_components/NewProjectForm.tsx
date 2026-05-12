"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { DriveFolderPicker } from "@/components/DriveFolderPicker";

export function NewProjectForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [folderId, setFolderId] = useState("");
  const [folderName, setFolderName] = useState("");
  const [shareMode, setShareMode] = useState<"token" | "public">("token");
  const [purpose, setPurpose] = useState<"download" | "select">("download");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasApiKey = !!process.env.NEXT_PUBLIC_HAS_GOOGLE_API_KEY;
  // [Assumption] GOOGLE_API_KEY 존재 여부는 빌드 시 알 수 없으므로 public 모드 라디오는 항상 활성화.
  // 서버에서 GOOGLE_API_KEY 미설정 시 createProject API 가 400 에러로 응답한다.

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!folderId) {
      setError("Drive 폴더를 선택해 주세요.");
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, folderId, shareMode, purpose }),
      });

      if (!res.ok) {
        // 서버는 VALIDATION 에러 시 { error: 'VALIDATION', message } 형태로 응답한다.
        // message 가 있으면 우선 노출, 없으면 error code, 둘 다 없으면 fallback.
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

      {/* Drive 폴더 선택 (Google Picker) */}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Google Drive 폴더 <span aria-hidden="true" className="text-red-500">*</span>
        </span>
        <DriveFolderPicker
          buttonLabel={folderId ? "다른 폴더 선택" : "Drive 폴더 선택"}
          onPicked={({ folderId: id, folderName: name }) => {
            setFolderId(id);
            setFolderName(name);
          }}
        />
        {folderId && (
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            선택됨: <span className="font-medium">{folderName}</span>
            <span className="ml-2 font-mono text-xs text-zinc-400">
              ({folderId.slice(0, 12)}…)
            </span>
          </p>
        )}
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Google Picker 에서 명시적으로 선택한 폴더에만 접근합니다(<code>drive.file</code> scope).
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

      {/* 공유 모드 */}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          공유 모드
        </legend>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 p-3 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
          <input
            type="radio"
            name="shareMode"
            value="token"
            checked={shareMode === "token"}
            onChange={() => setShareMode("token")}
            className="mt-0.5"
          />
          <span className="text-sm">
            <span className="font-medium text-zinc-900 dark:text-zinc-50">내 토큰으로 공유</span>
            <span className="block text-xs text-zinc-500">
              내 Google 계정 권한으로 이미지를 제공합니다. 비공개 폴더도 공유 가능.
            </span>
          </span>
        </label>
        <label className={`flex items-start gap-3 rounded-lg border border-zinc-200 p-3 ${
          hasApiKey
            ? "cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800"
            : "opacity-50 cursor-not-allowed"
        } dark:border-zinc-700`}>
          <input
            type="radio"
            name="shareMode"
            value="public"
            checked={shareMode === "public"}
            onChange={() => setShareMode("public")}
            disabled={!hasApiKey}
            className="mt-0.5"
          />
          <span className="text-sm">
            <span className="font-medium text-zinc-900 dark:text-zinc-50">공개 폴더</span>
            <span className="block text-xs text-zinc-500">
              Drive 링크 공유 폴더 + API key 로 접근합니다. GOOGLE_API_KEY 설정 필요.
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
