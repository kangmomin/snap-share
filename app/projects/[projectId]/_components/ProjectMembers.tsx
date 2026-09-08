"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
    <section className="space-y-3 rounded-xl border bg-white p-5 dark:bg-zinc-900">
      <h2 className="font-semibold">공동 관리와 결과 열람</h2>
      <p className="text-xs text-zinc-500">
        Google 이메일을 확인한 가입자를 추가하세요. 공동 관리자는
        설정·코드·원본을 관리하고, 열람자는 결과와 미리보기만 확인합니다. 루트
        폴더 변경·멤버 관리·삭제는 소유자만 할 수 있습니다.
      </p>
      <form
        className="flex flex-wrap gap-2"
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
          className="min-h-11 min-w-0 rounded border bg-transparent px-3"
          placeholder="등록된 Google 이메일"
        />
        <select
          aria-label="구성원 권한"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="min-h-11 rounded border bg-transparent px-2"
        >
          <option value="viewer">결과 열람자</option>
          <option value="editor">공동 관리자</option>
        </select>
        <button
          disabled={action.isPending}
          className="min-h-11 rounded border px-3"
        >
          구성원 추가
        </button>
      </form>
      {query.isError && (
        <button
          className="min-h-11 text-red-600 underline"
          onClick={() => void query.refetch()}
        >
          구성원 다시 불러오기
        </button>
      )}
      {action.isError && (
        <p role="alert" className="text-sm text-red-600">
          {action.error.message}
        </p>
      )}
      <ul>
        {query.data?.map((member) => (
          <li
            key={member.userId}
            className="flex items-center justify-between gap-2 border-t py-2 text-sm"
          >
            <span>
              {member.email} ·{" "}
              {member.role === "editor" ? "공동 관리자" : "결과 열람자"}
            </span>
            <button
              disabled={action.isPending}
              className="min-h-11 px-3 text-red-600"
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
    </section>
  );
}
