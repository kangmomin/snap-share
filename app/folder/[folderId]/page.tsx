import { redirect } from "next/navigation";

// 이전 버전 폴더 직접 접근 경로 — /dashboard 로 redirect
export default function FolderPage() {
  redirect("/dashboard");
}
