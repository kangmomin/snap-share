import { Suspense } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SlugClient } from "./_components/SlugClient";

// static export 용 placeholder 셸 — 실제 slug 는 클라이언트가 pathname 에서 읽는다.
export function generateStaticParams() {
  return [{ slug: "__shell" }];
}

export default function SlugPage() {
  return (
    // useSearchParams() 를 쓰는 클라이언트 컴포넌트는 정적 페이지에서 Suspense 필수
    <Suspense fallback={<LoadingScreen />}>
      <SlugClient />
    </Suspense>
  );
}
