"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useProjectGate } from "@/lib/api/use-project-gate";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
import { AppHeader } from "@/components/AppHeader";
import { ActivityHistory } from "@/components/ActivityHistory";
import { NotFoundScreen } from "@/components/NotFoundScreen";
import { SelectionResultsView, type Participant } from "./SelectionResultsView";

interface SelectionsResponse {
  participants?: Participant[];
  rows: {
    codeId: string;
    driveFileId: string;
    fileName: string;
    liked: boolean;
    rating: number | null;
    updatedAt: string;
    codeMemo: string | null;
    codeLabel: string;
    folderPath?: string;
  }[];
}

export function SelectionsClient() {
  const [polling, setPolling] = useState(false);
  const {
    projectId,
    user,
    authLoading,
    authError,
    retry,
    projectQuery,
    isNotFound,
    enabled,
  } = useProjectGate();

  const selectionsQuery = useQuery<SelectionsResponse>({
    queryKey: ["project-selections", projectId],
    queryFn: ({ signal }) =>
      apiFetch<SelectionsResponse>(`/api/projects/${projectId}/selections`, {
        signal,
      }),
    enabled,
    refetchInterval: polling ? 30_000 : false,
  });

  if (authError) {
    return <ErrorScreen message="세션을 확인하지 못했습니다" onRetry={retry} />;
  }

  if (isNotFound) {
    return (
      <NotFoundScreen
        title="프로젝트를 찾을 수 없습니다"
        actionHref="/dashboard"
        actionLabel="대시보드로 돌아가기"
      />
    );
  }

  if (
    authLoading ||
    !user ||
    projectQuery.isPending ||
    selectionsQuery.isPending
  ) {
    return <LoadingScreen />;
  }

  if (
    projectQuery.isError ||
    (selectionsQuery.isError && !selectionsQuery.data)
  ) {
    return (
      <ErrorScreen
        message="셀렉 결과를 불러오지 못했습니다"
        error={projectQuery.error ?? selectionsQuery.error}
        onRetry={() => {
          void projectQuery.refetch();
          void selectionsQuery.refetch();
        }}
      />
    );
  }

  const project = projectQuery.data;
  const rows = selectionsQuery.data?.rows ?? [];

  return (
    <main className="min-h-screen bg-background">
      <AppHeader
        back={{ href: `/projects/${projectId}`, label: project.title }}
        title="셀렉 결과"
      />

      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400">
          <button
            className="btn btn-secondary"
            disabled={selectionsQuery.isFetching}
            onClick={() => void selectionsQuery.refetch()}
          >
            <RefreshCw
              className={`size-4 ${selectionsQuery.isFetching ? "animate-spin" : ""}`}
            />
            결과 새로고침
          </button>
          <time className="tabular-nums">
            마지막 동기화:{" "}
            {selectionsQuery.dataUpdatedAt
              ? new Date(selectionsQuery.dataUpdatedAt).toLocaleString("ko-KR")
              : "아직 없음"}
          </time>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={polling}
              onChange={(e) => setPolling(e.target.checked)}
            />
            30초마다 자동 갱신
          </label>
        </div>
        {selectionsQuery.isError && (
          <p role="alert" className="alert alert-error">
            최신 결과를 불러오지 못했습니다. 이전 결과를 표시합니다.
          </p>
        )}
        {project.role !== "viewer" && (
          <ActivityHistory
            endpoint={`/api/projects/${projectId}/events`}
            participants={selectionsQuery.data?.participants}
          />
        )}

        <SelectionResultsView
          projectId={projectId}
          initialRows={rows}
          participants={selectionsQuery.data?.participants}
          canDownload={project.role !== "viewer"}
        />
      </div>
    </main>
  );
}
