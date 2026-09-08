"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { useProjectGate } from "@/lib/api/use-project-gate";
import { ErrorScreen } from "@/components/ErrorScreen";
import { LoadingScreen } from "@/components/LoadingScreen";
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
    <main className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link
            href={`/projects/${projectId}`}
            className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
          >
            ← {project.title}
          </Link>
          <h1 className="font-semibold text-zinc-900 dark:text-zinc-50">
            셀렉 결과
          </h1>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
          <button
            className="min-h-11 underline"
            disabled={selectionsQuery.isFetching}
            onClick={() => void selectionsQuery.refetch()}
          >
            결과 새로고침
          </button>
          <time>
            마지막 동기화:{" "}
            {selectionsQuery.dataUpdatedAt
              ? new Date(selectionsQuery.dataUpdatedAt).toLocaleString("ko-KR")
              : "아직 없음"}
          </time>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={polling}
              onChange={(e) => setPolling(e.target.checked)}
            />
            30초마다 자동 갱신
          </label>
        </div>
        {selectionsQuery.isError && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            최신 결과를 불러오지 못했습니다. 이전 결과를 표시합니다.
          </p>
        )}
        {project.role !== "viewer" && (
          <ActivityHistory
            endpoint={`/api/projects/${projectId}/events`}
            participants={selectionsQuery.data?.participants}
          />
        )}

        {project.purpose !== "select" ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
            <p className="font-medium">셀렉용 프로젝트가 아닙니다.</p>
            <p className="mt-1 text-sm">
              프로젝트 설정에서 용도를 &quot;셀렉용&quot;으로 변경해야 결과를
              수집할 수 있습니다.
            </p>
          </div>
        ) : (
          <SelectionResultsView
            projectId={projectId}
            initialRows={rows}
            participants={selectionsQuery.data?.participants}
            canDownload={project.role !== "viewer"}
          />
        )}
      </div>
    </main>
  );
}
