import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session extends DefaultSession {
    // accessToken 은 JWT 에만 보관 — 클라이언트에 노출 안 함
    error?: "RefreshAccessTokenError";
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}

// next-auth/jwt 는 @auth/core/jwt 를 re-export 하므로 원본 모듈을 augment
declare module "@auth/core/jwt" {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    /** Unix timestamp in seconds (Google 반환값 기준) */
    expiresAt?: number;
    error?: "RefreshAccessTokenError";
  }
}
