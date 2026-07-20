import { ProjectDetailClient } from "./_components/ProjectDetailClient";

// static export 용 placeholder 셸 — Go 서버가 /projects/<id> 요청을
// 이 셸 HTML 로 rewrite 하고, 실제 projectId 는 클라이언트가 pathname 에서 읽는다.
export function generateStaticParams() {
  return [{ projectId: "__shell" }];
}

export default function ProjectDetailPage() {
  return <ProjectDetailClient />;
}
