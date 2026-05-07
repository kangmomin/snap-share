"use client";

import { useState, type FormEvent } from "react";
import { signIn, signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import type { Session } from "next-auth";
import { extractFolderId } from "@/lib/folderId";

interface HomeClientProps {
  session: Session | null;
}

export function HomeClient({ session }: HomeClientProps) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  // 토큰 갱신 실패 시 재로그인 유도
  if (session?.error === "RefreshAccessTokenError") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
        <p className="text-red-500">세션이 만료되었습니다. 다시 로그인해 주세요.</p>
        <button
          onClick={() => signIn("google")}
          className="rounded-full bg-blue-600 px-6 py-2 text-white hover:bg-blue-700 transition-colors"
        >
          Google로 다시 로그인
        </button>
      </main>
    );
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const folderId = extractFolderId(url);
    if (!folderId) {
      setError("올바른 Google Drive 폴더 URL 또는 ID를 입력해 주세요.");
      return;
    }
    router.push(`/folder/${folderId}`);
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 p-8">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Snap Share
        </h1>
        <p className="mt-2 text-zinc-500 dark:text-zinc-400">
          Google Drive 폴더의 이미지를 미리보기하고 일괄 다운로드합니다
        </p>
      </div>

      {!session ? (
        <button
          onClick={() => signIn("google")}
          className="flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-6 py-3 text-zinc-800 shadow-sm hover:bg-zinc-50 transition-colors dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          <GoogleIcon />
          Google로 로그인
        </button>
      ) : (
        <div className="flex w-full max-w-lg flex-col gap-4">
          <div className="flex items-center justify-between text-sm text-zinc-500">
            <span>{session.user?.name ?? session.user?.email} 로 로그인됨</span>
            <button
              onClick={() => signOut()}
              className="text-zinc-600 hover:text-zinc-800 transition-colors dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              로그아웃
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <label
              htmlFor="folder-url"
              className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Google Drive 폴더 URL
            </label>
            <input
              id="folder-url"
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/..."
              aria-invalid={!!error}
              aria-describedby={error ? "folder-url-error" : undefined}
              className="w-full rounded-lg border border-zinc-300 px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {error && (
              <p
                id="folder-url-error"
                role="alert"
                className="text-sm text-red-500"
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              className="rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
            >
              폴더 열기
            </button>
          </form>
        </div>
      )}
    </main>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
        fill="#4285F4"
      />
      <path
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
        fill="#34A853"
      />
      <path
        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"
        fill="#FBBC05"
      />
      <path
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"
        fill="#EA4335"
      />
    </svg>
  );
}
