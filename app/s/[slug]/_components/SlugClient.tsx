"use client";

import Image from "next/image";
import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { KeyRound, Layers, PauseCircle } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api/client";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";
import { GalleryView } from "@/components/gallery/GalleryView";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NotFoundScreen } from "@/components/NotFoundScreen";
import { CodeEntryForm } from "./CodeEntryForm";
import { LoginRecommendModal } from "./LoginRecommendModal";
import {
  projectPermissions,
  type GuestPolicy,
  type GuestVersion,
} from "@/types/api";
import { VersionTabs } from "@/components/VersionTabs";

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
  primaryVersionName?: string;
  versions?: GuestVersion[];
  /** 공유 코드가 기본 버전 접근을 막으면 false */
  primaryAccessible?: boolean;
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

  const [selectedVersion, setSelectedVersion] = useState("");

  const isNotFound =
    metaQuery.error instanceof ApiError && metaQuery.error.status === 404;

  if (isNotFound) {
    return (
      <NotFoundScreen
        title="갤러리를 찾을 수 없습니다"
        subtitle="링크를 다시 확인해 주세요."
        className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-8 text-center"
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
  const versions = meta.versions ?? [];
  const primaryAccessible = meta.isOwner || meta.primaryAccessible !== false;
  // 공개가 해제된 버전을 보고 있었다면 기본 버전으로, 기본 버전을 볼 수 없는 코드면 첫 버전으로 돌아간다.
  const version =
    versions.find((v) => v.id === selectedVersion) ??
    (primaryAccessible ? undefined : versions[0]);
  const noVisibleVersion = !primaryAccessible && !version;
  const guestDownload = meta.isOwner
    ? true
    : (meta.guest?.allowDownload ?? projectPermissions(meta).allowDownload);

  return (
    <main className="flex min-h-dvh flex-col bg-background">
      {/* 헤더 */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:h-16 sm:px-6">
          <Image
            src="/logo.svg"
            alt=""
            width={28}
            height={28}
            className="shrink-0"
          />
          <h1 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {meta.title}
          </h1>
        </div>
        {meta.hasAccess && !urlCode && versions.length > 0 && (
          <div className="mx-auto max-w-6xl px-4 pb-2.5 sm:px-6">
            <VersionTabs
              value={version?.id ?? ""}
              onChange={setSelectedVersion}
              tabs={[
                ...(primaryAccessible
                  ? [{ id: "", name: meta.primaryVersionName ?? "셀렉" }]
                  : []),
                ...versions.map((v) => ({
                  id: v.id,
                  name: v.name,
                  hint: v.published ? undefined : "비공개",
                })),
              ]}
            />
          </div>
        )}
      </header>

      {meta.sharingPaused && !meta.isOwner ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="card flex max-w-sm flex-col items-center gap-3 p-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              <PauseCircle className="size-6" />
            </span>
            <p className="text-zinc-700 dark:text-zinc-300">
              이 프로젝트의 공유가 일시 중지되었거나 종료되었습니다.
            </p>
          </div>
        </div>
      ) : meta.hasAccess && !urlCode && noVisibleVersion ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="card flex max-w-sm flex-col items-center gap-3 p-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              <Layers className="size-6" />
            </span>
            <p className="text-zinc-700 dark:text-zinc-300">
              이 공유 코드로 볼 수 있는 버전이 아직 없습니다.
            </p>
          </div>
        </div>
      ) : meta.hasAccess && !urlCode ? (
        <>
          {/* 갤러리 */}
          <div className="flex flex-1 flex-col">
            <GalleryView
              key={`${meta.id}:${meta.folderId}:${meta.codeId}:${meta.isOwner}:${meta.folderVersion ?? 1}:${version?.id ?? ""}`}
              version={version?.id}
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
              // 평가·최종 제출은 기본 버전에서만 진행한다.
              canSelect={
                !version &&
                (meta.guest?.allowSelection ??
                  projectPermissions(meta).allowSelection)
              }
              isOwner={meta.isOwner}
              canDownload={
                version ? meta.isOwner || version.allowDownload : guestDownload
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
        <div className="relative flex flex-1 flex-col items-center justify-center px-4 py-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-0 mx-auto h-80 max-w-2xl bg-[radial-gradient(closest-side,theme(--color-brand-200/60%),transparent)] blur-2xl dark:bg-[radial-gradient(closest-side,theme(--color-brand-900/50%),transparent)]"
          />
          <div className="card relative w-full max-w-sm p-6 sm:p-8">
            <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300">
              <KeyRound className="size-6" />
            </span>
            <p className="mb-6 text-center text-zinc-600 dark:text-zinc-400">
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
