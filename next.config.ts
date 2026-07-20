import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Go 서버가 out/ 을 서빙하는 static export 구조.
  // 동적 라우트는 __shell placeholder 를 생성하고 Go 가 rewrite 한다.
  output: "export",
  // 기본 이미지 로더는 Node 서버가 필요하므로 export 에서 비활성화
  images: { unoptimized: true },
  // trailingSlash 는 기본값(false) 유지 — 산출물이 <route>.html 형태가 되어
  // Go 의 파일 매핑 규칙(webfs)과 1:1 로 대응된다.
};

export default nextConfig;
