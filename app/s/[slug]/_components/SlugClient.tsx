"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api/client";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";
import { GalleryView } from "@/components/gallery/GalleryView";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NotFoundScreen } from "@/components/NotFoundScreen";
import { CodeEntryForm } from "./CodeEntryForm";
import { LoginRecommendModal } from "./LoginRecommendModal";

interface SlugMeta {
  id: string;
  title: string;
  purpose: "download" | "select";
  hasAccess: boolean;
  isOwner: boolean;
}

export function SlugClient() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  // /s/<slug> — 셸 프리렌더 시엔 "__shell" 이지만 그때는 쿼리가 실행되지 않는다
  const slug = pathname.split("/")[2] ?? "";
  const urlCode = searchParams.get("code") ?? undefined;

  // hasAccess/isOwner 판정은 서버(세션 + 게스트 쿠키) 몫 — 클라이언트는 결과만 조회
  const metaQuery = useQuery<SlugMeta>({
    queryKey: ["s-meta", slug],
    queryFn: () => apiFetch<SlugMeta>(`/api/s/${slug}`),
    enabled: !!slug && slug !== "__shell",
    // 결정적 4xx 는 재시도해도 결과가 같으므로 재시도하지 않는다
    retry: (failureCount, err) =>
      !(err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) &&
      failureCount < 1,
  });

  const isNotFound =
    metaQuery.error instanceof ApiError && metaQuery.error.status === 404;

  if (isNotFound) {
    return (
      <NotFoundScreen
        title="갤러리를 찾을 수 없습니다"
        subtitle="링크를 다시 확인해 주세요."
        className="flex min-h-screen flex-col items-center justify-center gap-2 bg-zinc-50 p-8 text-center dark:bg-zinc-950"
      />
    );
  }

  if (metaQuery.isPending) {
    return <LoadingScreen />;
  }

  if (metaQuery.isError) {
    return (
      <ErrorScreen
        message="갤러리를 불러오지 못했습니다"
        onRetry={() => void metaQuery.refetch()}
      />
    );
  }

  const meta = metaQuery.data;

  return (
    <main className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
      {/* 헤더 */}
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center px-4 py-3">
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50">
            {meta.title}
          </h1>
        </div>
      </header>

      {meta.hasAccess ? (
        <>
          {/* 갤러리 */}
          <div className="flex flex-1 flex-col">
            <GalleryView
              listEndpoint={`/api/s/${slug}/files`}
              rawEndpointBase={`/api/s/${slug}/files`}
              queryKey={["slug-files", slug]}
              mode={meta.purpose}
              isOwner={meta.isOwner}
              selectionsEndpoint={`/api/s/${slug}/selections`}
              onAuthError={() => {
                void queryClient.invalidateQueries({ queryKey: ["s-meta", slug] });
                // 게스트 쿠키가 만료되어 코드 재입력이 필요해졌으므로, 다음 게스트에게
                // 이전 게스트의 셀렉 캐시가 보이지 않도록 제거
                queryClient.removeQueries({
                  queryKey: guestSelectionsQueryKey(`/api/s/${slug}/selections`),
                });
              }}
            />
          </div>

          {/* 게스트에게 로그인 추천 모달 (owner 는 제외) */}
          {!meta.isOwner && <LoginRecommendModal />}
        </>
      ) : (
        /* 코드 입력 폼 */
        <div className="flex flex-1 flex-col items-center justify-center p-8">
          <div className="w-full max-w-sm">
            <p className="mb-6 text-center text-zinc-500">
              이 갤러리를 보려면 공유 코드가 필요합니다.
            </p>
            <CodeEntryForm
              slug={slug}
              initialCode={urlCode}
            />
          </div>
        </div>
      )}
    </main>
  );
}
