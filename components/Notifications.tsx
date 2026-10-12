"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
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
  const unread = query.data?.events.filter((event) => event.unread).length ?? 0;
  return (
    <details className="disclosure card mb-6 px-4 open:pb-4 sm:px-5">
      <summary className="py-2.5">
        <span className="flex items-center gap-2.5">
          <span
            className={`relative flex size-8 items-center justify-center rounded-full ${
              query.data?.enabled && unread
                ? "bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-300"
                : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
            }`}
          >
            <Bell className="size-4" />
            {query.data?.enabled && unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-zinc-900" />
            )}
          </span>
          <span className="text-sm">
            {`완료 알림 ${
              query.data?.enabled ? `(${unread}개 새 알림)` : ""
            }`.trim()}
          </span>
        </span>
      </summary>
      {query.isError ? (
        <button className="link" onClick={() => void query.refetch()}>
          알림 다시 불러오기
        </button>
      ) : (
        query.data && (
          <div className="mt-1 border-t border-zinc-100 pt-2 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={query.data.enabled}
                  disabled={update.isPending}
                  onChange={(e) => update.mutate({ enabled: e.target.checked })}
                  className="size-4"
                />
                앱 내 제출 완료 알림 표시
              </label>
              {query.data.enabled && (
                <button
                  className="btn btn-ghost px-3"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ read: true })}
                >
                  <CheckCheck className="size-4" />
                  모두 읽음
                </button>
              )}
            </div>
            {query.data.enabled && (
              <>
                <ul className="max-h-72 divide-y divide-zinc-100 overflow-auto text-sm dark:divide-zinc-800">
                  {query.data.events.map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2.5"
                    >
                      {event.unread && (
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full bg-brand-500"
                        />
                      )}
                      <Link
                        className="font-medium text-zinc-800 hover:text-brand-600 hover:underline dark:text-zinc-200 dark:hover:text-brand-300"
                        href={`/projects/${event.projectId}/selections`}
                      >
                        {event.title} · {event.recipient} 최종 제출
                        {event.unread ? " · 새 알림" : ""}
                      </Link>
                      <time className="text-xs text-zinc-500 dark:text-zinc-400">
                        {new Date(event.createdAt).toLocaleString("ko-KR")}
                      </time>
                    </li>
                  ))}
                </ul>
                {!query.data.events.length && (
                  <p className="muted py-2">아직 완료 알림이 없습니다.</p>
                )}
              </>
            )}
          </div>
        )
      )}
      {update.isError && (
        <p role="alert" className="alert alert-error mt-2">
          {update.error.message}
        </p>
      )}
    </details>
  );
}
