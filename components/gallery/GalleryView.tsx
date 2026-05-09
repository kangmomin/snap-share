"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import type { DriveImage, ListImagesResult } from "@/lib/drive";
import { GridView } from "./GridView";
import { ReelsView } from "./ReelsView";
import { SelectionBar } from "./SelectionBar";

export interface GalleryViewProps {
  /** 이미지 목록 API 엔드포인트. 예: /api/projects/abc/files */
  listEndpoint: string;
  /** raw 파일 엔드포인트 베이스. 예: /api/projects/abc/files */
  rawEndpointBase: string;
  /** TanStack Query 캐시 키 */
  queryKey: readonly unknown[];
  /** 프로젝트 용도. 'select' 면 게스트는 별점/좋아요 UI 사용. 미지정 시 'download'. */
  mode?: "download" | "select";
  /** owner 인지 여부. select 모드여도 owner 는 일반 갤러리(다운로드 가능)로 본다. */
  isOwner?: boolean;
  /** select 모드 + 게스트 일 때 평가 GET/POST endpoint. 예: /api/s/abc/selections */
  selectionsEndpoint?: string;
}

type ViewMode = "grid" | "reels";

/** 게스트의 이미지별 평가 상태 — 클라이언트에서 즉시 반영 */
export interface GuestSelection {
  liked: boolean;
  rating: number | null;
}

type DriveErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "BAD_REQUEST"
  | "UNKNOWN";

/** API 응답 status + body.error 를 함께 보존하기 위한 커스텀 에러 */
class DriveApiError extends Error {
  status: number;
  code: DriveErrorCode;

  constructor(status: number, code: DriveErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchImages(
  listEndpoint: string,
  pageToken?: string
): Promise<ListImagesResult> {
  const params = new URLSearchParams();
  if (pageToken) params.set("pageToken", pageToken);
  const url = params.toString()
    ? `${listEndpoint}?${params}`
    : listEndpoint;

  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res
      .json()
      .catch(() => ({}))) as { error?: DriveErrorCode; message?: string };
    throw new DriveApiError(
      res.status,
      body.error ?? "UNKNOWN",
      body.message ?? "Failed to fetch images"
    );
  }
  return res.json() as Promise<ListImagesResult>;
}

export function GalleryView({
  listEndpoint,
  rawEndpointBase,
  queryKey,
  mode = "download",
  isOwner = false,
  selectionsEndpoint,
}: GalleryViewProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reelsIndex, setReelsIndex] = useState(0);

  // 게스트 셀렉 모드 — owner 는 select 프로젝트라도 일반 갤러리 사용
  const isSelectMode = mode === "select" && !isOwner;
  const queryClient = useQueryClient();
  const selectionsQueryKey = useMemo(
    () => ["guest-selections", selectionsEndpoint] as const,
    [selectionsEndpoint]
  );

  type SelectionsCache = {
    selections: { driveFileId: string; liked: boolean; rating: number | null }[];
  };

  // 게스트 평가 초기 로드 (select 모드 + 엔드포인트 있을 때만)
  const selectionsQuery = useQuery<SelectionsCache>({
    queryKey: selectionsQueryKey,
    queryFn: async () => {
      if (!selectionsEndpoint) return { selections: [] };
      const res = await fetch(selectionsEndpoint);
      if (!res.ok) throw new Error("평가 정보를 불러오지 못했습니다");
      return res.json() as Promise<SelectionsCache>;
    },
    enabled: isSelectMode && !!selectionsEndpoint,
    staleTime: Infinity,
  });

  // React Query 캐시를 source-of-truth 로 하여 derived Map 을 만든다.
  // 낙관적 업데이트는 setQueryData 로 캐시를 직접 갱신 → 자동으로 이 Map 이 갱신됨.
  const guestSelections = useMemo(() => {
    const map = new Map<string, GuestSelection>();
    const data = selectionsQuery.data;
    if (!data) return map;
    for (const s of data.selections) {
      map.set(s.driveFileId, { liked: s.liked, rating: s.rating });
    }
    return map;
  }, [selectionsQuery.data]);

  type SelectionMutationVars = {
    image: DriveImage;
    patch: Partial<GuestSelection>;
  };

  const selectionMutation = useMutation<
    unknown,
    Error,
    SelectionMutationVars,
    { previous: SelectionsCache | undefined }
  >({
    mutationFn: async ({ image, patch }) => {
      if (!selectionsEndpoint) throw new Error("missing endpoint");
      const current = queryClient.getQueryData<SelectionsCache>(
        selectionsQueryKey
      );
      const existing = current?.selections.find(
        (s) => s.driveFileId === image.id
      );
      const next: GuestSelection = {
        liked: patch.liked ?? existing?.liked ?? false,
        rating: patch.rating !== undefined ? patch.rating : existing?.rating ?? null,
      };
      const res = await fetch(selectionsEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          driveFileId: image.id,
          fileName: image.name,
          liked: next.liked,
          rating: next.rating,
        }),
      });
      if (!res.ok) throw new Error("저장 실패");
    },
    onMutate: async ({ image, patch }) => {
      await queryClient.cancelQueries({ queryKey: selectionsQueryKey });
      const previous = queryClient.getQueryData<SelectionsCache>(selectionsQueryKey);
      queryClient.setQueryData<SelectionsCache>(selectionsQueryKey, (old) => {
        const list = old?.selections ?? [];
        const idx = list.findIndex((s) => s.driveFileId === image.id);
        const prev = idx >= 0 ? list[idx] : { driveFileId: image.id, liked: false, rating: null };
        const merged = {
          driveFileId: image.id,
          liked: patch.liked ?? prev.liked,
          rating: patch.rating !== undefined ? patch.rating : prev.rating,
        };
        const nextList =
          idx >= 0
            ? list.map((s, i) => (i === idx ? merged : s))
            : [...list, merged];
        return { selections: nextList };
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(selectionsQueryKey, ctx.previous);
      }
    },
  });

  const updateSelection = useCallback(
    (image: DriveImage, patch: Partial<GuestSelection>) => {
      if (!selectionsEndpoint) return;
      selectionMutation.mutate({ image, patch });
    },
    [selectionsEndpoint, selectionMutation]
  );

  const {
    data,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: [...queryKey],
    queryFn: ({ pageParam }) =>
      fetchImages(listEndpoint, pageParam as string | undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
    // 401/403/404 는 재시도해도 결과가 같으므로 retry 비활성화
    retry: (failureCount, err) => {
      if (err instanceof DriveApiError) {
        if (err.status === 401 || err.status === 403 || err.status === 404)
          return false;
      }
      return failureCount < 2;
    },
  });

  const allImages: DriveImage[] = data?.pages.flatMap((p) => p.images) ?? [];

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function bulkSelect(ids: string[]) {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }

  function replaceSelect(ids: string[]) {
    setSelected(new Set(ids));
  }

  function selectAll() {
    setSelected(new Set(allImages.map((img) => img.id)));
  }

  function clearSelection() {
    setSelected(new Set());
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  if (isError) {
    return <GalleryErrorView error={error} onRetry={() => refetch()} onGoHome={() => router.push("/")} />;
  }

  if (allImages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
        <p className="text-zinc-500">이 폴더에는 이미지가 없습니다</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* 상단 탭 */}
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <div className="flex gap-2">
          <button
            onClick={() => setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              viewMode === "grid"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            그리드
          </button>
          <button
            onClick={() => setViewMode("reels")}
            aria-pressed={viewMode === "reels"}
            className={`rounded px-3 py-1 text-sm transition-colors ${
              viewMode === "reels"
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            릴스
          </button>
        </div>
        <span className="text-xs text-zinc-400">
          {allImages.length}개 이미지
          {hasNextPage ? " (더 있음)" : ""}
        </span>
      </div>

      {/* 본문 */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {viewMode === "grid" ? (
          <GridView
            images={allImages}
            selected={selected}
            onToggleSelect={toggleSelect}
            onBulkSelect={bulkSelect}
            onReplaceSelect={replaceSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onOpenReels={(index) => {
              setReelsIndex(index);
              setViewMode("reels");
            }}
            selectMode={isSelectMode}
            guestSelections={guestSelections}
          />
        ) : (
          <ReelsView
            images={allImages}
            initialIndex={reelsIndex}
            selected={selected}
            onToggleSelect={toggleSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onExitReels={() => setViewMode("grid")}
            selectMode={isSelectMode}
            guestSelections={guestSelections}
            onUpdateSelection={updateSelection}
          />
        )}
      </div>

      {/* 선택 바 — 셀렉 모드(게스트) 에서는 다운로드 불가 → 숨김 */}
      {!isSelectMode && selected.size > 0 && (
        <SelectionBar
          selectedIds={[...selected]}
          totalCount={allImages.length}
          rawEndpointBase={rawEndpointBase}
          onSelectAll={selectAll}
          onClear={clearSelection}
        />
      )}
    </div>
  );
}

interface GalleryErrorViewProps {
  error: unknown;
  onRetry: () => void;
  onGoHome: () => void;
}

/**
 * 에러 상태에 따라 안내 메시지/CTA 를 분기한다.
 * - 401: 자동으로 signIn('google') 호출 (UX 측면에서 즉시 재인증 유도)
 * - 403: 권한 안내 + '돌아가기' (홈 이동)
 * - 404: 미존재 안내 + 동일 CTA
 * - 그 외: 일반 에러 + 재시도
 */
function GalleryErrorView({ error, onRetry, onGoHome }: GalleryErrorViewProps) {
  if (error instanceof DriveApiError && error.status === 401) {
    return <UnauthorizedRedirect />;
  }

  if (error instanceof DriveApiError && error.status === 403) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center p-8">
        <p className="font-medium text-red-500">접근 권한이 없습니다</p>
        <p className="max-w-sm text-sm text-zinc-500">
          이 폴더에 접근 권한이 없습니다.
        </p>
        <button
          onClick={onGoHome}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
        >
          돌아가기
        </button>
      </div>
    );
  }

  if (error instanceof DriveApiError && error.status === 404) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center p-8">
        <p className="font-medium text-red-500">폴더를 찾을 수 없습니다</p>
        <p className="max-w-sm text-sm text-zinc-500">
          폴더 ID 가 존재하지 않거나 삭제되었을 수 있습니다.
        </p>
        <button
          onClick={onGoHome}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
        >
          돌아가기
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center p-8">
      <p className="font-medium text-red-500">이미지를 불러오지 못했습니다</p>
      <p className="text-sm text-zinc-500">{(error as Error).message}</p>
      <button
        onClick={onRetry}
        className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
      >
        다시 시도
      </button>
    </div>
  );
}

/**
 * 401(미인증) 시 마운트 직후 NextAuth signIn 으로 리다이렉트한다.
 */
function UnauthorizedRedirect() {
  useEffect(() => {
    void signIn("google");
  }, []);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
      <p className="text-zinc-500">로그인 페이지로 이동합니다...</p>
    </div>
  );
}

function LoadingSpinner() {
  return (
    <div
      className="h-10 w-10 animate-spin rounded-full border-4 border-zinc-300 border-t-zinc-700"
      role="status"
      aria-label="로딩 중"
    />
  );
}
