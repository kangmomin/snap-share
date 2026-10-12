"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users } from "lucide-react";
import { apiFetch } from "@/lib/api/client";

interface Member {
  userId: string;
  email: string;
  name: string;
  role: "editor" | "viewer";
}
export function ProjectMembers({ projectId }: { projectId: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const qc = useQueryClient();
  const key = ["project-members", projectId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      apiFetch<Member[]>(`/api/projects/${projectId}/members`, { signal }),
  });
  const action = useMutation({
    mutationFn: (remove?: string) =>
      apiFetch(
        `/api/projects/${projectId}/members${remove ? `/${encodeURIComponent(remove)}` : ""}`,
        {
          method: remove ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json" },
          body: remove
            ? undefined
            : JSON.stringify({ email: email.trim(), role }),
        },
      ),
    onSuccess: async () => {
      setEmail("");
      await qc.invalidateQueries({ queryKey: key });
    },
  });
  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          <Users className="size-5" />
        </span>
        <div>
          <h2 className="section-title">공동 관리와 결과 열람</h2>
          <p className="field-hint mt-1">
            Google 이메일을 확인한 가입자를 추가하세요. 공동 관리자는
            설정·코드·원본을 관리하고, 열람자는 결과와 미리보기만 확인합니다.
            루트 폴더 변경·멤버 관리·삭제는 소유자만 할 수 있습니다.
          </p>
        </div>
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate(undefined);
        }}
      >
        <input
          type="email"
          required
          aria-label="추가할 구성원 이메일"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="input min-w-0 flex-1"
          placeholder="등록된 Google 이메일"
        />
        <div className="flex gap-2">
          <select
            aria-label="구성원 권한"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="input flex-1 sm:flex-none"
          >
            <option value="viewer">결과 열람자</option>
            <option value="editor">공동 관리자</option>
          </select>
          <button disabled={action.isPending} className="btn btn-secondary">
            <UserPlus className="size-4" />
            구성원 추가
          </button>
        </div>
      </form>
      {query.isError && (
        <button
          className="link text-red-600 dark:text-red-400"
          onClick={() => void query.refetch()}
        >
          구성원 다시 불러오기
        </button>
      )}
      {action.isError && (
        <p role="alert" className="alert alert-error">
          {action.error.message}
        </p>
      )}
      {!!query.data?.length && (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {query.data.map((member) => (
            <li
              key={member.userId}
              className="flex items-center justify-between gap-2 py-1 pr-1 pl-4 text-sm"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate text-zinc-800 dark:text-zinc-200">
                  {member.email}
                </span>{" "}
                <span
                  className={`badge ${
                    member.role === "editor" ? "badge-brand" : "badge-neutral"
                  }`}
                >
                  {member.role === "editor" ? "공동 관리자" : "결과 열람자"}
                </span>
              </span>
              <button
                disabled={action.isPending}
                className="btn btn-danger-ghost shrink-0 px-3"
                onClick={() => {
                  if (window.confirm(`${member.email}님의 접근을 회수할까요?`))
                    action.mutate(member.userId);
                }}
              >
                접근 회수
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
