"use client";

import { useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api/client";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";

interface CodeEntryFormProps {
  slug: string;
  initialCode?: string;
}

export function CodeEntryForm({ slug, initialCode }: CodeEntryFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [code, setCode] = useState(initialCode ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // URL에 code 쿼리가 있으면 자동 검증 시도
  useEffect(() => {
    if (initialCode) {
      void handleVerify(initialCode);
    }
    // 최초 마운트에만 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleVerify(codeValue: string) {
    setError(null);
    setIsVerifying(true);

    try {
      await apiFetch(`/api/s/${slug}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeValue }),
      });

      // 검증 성공 (쿠키 설정됨) → URL 의 ?code 정리 후 접근권한 재조회
      router.replace(`/s/${slug}`);
      await queryClient.invalidateQueries({ queryKey: ["s-meta", slug] });
      // 게스트 신원이 바뀌었으므로 이전 코드의 셀렉 캐시가 새 게스트에게 보이지 않도록 제거
      queryClient.removeQueries({
        queryKey: guestSelectionsQueryKey(`/api/s/${slug}/selections`),
      });
    } catch (err) {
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
      setIsVerifying(false);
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
