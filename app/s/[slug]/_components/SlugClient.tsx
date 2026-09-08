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
import { projectPermissions, type GuestPolicy } from "@/types/api";

interface SlugMeta {
  id: string;
  title: string;
  purpose?: "download" | "select";
  allowSelection?: boolean;
  allowDownload?: boolean;
  hasAccess: boolean;
  isOwner: boolean;
  codeId: string;
  folderId: string;
  folderVersion?: number;
  sharingPaused?: boolean;
  guest?: GuestPolicy;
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
    queryFn: ({ signal }) => apiFetch<SlugMeta>(`/api/s/${slug}`, { signal }),
    enabled: !!slug && slug !== "__shell",
    refetchInterval: (query) => (query.state.data?.hasAccess ? 5000 : false),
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

  if (metaQuery.isError && !metaQuery.data) {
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

      {meta.sharingPaused && !meta.isOwner ? (
        <p className="p-10 text-center">
          이 프로젝트의 공유가 일시 중지되었거나 종료되었습니다.
        </p>
      ) : meta.hasAccess && !urlCode ? (
        <>
          {/* 갤러리 */}
          <div className="flex flex-1 flex-col">
            <GalleryView
              key={`${meta.id}:${meta.folderId}:${meta.codeId}:${meta.isOwner}:${meta.folderVersion ?? 1}`}
              codeId={meta.codeId}
              listEndpoint={`/api/s/${slug}/files`}
              rawEndpointBase={`/api/s/${slug}/files`}
              queryKey={[
                "slug-files",
                slug,
                meta.folderId,
                meta.codeId,
                meta.isOwner,
                meta.folderVersion,
              ]}
              canSelect={
                meta.guest?.allowSelection ??
                projectPermissions(meta).allowSelection
              }
              isOwner={meta.isOwner}
              canDownload={
                meta.isOwner
                  ? true
                  : (meta.guest?.allowDownload ??
                    projectPermissions(meta).allowDownload)
              }
              selectionsEndpoint={`/api/s/${slug}/selections`}
              onAuthError={() => {
                queryClient.setQueryData<SlugMeta>(["s-meta", slug], (old) =>
                  old ? { ...old, hasAccess: false } : old,
                );
                void queryClient.invalidateQueries({
                  queryKey: ["s-meta", slug],
                });
                // 게스트 쿠키가 만료되어 코드 재입력이 필요해졌으므로, 다음 게스트에게
                // 이전 게스트의 셀렉 캐시가 보이지 않도록 제거
                queryClient.removeQueries({
                  queryKey: guestSelectionsQueryKey(
                    `/api/s/${slug}/selections`,
                  ),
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
              key={`${slug}:${urlCode ?? "manual"}`}
              slug={slug}
              initialCode={urlCode}
            />
          </div>
        </div>
      )}
    </main>
  );
}
