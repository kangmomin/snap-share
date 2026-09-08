"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "./client";

export interface MeUser {
  id: string;
  name: string;
  email: string;
  image: string;
}

interface MeResponse {
  user: MeUser | null;
}

/** 현재 세션 사용자 조회 — 비로그인도 200 {user: null} 이므로 에러 없이 판별 가능 */
export function useMe() {
  return useQuery<MeResponse>({
    queryKey: ["me"],
    queryFn: ({ signal }) => apiFetch<MeResponse>("/api/me", { signal }),
    staleTime: 60 * 1000,
  });
}

/** Google 로그인 시작 URL — OAuth 리다이렉트이므로 location.href 로 풀 이동해야 한다 */
export function loginUrl(redirect: string): string {
  return `/api/auth/google/start?redirect=${encodeURIComponent(redirect)}`;
}

/**
 * 로그아웃 — 세션 쿠키 제거 후 홈으로 풀 이동해 클라이언트 상태를 리셋한다.
 * 실패(403 등) 시 throw — 이동해 봤자 세션이 남아 대시보드로 되돌아온다.
 */
export async function logout(): Promise<void> {
  await apiFetch<void>("/api/auth/signout", { method: "POST" });
  window.location.href = "/";
}
