"use client";

import { useState, useEffect, useRef, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api/client";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";

interface CodeEntryFormProps {
  slug: string;
  initialCode?: string;
}

export function CodeEntryForm({ slug, initialCode }: CodeEntryFormProps) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(initialCode ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const verificationRef = useRef<AbortController | null>(null);

  // URL에 code 쿼리가 있으면 자동 검증 시도
  useEffect(() => {
    if (initialCode) {
      void handleVerify(initialCode);
    }
    return () => {
      verificationRef.current?.abort();
      verificationRef.current = null;
    };
    // 최초 마운트에만 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleVerify(codeValue: string) {
    if (verificationRef.current) return;
    const controller = new AbortController();
    verificationRef.current = controller;
    setError(null);
    setIsVerifying(true);

    try {
      await apiFetch(`/api/s/${slug}/verify`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeValue.trim() }),
      });

      controller.signal.throwIfAborted();
      await queryClient.cancelQueries({ queryKey: ["s-meta", slug] });
      await queryClient.cancelQueries({ queryKey: guestSelectionsQueryKey(`/api/s/${slug}/selections`) });
      queryClient.removeQueries({ queryKey: guestSelectionsQueryKey(`/api/s/${slug}/selections`) });
      // Install the new identity before removing the explicit code from the URL.
      const meta = await apiFetch(`/api/s/${slug}`, { signal: controller.signal });
      controller.signal.throwIfAborted();
      queryClient.setQueryData(["s-meta", slug], meta);
      window.history.replaceState(null, "", `/s/${slug}`);
    } catch (err) {
      if (controller.signal.aborted) return;
      // 서버가 EXPIRED / INVALID 를 분리해 응답 — 사용자에게 더 정확한 안내 제공.
      if (err instanceof ApiError && err.code === "EXPIRED") {
        setError("이 공유 코드의 유효기간이 지났습니다.");
      } else if (err instanceof ApiError && err.code === "INVALID") {
        setError("유효하지 않은 코드입니다.");
      } else if (err instanceof ApiError) {
        setError("코드 검증에 실패했습니다.");
      } else {
        setError("검증 중 오류가 발생했습니다.");
      }
    } finally {
      if (verificationRef.current === controller) {
        verificationRef.current = null;
        setIsVerifying(false);
      }
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void handleVerify(code);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="share-code" className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          공유 코드
        </label>
        <input
          id="share-code"
          type="text"
          value={code}
          disabled={isVerifying}
          onChange={(e) => setCode(e.target.value)}
          placeholder="공유 코드를 입력하세요"
          autoFocus
          className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-500">{error}</p>
      )}

      <button
        type="submit"
        disabled={isVerifying || !code.trim()}
        className="rounded-full bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
      >
        {isVerifying ? "확인 중..." : "입장하기"}
      </button>
    </form>
  );
}
