"use client";

import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api/client";
import { useRequireAuth } from "@/lib/api/use-require-auth";
import type { Project } from "@/types/api";

/**
 * /projects/<id>(/selections) 경로에서 projectId 를 추출하고, owner 세션 확인 +
 * 프로젝트 조회를 공통 처리한다. ProjectDetailClient/SelectionsClient 가 공유한다.
 * 각 컴포넌트가 추가로 갖는 쿼리(codesQuery/selectionsQuery)는 이 훅의 범위 밖이다 —
 * loading/error 분기 조합은 호출부에서 그대로 조립해야 한다. `enabled` 은 그 추가
 * 쿼리에도 동일하게 쓰이므로 훅이 반환해 재계산을 피한다.
 */
export function useProjectGate() {
  const pathname = usePathname();
  // /projects/<id> — 셸 프리렌더 시엔 "__shell" 이지만 그때는 쿼리가 실행되지 않는다
  const projectId = pathname.split("/")[2] ?? "";

  const { user, isLoading: authLoading, isError: authError, retry } = useRequireAuth();
  const enabled = !!user && !!projectId && projectId !== "__shell";

  const projectQuery = useQuery<Project>({
    queryKey: ["project", projectId],
    queryFn: ({ signal }) => apiFetch<Project>(`/api/projects/${projectId}`, { signal }),
    enabled,
    // 결정적 4xx(권한/존재 여부) 는 재시도해도 결과가 같으므로 재시도하지 않는다
    retry: (failureCount, err) =>
      !(err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) &&
      failureCount < 1,
  });

  const isNotFound =
    projectQuery.error instanceof ApiError && projectQuery.error.status === 404;

  return { projectId, user, authLoading, authError, retry, projectQuery, isNotFound, enabled };
}
