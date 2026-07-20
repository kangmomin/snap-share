import { SelectionsClient } from "./_components/SelectionsClient";

// static export 용 placeholder 셸 (부모 라우트와 동일한 패턴)
export function generateStaticParams() {
  return [{ projectId: "__shell" }];
}

export default function SelectionsPage() {
  return <SelectionsClient />;
}
