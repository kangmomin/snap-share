import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  const development = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    // Production remains a static export served by Go; development proxies the API.
    output: development ? undefined : "export",
    images: { unoptimized: true },
    ...(development ? {
      rewrites: async () => [{
        source: "/api/:path*",
        destination: `${process.env.DEV_API_ORIGIN ?? "http://127.0.0.1:3001"}/api/:path*`,
      }],
    } : {}),
  };
}
