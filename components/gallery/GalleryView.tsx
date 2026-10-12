"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  Columns2,
  Film,
  Heart,
  ImageOff,
  LayoutGrid,
  ListChecks,
  RotateCcw,
  SearchX,
  Send,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { loginUrl } from "@/lib/api/use-me";
import { apiFetch, ApiError } from "@/lib/api/client";
import { Spinner } from "@/components/Spinner";
import { ActivityHistory } from "@/components/ActivityHistory";
import { guestSelectionsQueryKey } from "@/lib/api/query-keys";
import { captureDay } from "@/lib/media";
import type { DriveImage, ListImagesResult } from "@/types/drive";
import type { GuestPolicy } from "@/types/api";
import { GridView } from "./GridView";
import { SelectionBar } from "./SelectionBar";
const ReelsView = dynamic(() => import("./ReelsView").then((m) => m.ReelsView));
const CompareDialog = dynamic(() =>
  import("./MediaDetail").then((m) => m.CompareDialog),
);

export interface GalleryViewProps {
  listEndpoint: string;
  rawEndpointBase: string;
  queryKey: readonly unknown[];
  canSelect?: boolean;
  isOwner?: boolean;
  selectionsEndpoint?: string;
  codeId?: string;
  canDownload?: boolean;
  onAuthError?: () => void;
  /** 추가 버전(n차 보정 등) ID — 없으면 프로젝트 기본 폴더 */
  version?: string;
}
export interface GuestSelection {
  liked: boolean;
  rating: number | null;
}
type SelectionEdit = { image: DriveImage; patch: Partial<GuestSelection> };
type SelectionsCache = {
  selections: ({ driveFileId: string } & GuestSelection)[];
  guest?: GuestPolicy;
  selectionDeadline?: string | null;
  folderVersion?: number;
};
type SortKey = "name" | "natural" | "captured" | "size";
type Filter = "all" | "liked" | "rated" | "unrated" | "selected";
class DriveApiError extends ApiError {}

async function fetchImages(
  endpoint: string,
  path: string,
  version: string | undefined,
  pageToken?: string,
  signal?: AbortSignal,
): Promise<ListImagesResult> {
  const params = new URLSearchParams();
  if (path) params.set("path", path);
  if (version) params.set("version", version);
  if (pageToken) params.set("pageToken", pageToken);
  try {
    return await apiFetch<ListImagesResult>(
      `${endpoint}${params.size ? `?${params}` : ""}`,
      { signal },
    );
  } catch (err) {
    if (err instanceof ApiError)
      throw new DriveApiError(err.status, err.code, err.message);
    throw err;
  }
}

export function GalleryView({
  listEndpoint,
  rawEndpointBase,
  queryKey,
  canSelect = false,
  isOwner = false,
  selectionsEndpoint,
  codeId,
  canDownload,
  onAuthError,
  version,
}: GalleryViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<"grid" | "reels">("grid");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [currentFileId, setCurrentFileId] = useState<string>();
  const [folderPath, setFolderPath] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("natural");
  const [filterChoice, setFilter] = useState<Filter>("all");
  const [minimumRating, setMinimumRating] = useState(1);
  const [groupByDate, setGroupByDate] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const loadingAllRef = useRef(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const compareTriggerRef = useRef<HTMLButtonElement>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [failedEdits, setFailedEdits] = useState<Map<string, SelectionEdit>>(
    new Map(),
  );
  const [undo, setUndo] = useState<SelectionEdit[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const allowSelection = canSelect && !isOwner;
  const filter =
    !allowSelection && ["liked", "rated", "unrated"].includes(filterChoice)
      ? "all"
      : filterChoice;
  const selectionsQueryKey = useMemo(
    () => guestSelectionsQueryKey(selectionsEndpoint, codeId),
    [selectionsEndpoint, codeId],
  );
  const pendingSaves = useIsMutating({ mutationKey: selectionsQueryKey });
  const selectionsQuery = useQuery<SelectionsCache>({
    queryKey: selectionsQueryKey,
    queryFn: ({ signal }) =>
      apiFetch<SelectionsCache>(selectionsEndpoint!, { signal }),
    enabled: allowSelection && !!selectionsEndpoint,
    staleTime: 30_000,
    refetchOnWindowFocus: () =>
      queryClient.isMutating({ mutationKey: selectionsQueryKey }) === 0,
    refetchOnReconnect: () =>
      queryClient.isMutating({ mutationKey: selectionsQueryKey }) === 0,
  });
  const guestSelections = useMemo(
    () =>
      new Map(
        (selectionsQuery.data?.selections ?? []).map((s) => [s.driveFileId, s]),
      ),
    [selectionsQuery.data],
  );
  const policy = selectionsQuery.data?.guest;
  const deadline = selectionsQuery.data?.selectionDeadline;
  const locked =
    !!policy?.submittedAt || !!(deadline && Date.parse(deadline) <= clock);
  const allowDownload = canDownload ?? true;
  useEffect(() => {
    if (!deadline || Date.parse(deadline) <= clock) return;
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.min(
        2_147_483_647,
        Math.max(0, Date.parse(deadline) - Date.now() + 50),
      ),
    );
    return () => clearTimeout(timer);
  }, [deadline, clock]);
  useEffect(() => {
    if (
      selectionsQuery.error instanceof ApiError &&
      selectionsQuery.error.status === 401
    )
      onAuthError?.();
  }, [selectionsQuery.error, onAuthError]);
  useEffect(
    () => () => {
      loadingAllRef.current = false;
    },
    [],
  );

  const selectionMutation = useMutation<unknown, Error, SelectionEdit>({
    mutationKey: selectionsQueryKey,
    scope: { id: JSON.stringify(selectionsQueryKey) },
    mutationFn: async ({ image, patch }) => {
      if (!selectionsEndpoint || !codeId)
        throw new Error("평가자 정보를 다시 확인해 주세요");
      const query = image.folderPath
        ? `?${new URLSearchParams({ path: image.folderPath })}`
        : "";
      await apiFetch(`${selectionsEndpoint}${query}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driveFileId: image.id, codeId, ...patch }),
      });
    },
    onMutate: async ({ image, patch }) => {
      await queryClient.cancelQueries({ queryKey: selectionsQueryKey });
      queryClient.setQueryData<SelectionsCache>(selectionsQueryKey, (old) => {
        const list = old?.selections ?? [];
        const prev = list.find((s) => s.driveFileId === image.id) ?? {
          driveFileId: image.id,
          liked: false,
          rating: null,
        };
        const next = { ...prev, ...patch };
        return {
          ...old,
          selections: list.some((s) => s.driveFileId === image.id)
            ? list.map((s) => (s.driveFileId === image.id ? next : s))
            : [...list, next],
        };
      });
    },
    onSuccess: (_, edit) => {
      setFailedEdits((old) => {
        const next = new Map(old),
          failed = next.get(edit.image.id);
        if (failed) {
          const patch = { ...failed.patch };
          if (edit.patch.liked !== undefined) delete patch.liked;
          if (edit.patch.rating !== undefined) delete patch.rating;
          if (Object.keys(patch).length)
            next.set(edit.image.id, { ...failed, patch });
          else next.delete(edit.image.id);
        }
        return next;
      });
      setSelectionError(null);
    },
    onError: (err, edit) => {
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.code === "GUEST_CHANGED")
      ) {
        onAuthError?.();
        return;
      }
      setFailedEdits((old) =>
        new Map(old).set(edit.image.id, {
          image: edit.image,
          patch: { ...old.get(edit.image.id)?.patch, ...edit.patch },
        }),
      );
      setSelectionError(
        err instanceof ApiError && err.code === "SELECTION_LIMIT"
          ? "선택 가능 장수를 초과했습니다. 기존 평가를 해제한 뒤 다시 시도해 주세요."
          : "저장에 실패했습니다. 실패한 변경을 다시 저장하거나 취소해 주세요.",
      );
    },
    onSettled: async () => {
      if (queryClient.isMutating({ mutationKey: selectionsQueryKey }) === 1)
        await queryClient.invalidateQueries({ queryKey: selectionsQueryKey });
    },
  });
  const submitMutation = useMutation({
    mutationFn: async () => {
      if (
        !allowSelection ||
        queryClient.isMutating({ mutationKey: selectionsQueryKey }) ||
        failedEdits.size ||
        !selectionsQuery.isSuccess
      )
        throw new Error("저장을 먼저 완료해 주세요");
      return apiFetch(selectionsEndpoint!.replace(/\/selections$/, "/submit"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          codeId,
          folderVersion: selectionsQuery.data.folderVersion ?? 1,
        }),
      });
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: selectionsQueryKey }),
    onError: (err) => setSelectionError(err.message),
  });
  const updateSelection = useCallback(
    (image: DriveImage, patch: Partial<GuestSelection>) => {
      if (
        !allowSelection ||
        locked ||
        !selectionsQuery.isSuccess ||
        submitMutation.isPending
      )
        return;
      const before = guestSelections.get(image.id) ?? {
        liked: false,
        rating: null,
      };
      setUndo([
        {
          image,
          patch: {
            ...(patch.liked !== undefined ? { liked: before.liked } : {}),
            ...(patch.rating !== undefined ? { rating: before.rating } : {}),
          },
        },
      ]);
      selectionMutation.mutate({ image, patch });
    },
    [
      allowSelection,
      locked,
      selectionsQuery.isSuccess,
      submitMutation.isPending,
      guestSelections,
      selectionMutation,
    ],
  );

  const filesQuery = useInfiniteQuery({
    queryKey: [...queryKey, version ?? "", folderPath],
    queryFn: ({ pageParam, signal }) =>
      fetchImages(listEndpoint, folderPath, version, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
    retry: (count, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) &&
      count < 2,
  });
  const {
    data,
    isLoading,
    isError,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = filesQuery;
  const allImages = useMemo(() => {
    const seen = new Set<string>();
    return (data?.pages.flatMap((p) => p.images) ?? [])
      .filter((image) => !seen.has(image.id) && !!seen.add(image.id))
      .map((image) => ({ ...image, folderPath }));
  }, [data, folderPath]);
  const folders = useMemo(
    () => data?.pages.flatMap((p) => p.folders ?? []) ?? [],
    [data],
  );
  const images = useMemo(() => {
    const list = allImages.filter((image) => {
      if (!image.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
        return false;
      const value = guestSelections.get(image.id);
      if (filter === "selected") return selected.has(image.id);
      if (filter === "liked") return !!value?.liked;
      if (filter === "rated") return (value?.rating ?? 0) >= minimumRating;
      if (filter === "unrated") return !value?.liked && value?.rating == null;
      return true;
    });
    list.sort((a, b) => {
      if (groupByDate) {
        const result = captureDay(a).localeCompare(captureDay(b));
        if (result) return result;
      }
      const fallback =
        a.name.localeCompare(b.name, "ko", { numeric: sort !== "name" }) ||
        a.id.localeCompare(b.id);
      if (sort === "size")
        return Number(b.size ?? -1) - Number(a.size ?? -1) || fallback;
      if (sort === "captured")
        return (
          (a.capturedAt || "~").localeCompare(b.capturedAt || "~") || fallback
        );
      return fallback;
    });
    return list;
  }, [
    allImages,
    search,
    guestSelections,
    filter,
    minimumRating,
    selected,
    sort,
    groupByDate,
  ]);
  useEffect(() => {
    if (
      !isLoading &&
      !isError &&
      allImages.length === 0 &&
      folders.length === 0 &&
      hasNextPage &&
      !isFetchingNextPage
    )
      void fetchNextPage();
  }, [
    isLoading,
    isError,
    allImages.length,
    folders.length,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);
  const toggleSelect = useCallback(
    (id: string) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const bulkSelect = useCallback(
    (ids: string[]) => setSelected((prev) => new Set([...prev, ...ids])),
    [],
  );
  const replaceSelect = useCallback(
    (ids: string[]) => setSelected(new Set(ids)),
    [],
  );
  const openReels = useCallback(
    (index: number) => {
      setCurrentFileId(images[index]?.id);
      setViewMode("reels");
    },
    [images],
  );
  const exitReels = useCallback(() => {
    setViewMode("grid");
    requestAnimationFrame(() => {
      const item = gridRef.current?.querySelector<HTMLButtonElement>(
        `[data-file-id="${CSS.escape(currentFileId ?? "")}"]`,
      );
      item?.focus({ preventScroll: true });
      item?.scrollIntoView({ block: "nearest" });
    });
  }, [currentFileId]);
  const closeCompare = useCallback(() => setComparing(false), []);
  const selectedImages = allImages.filter((image) => selected.has(image.id));
  const evaluated = allImages.filter((image) => {
    const s = guestSelections.get(image.id);
    return s?.liked || s?.rating != null;
  }).length;
  function changeFolder(path: string) {
    loadingAllRef.current = false;
    setLoadingAll(false);
    setFolderPath(path);
    setSelected(new Set());
    setCurrentFileId(undefined);
    setViewMode("grid");
    setSearch("");
    setFilter("all");
  }
  async function loadAll() {
    loadingAllRef.current = true;
    setLoadingAll(true);
    try {
      let more = hasNextPage;
      while (more && loadingAllRef.current) {
        const next = await fetchNextPage({ cancelRefetch: false });
        if (next.isError) break;
        more = next.hasNextPage;
      }
    } finally {
      loadingAllRef.current = false;
      setLoadingAll(false);
    }
  }
  function bulkEvaluate(patch: Partial<GuestSelection>) {
    if (
      !allowSelection ||
      locked ||
      pendingSaves ||
      submitMutation.isPending ||
      !selectionsQuery.isSuccess
    )
      return;
    setUndo(
      selectedImages.map((image) => {
        const before = guestSelections.get(image.id) ?? {
          liked: false,
          rating: null,
        };
        return {
          image,
          patch: {
            ...(patch.liked !== undefined ? { liked: before.liked } : {}),
            ...(patch.rating !== undefined ? { rating: before.rating } : {}),
          },
        };
      }),
    );
    for (const image of selectedImages)
      selectionMutation.mutate({ image, patch });
  }
  if (isLoading)
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  if (isError && (!data || (error instanceof ApiError && error.status === 401)))
    return (
      <GalleryErrorView
        error={error}
        onRetry={() => refetch()}
        onGoHome={() => router.push("/")}
        onAuthError={onAuthError}
      />
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav
        aria-label="폴더 경로"
        className="flex flex-wrap items-center gap-x-0.5 border-b px-2 py-0.5 text-sm sm:px-3"
      >
        {(
          data?.pages[0]?.breadcrumbs ?? [
            { id: "root", name: "전체 폴더", path: "" },
          ]
        ).map((crumb, i, crumbs) => (
          <span
            key={crumb.id}
            className="flex items-center text-zinc-300 dark:text-zinc-600"
          >
            {i > 0 && " / "}
            <button
              className={`inline-flex min-h-11 max-w-[60vw] items-center truncate rounded-lg px-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 ${i === crumbs.length - 1 ? "font-semibold text-zinc-900 dark:text-zinc-50" : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-50"}`}
              onClick={() => changeFolder(crumb.path)}
            >
              {crumb.name}
            </button>
          </span>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-2 sm:px-4">
        <button
          className="btn btn-secondary px-3.5 aria-pressed:border-brand-300 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:aria-pressed:border-brand-700 dark:aria-pressed:bg-brand-950/50 dark:aria-pressed:text-brand-200"
          onClick={exitReels}
          aria-pressed={viewMode === "grid"}
        >
          <LayoutGrid className="size-4" aria-hidden="true" />
          그리드
        </button>
        <button
          className="btn btn-secondary px-3.5 aria-pressed:border-brand-300 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:aria-pressed:border-brand-700 dark:aria-pressed:bg-brand-950/50 dark:aria-pressed:text-brand-200"
          onClick={() => setViewMode("reels")}
          disabled={!images.length}
          aria-pressed={viewMode === "reels"}
        >
          <Film className="size-4" aria-hidden="true" />
          릴스
        </button>
        <span className="text-xs text-zinc-500 tabular-nums sm:ml-1 dark:text-zinc-400">
          불러온 {allImages.length}개 · 표시 {images.length}개
          {hasNextPage ? " (더 있음)" : ""}
        </span>
        {hasNextPage && (
          <button
            className="link px-1"
            onClick={() => {
              if (loadingAll) {
                loadingAllRef.current = false;
                void queryClient.cancelQueries({
                  queryKey: [...queryKey, folderPath],
                });
              } else void loadAll();
            }}
          >
            {loadingAll ? "전체 불러오기 취소" : "현재 폴더 모두 불러오기"}
          </button>
        )}
      </div>
      <p className="border-b bg-zinc-50/70 px-3 py-2 text-xs text-zinc-500 sm:px-4 dark:bg-zinc-900/40 dark:text-zinc-400">
        {allowDownload ? "체크: 다운로드 대상" : "체크: 일괄 작업·비교 대상"}
        {allowSelection ? " · 하트와 별점: 셀렉 평가" : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5 text-sm sm:px-4">
        <input
          type="search"
          aria-label="불러온 파일명 검색"
          placeholder="불러온 파일에서 이름 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input w-full min-w-0 sm:w-64"
        />
        <select
          aria-label="파일 정렬"
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="input min-w-34 flex-1 pr-8 sm:min-w-0 sm:flex-none"
        >
          <option value="natural">자연 이름순</option>
          <option value="name">이름순</option>
          <option value="captured">촬영일순</option>
          <option value="size">큰 파일순</option>
        </select>
        <select
          aria-label="사진 필터"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
          className="input min-w-34 flex-1 pr-8 sm:min-w-0 sm:flex-none"
        >
          <option value="all">모든 파일</option>
          <option value="selected">선택한 파일</option>
          {allowSelection && (
            <>
              <option value="liked">좋아요</option>
              <option value="rated">별점</option>
              <option value="unrated">미평가</option>
            </>
          )}
        </select>
        {filter === "rated" && (
          <select
            aria-label="최소 별점"
            value={minimumRating}
            onChange={(e) => setMinimumRating(Number(e.target.value))}
            className="input min-w-34 flex-1 pr-8 sm:min-w-0 sm:flex-none"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}점 이상
              </option>
            ))}
          </select>
        )}
        <label className="btn btn-secondary px-3.5 has-checked:border-brand-300 has-checked:bg-brand-50 has-checked:text-brand-700 dark:has-checked:border-brand-700 dark:has-checked:bg-brand-950/50 dark:has-checked:text-brand-200">
          <input
            type="checkbox"
            checked={groupByDate}
            onChange={(e) => setGroupByDate(e.target.checked)}
          />
          촬영일별 묶기
        </label>
        <button
          className="btn btn-ghost px-3 sm:ml-auto"
          onClick={() => setSelected(new Set(images.map((i) => i.id)))}
        >
          <ListChecks className="size-4" aria-hidden="true" />
          표시된 {images.length}개 선택
        </button>
      </div>
      {folders.length > 0 && (
        <div className="flex gap-2 overflow-x-auto overscroll-x-contain border-b px-3 py-2.5 sm:flex-wrap sm:px-4">
          {folders.map((folder) => (
            <button
              key={folder.id}
              className="btn btn-secondary shrink-0 rounded-xl px-3.5"
              onClick={() =>
                changeFolder([folderPath, folder.id].filter(Boolean).join("/"))
              }
            >
              📁 {folder.name}
            </button>
          ))}
        </div>
      )}
      {allowSelection && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-brand-50/40 px-3 py-2.5 text-sm sm:px-4 dark:bg-brand-950/20">
          <span className="text-zinc-700 dark:text-zinc-300">
            {policy?.label || "이 코드"} · 불러온 파일 중 미평가{" "}
            {allImages.length - evaluated}개
            {policy?.maxSelections
              ? ` · 최대 ${policy.maxSelections}개 평가 가능`
              : ""}
          </span>
          <span
            role="status"
            className={`badge ${pendingSaves ? "badge-brand" : failedEdits.size ? "badge-danger" : selectionsQuery.isSuccess ? "badge-success" : "badge-neutral"}`}
          >
            {pendingSaves
              ? `저장 중 (${pendingSaves})`
              : failedEdits.size
                ? `저장 실패 ${failedEdits.size}개`
                : selectionsQuery.isSuccess
                  ? "저장됨"
                  : "평가 불러오는 중"}
          </span>
          {deadline && (
            <span className="badge badge-warning">
              마감 {new Date(deadline).toLocaleString("ko-KR")}
            </span>
          )}
          {locked ? (
            <strong className="font-semibold text-amber-700 dark:text-amber-300">
              {policy?.submittedAt
                ? "최종 제출됨 · 관리자에게 재개를 요청하세요"
                : "마감되어 평가가 잠겼습니다"}
            </strong>
          ) : (
            <button
              className="btn btn-primary"
              disabled={
                !!pendingSaves ||
                !!failedEdits.size ||
                !selectionsQuery.isSuccess ||
                submitMutation.isPending
              }
              onClick={() => {
                if (
                  window.confirm(
                    "최종 제출하면 관리자가 재개할 때까지 평가를 변경할 수 없습니다. 제출할까요?",
                  )
                )
                  submitMutation.mutate();
              }}
            >
              <Send className="size-4" aria-hidden="true" />
              최종 제출
            </button>
          )}
          {!!undo.length && !locked && (
            <button
              className="btn btn-ghost px-3"
              disabled={!!pendingSaves || submitMutation.isPending}
              onClick={() => {
                if (!allowSelection || submitMutation.isPending || locked)
                  return;
                undo.forEach((edit) => selectionMutation.mutate(edit));
                setUndo([]);
              }}
            >
              <Undo2 className="size-4" aria-hidden="true" />
              마지막 평가 되돌리기
            </button>
          )}
          {selectedImages.length > 0 && !locked && (
            <>
              <button
                className="btn btn-secondary px-3.5"
                disabled={!!pendingSaves || submitMutation.isPending}
                onClick={() => bulkEvaluate({ liked: true })}
              >
                <Heart className="size-4 text-rose-500" aria-hidden="true" />
                선택 {selectedImages.length}개 좋아요
              </button>
              <select
                aria-label="선택 파일 일괄 별점"
                defaultValue=""
                disabled={!!pendingSaves || submitMutation.isPending}
                onChange={(e) => {
                  if (e.target.value)
                    bulkEvaluate({
                      rating:
                        e.target.value === "clear"
                          ? null
                          : Number(e.target.value),
                    });
                  e.target.value = "";
                }}
                className="input pr-8"
              >
                <option value="">일괄 별점</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}점
                  </option>
                ))}
                <option value="clear">별점 해제</option>
              </select>
            </>
          )}
        </div>
      )}
      {selectionsQuery.isError && allowSelection && (
        <div role="alert" className="alert alert-error mx-3 mt-3 sm:mx-4">
          평가 정보를 불러오지 못했습니다.{" "}
          <button
            className="font-medium underline underline-offset-4"
            onClick={() => void selectionsQuery.refetch()}
          >
            다시 시도
          </button>
        </div>
      )}
      {allowSelection && selectionsEndpoint && (
        <ActivityHistory
          endpoint={selectionsEndpoint.replace(/\/selections$/, "/events")}
          identity={codeId}
        />
      )}
      {(selectionError || failedEdits.size > 0) && (
        <div
          role="alert"
          className="alert alert-error mx-3 mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 sm:mx-4"
        >
          {selectionError || "저장하지 못한 변경이 있습니다."}
          {!!failedEdits.size && (
            <>
              <button
                className="min-h-11 font-medium underline underline-offset-4 disabled:opacity-50"
                disabled={!!pendingSaves || locked || submitMutation.isPending}
                onClick={() => {
                  if (!allowSelection || submitMutation.isPending || locked)
                    return;
                  failedEdits.forEach((edit) => selectionMutation.mutate(edit));
                }}
              >
                실패한 변경 다시 저장
              </button>
              <button
                className="min-h-11 font-medium underline underline-offset-4 disabled:opacity-50"
                disabled={!!pendingSaves || submitMutation.isPending}
                onClick={() => {
                  setFailedEdits(new Map());
                  setSelectionError(null);
                  void selectionsQuery.refetch();
                }}
              >
                실패한 변경 취소
              </button>
            </>
          )}
        </div>
      )}
      {isError && (
        <div
          role="alert"
          className="alert alert-error mx-3 mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 sm:mx-4"
        >
          사진을 더 불러오지 못했습니다.
          <button
            className="inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4"
            onClick={() => void fetchNextPage()}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            추가 사진 다시 시도
          </button>
        </div>
      )}
      {images.length === 0 && (
        <p className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
          {allImages.length ? (
            <SearchX
              className="size-8 text-zinc-300 dark:text-zinc-600"
              aria-hidden="true"
            />
          ) : (
            <ImageOff
              className="size-8 text-zinc-300 dark:text-zinc-600"
              aria-hidden="true"
            />
          )}
          {allImages.length
            ? "조건에 맞는 파일이 없습니다"
            : "이 폴더에는 표시할 미디어가 없습니다"}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={gridRef}
          className={
            viewMode === "grid" ? "flex min-h-0 flex-1 flex-col" : "hidden"
          }
        >
          <GridView
            images={images}
            selected={selected}
            onToggleSelect={toggleSelect}
            onBulkSelect={bulkSelect}
            onReplaceSelect={replaceSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={
              !isError &&
              hasNextPage &&
              viewMode === "grid" &&
              !search &&
              filter === "all"
            }
            isFetchingNextPage={isFetchingNextPage}
            onOpenReels={openReels}
            canSelect={allowSelection}
            markForDownload={allowDownload}
            guestSelections={guestSelections}
            onUpdateSelection={updateSelection}
            readOnly={locked || submitMutation.isPending}
            groupByDate={groupByDate}
          />
        </div>
        {viewMode === "reels" && (
          <ReelsView
            images={images}
            currentFileId={currentFileId}
            onRefreshImages={() => refetch()}
            onCurrentFileChange={setCurrentFileId}
            selected={selected}
            onToggleSelect={toggleSelect}
            onLoadMore={fetchNextPage}
            hasNextPage={!isError && hasNextPage && !search && filter === "all"}
            isFetchingNextPage={isFetchingNextPage}
            onExitReels={exitReels}
            canSelect={allowSelection}
            markForDownload={allowDownload}
            guestSelections={guestSelections}
            onUpdateSelection={
              locked || submitMutation.isPending ? undefined : updateSelection
            }
            readOnly={locked || submitMutation.isPending}
            allowOriginal={allowDownload}
            rawEndpointBase={rawEndpointBase}
          />
        )}
      </div>
      {selectedImages.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-t px-2 py-1 text-sm sm:px-3">
          <button
            ref={compareTriggerRef}
            className="btn btn-ghost px-3"
            disabled={
              selectedImages.length !== 2 ||
              selectedImages.some((i) => !i.mimeType.startsWith("image/"))
            }
            onClick={() => setComparing(true)}
          >
            <Columns2 className="size-4" aria-hidden="true" />
            선택한 두 사진 비교
          </button>
          <button
            className="btn btn-ghost px-3"
            onClick={() => setSelected(new Set())}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            선택 초기화
          </button>
        </div>
      )}
      {allowDownload && (
        <SelectionBar
          selectedIds={selectedImages.map((i) => i.id)}
          images={selectedImages}
          totalCount={allImages.length}
          rawEndpointBase={rawEndpointBase}
          onSelectAll={() => setSelected(new Set(allImages.map((i) => i.id)))}
          onClear={() => setSelected(new Set())}
        />
      )}
      {comparing && (
        <CompareDialog
          triggerRef={compareTriggerRef}
          images={selectedImages}
          onClose={closeCompare}
          allowOriginal={allowDownload}
          rawEndpointBase={rawEndpointBase}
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
function GalleryErrorView({
  error,
  onRetry,
  onGoHome,
  onAuthError,
}: GalleryErrorViewProps) {
  if (error instanceof DriveApiError && error.status === 401) {
    return <UnauthorizedRedirect onAuthError={onAuthError} />;
  }

  if (error instanceof DriveApiError && error.status === 403) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <p className="section-title">접근 권한이 없습니다</p>
        <p className="muted max-w-sm">이 폴더에 접근 권한이 없습니다.</p>
        <button onClick={onGoHome} className="btn btn-secondary mt-2">
          돌아가기
        </button>
      </div>
    );
  }

  if (error instanceof DriveApiError && error.status === 404) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <p className="section-title">폴더를 찾을 수 없습니다</p>
        <p className="muted max-w-sm">
          폴더 ID 가 존재하지 않거나 삭제되었을 수 있습니다.
        </p>
        <button onClick={onGoHome} className="btn btn-secondary mt-2">
          돌아가기
        </button>
      </div>
    );
  }

  if (error instanceof DriveApiError && error.status === 410) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <p className="section-title">이 갤러리는 더 이상 이용할 수 없습니다</p>
        <p className="muted max-w-sm">관리자에게 문의해 주세요.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
        <TriangleAlert className="size-6" aria-hidden="true" />
      </span>
      <p className="section-title">이미지를 불러오지 못했습니다</p>
      <p className="muted max-w-sm">{(error as Error).message}</p>
      <button onClick={onRetry} className="btn btn-primary mt-2">
        <RotateCcw className="size-4" aria-hidden="true" />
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
      window.location.pathname + window.location.search,
    );
    // 최초 마운트에만 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (onAuthError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="muted">다시 코드를 입력해 주세요.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="muted">로그인 페이지로 이동합니다...</p>
    </div>
  );
}
