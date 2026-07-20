"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe, type MeUser } from "./use-me";

/**
 * 로그인 가드 훅 — 세션 확인 후 미로그인 사용자를 홈으로 보낸다.
 * (기존 서버 컴포넌트의 auth() + redirect("/") 대체)
 *
 * isError: /api/me 요청 자체가 실패한 상태 (네트워크/서버 오류).
 * 미로그인(user: null 200 응답)과 구분되며, 호출부는 재시도 UI 를 보여야 한다.
 */
export function useRequireAuth(): {
  user: MeUser | null;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
} {
  const router = useRouter();
  const me = useMe();
  const user = me.data?.user ?? null;

  useEffect(() => {
    if (me.isSuccess && !user) {
      router.replace("/");
    }
  }, [me.isSuccess, user, router]);

  return {
    user,
    isLoading: me.isPending,
    isError: me.isError,
    retry: () => void me.refetch(),
  };
}
