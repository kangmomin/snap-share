"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";

export function Notifications() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: ({ signal }) =>
      apiFetch<{
        enabled: boolean;
        events: {
          id: number;
          projectId: string;
          title: string;
          recipient: string;
          createdAt: string;
          unread: boolean;
        }[];
      }>("/api/account/notifications", { signal }),
  });
  const update = useMutation({
    mutationFn: (body: object) =>
      apiFetch("/api/account/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
  return (
    <details className="mb-6 rounded-xl border bg-white p-4 dark:bg-zinc-900">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">
        완료 알림{" "}
        {query.data?.enabled
          ? `(${query.data.events.filter((event) => event.unread).length}개 새 알림)`
          : ""}
      </summary>
      {query.isError ? (
        <button
          className="min-h-11 underline"
          onClick={() => void query.refetch()}
        >
          알림 다시 불러오기
        </button>
      ) : (
        query.data && (
          <>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={query.data.enabled}
                disabled={update.isPending}
                onChange={(e) => update.mutate({ enabled: e.target.checked })}
              />
              앱 내 제출 완료 알림 표시
            </label>
            {query.data.enabled && (
              <>
                <button
                  className="min-h-11 text-sm underline"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ read: true })}
                >
                  모두 읽음
                </button>
                <ul className="max-h-72 overflow-auto text-sm">
                  {query.data.events.map((event) => (
                    <li key={event.id} className="border-t py-3">
                      <Link
                        className="underline"
                        href={`/projects/${event.projectId}/selections`}
                      >
                        {event.title} · {event.recipient} 최종 제출
                        {event.unread ? " · 새 알림" : ""}
                      </Link>
                      <time className="ml-2 text-xs text-zinc-500">
                        {new Date(event.createdAt).toLocaleString("ko-KR")}
                      </time>
                    </li>
                  ))}
                </ul>
                {!query.data.events.length && (
                  <p className="text-sm text-zinc-500">
                    아직 완료 알림이 없습니다.
                  </p>
                )}
              </>
            )}
          </>
        )
      )}
      {update.isError && (
        <p role="alert" className="text-red-600">
          {update.error.message}
        </p>
      )}
    </details>
  );
}
