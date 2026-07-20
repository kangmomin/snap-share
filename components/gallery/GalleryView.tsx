"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { loginUrl } from "@/lib/api/use-me";
import { apiFetch, ApiError } from "@/lib/api/client";
import { Spinner } from "@/components/Spinner";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";
import type { DriveImage, ListImagesResult } from "@/types/drive";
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
  /**
   * 401(미인증) 처리를 커스터마이즈한다. 게스트 갤러리에서 게스트 쿠키가 만료된 경우
   * Google 로그인으로 보내는 대신 이 콜백을 호출한다(예: 코드 입력 화면으로 복귀).
   * 미지정 시(owner) 기존처럼 Google 로그인으로 이동한다.
   */
  onAuthError?: () => void;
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
    this.name = "DriveApiError";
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
  onAuthError,
}: GalleryViewProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reelsIndex, setReelsIndex] = useState(0);
  const [selectionError, setSelectionError] = useState<string | null>(null);

  // 게스트 셀렉 모드 — owner 는 select 프로젝트라도 일반 갤러리 사용
  const isSelectMode = mode === "select" && !isOwner;
  const queryClient = useQueryClient();
  const selectionsQueryKey = useMemo(
    () => guestSelectionsQueryKey(selectionsEndpoint),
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
      return apiFetch<SelectionsCache>(selectionsEndpoint);
    },
    enabled: isSelectMode && !!selectionsEndpoint,
    staleTime: Infinity,
  });

  // 게스트 쿠키가 만료되어 평가 조회가 401 이면 재인증(코드 재입력) 흐름으로 보낸다
  useEffect(() => {
    const err = selectionsQuery.error;
    if (err instanceof ApiError && err.status === 401 && onAuthError) {
      onAuthError();
    }
  }, [selectionsQuery.error, onAuthError]);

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
      if (!res.ok) {
        const e = new Error("저장 실패") as Error & { status?: number };
        e.status = res.status;
        throw e;
      }
    },
    onMutate: async ({ image, patch }) => {
      setSelectionError(null);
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
      const status = (_err as Error & { status?: number }).status;
      if (status === 401 && onAuthError) {
        onAuthError();
        return;
      }
      // 실패 시 서버 진실로 재조정(겹치는 실패로 인한 유령 값 방지) + 안내
      void queryClient.invalidateQueries({ queryKey: selectionsQueryKey });
      setSelectionError("저장에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    },
  });

  const updateSelection = useCallback(
    (image: DriveImage, patch: Partial<GuestSelection>) => {
      if (!selectionsEndpoint) return;
      // 캐시가 로드되기 전에 변경을 허용하면 mutationFn 이 기존값을 모른 채
      // 미변경 필드를 기본값으로 POST 해 서버에 저장된 값을 NULL 로 덮어쓸 수 있다.
      if (!selectionsQuery.isSuccess) {
        setSelectionError("평가 정보를 불러온 뒤 다시 시도해 주세요.");
        return;
      }
      selectionMutation.mutate({ image, patch });
    },
    [selectionsEndpoint, selectionsQuery.isSuccess, selectionMutation]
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
    // 401/403/404/410 은 재시도해도 결과가 같으므로 retry 비활성화
    retry: (failureCount, err) => {
      if (err instanceof DriveApiError) {
        if (
          err.status === 401 ||
          err.status === 403 ||
          err.status === 404 ||
          err.status === 410
        )
          return false;
      }
      return failureCount < 2;
    },
  });

  const allImages: DriveImage[] = useMemo(
    () => data?.pages.flatMap((p) => p.images) ?? [],
    [data]
  );

  // 빈 페이지가 연속으로 와도(Drive 가 빈 files + nextPageToken 을 주는 경우) 계속 다음
  // 페이지를 불러온다. isFetchingNextPage 전이(true→false)마다 재실행되므로
  // N 개 연속 빈 페이지도 처리된다.
  useEffect(() => {
    if (
      !isLoading &&
      !isError &&
      allImages.length === 0 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      void fetchNextPage();
    }
  }, [isLoading, isError, allImages.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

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
        <Spinner />
      </div>
    );
  }

  if (isError) {
    return (
      <GalleryErrorView
        error={error}
        onRetry={() => refetch()}
        onGoHome={() => router.push("/")}
        onAuthError={onAuthError}
      />
    );
  }

  if (allImages.length === 0) {
    if (hasNextPage || isFetchingNextPage) {
      // 빈 페이지가 계속 이어질 수 있으므로 위 effect 가 다음 페이지를 계속 불러온다
      return (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      );
    }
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

      {/* 셀렉 평가 로드 실패 안내 (그리드는 계속 보여줌 — 치명적이지 않음) */}
      {isSelectMode && selectionsQuery.isError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
        >
          <span>평가 정보를 불러오지 못했습니다.</span>
          <button
            onClick={() => selectionsQuery.refetch()}
            className="shrink-0 underline underline-offset-2 hover:no-underline"
          >
            다시 시도
          </button>
        </div>
      )}

      {/* 셀렉 저장 실패 안내 */}
      {selectionError && (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
        >
          {selectionError}
        </div>
      )}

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
  onAuthError?: () => void;
}

/**
 * 에러 상태에 따라 안내 메시지/CTA 를 분기한다.
 * - 401: 자동으로 signIn('google') 호출 (UX 측면에서 즉시 재인증 유도)
 * - 403: 권한 안내 + '돌아가기' (홈 이동)
 * - 404: 미존재 안내 + 동일 CTA
 * - 그 외: 일반 에러 + 재시도
 */
function GalleryErrorView({ error, onRetry, onGoHome, onAuthError }: GalleryErrorViewProps) {
  if (error instanceof DriveApiError && error.status === 401) {
    return <UnauthorizedRedirect onAuthError={onAuthError} />;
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

  if (error instanceof DriveApiError && error.status === 410) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
        <p className="font-medium text-red-500">이 갤러리는 더 이상 이용할 수 없습니다</p>
        <p className="max-w-sm text-sm text-zinc-500">관리자에게 문의해 주세요.</p>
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
 * 401(미인증) 시 마운트 직후 처리한다.
 * - onAuthError 가 있으면(게스트) Google 로그인 대신 그 콜백을 호출한다.
 * - 없으면(owner) 기존대로 Google 로그인으로 리다이렉트한다.
 */
function UnauthorizedRedirect({ onAuthError }: { onAuthError?: () => void }) {
  useEffect(() => {
    if (onAuthError) {
      onAuthError();
      return;
    }
    // ?code= 등 쿼리를 보존해야 로그인 복귀 후 자동 코드 검증이 이어진다
    window.location.href = loginUrl(
      window.location.pathname + window.location.search
    );
    // 최초 마운트에만 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (onAuthError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
        <p className="text-zinc-500">다시 코드를 입력해 주세요.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center p-8">
      <p className="text-zinc-500">로그인 페이지로 이동합니다...</p>
    </div>
  );
}

