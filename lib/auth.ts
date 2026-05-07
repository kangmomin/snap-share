import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { db } from "@/lib/db/client";
import { accounts } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { refreshGoogleAccessToken } from "@/lib/google-oauth";

const nextAuth = NextAuth({
  adapter: DrizzleAdapter(db),
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          // refresh_token 을 항상 발급받기 위해 consent 강제
          prompt: "consent",
          access_type: "offline",
          response_type: "code",
          scope: [
            "openid",
            "email",
            "profile",
            "https://www.googleapis.com/auth/drive.readonly",
          ].join(" "),
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account }) {
      // 최초 로그인: account 에서 토큰 정보 저장
      if (account) {
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        // account.expires_at 은 초 단위 Unix timestamp
        token.expiresAt = account.expires_at;
        return token;
      }

      // 아직 유효한 토큰
      if (
        token.expiresAt &&
        Date.now() / 1000 < token.expiresAt - 60 // 60초 여유
      ) {
        return token;
      }

      // 토큰 만료 — 갱신 시도
      if (!token.refreshToken) {
        return { ...token, error: "RefreshAccessTokenError" as const };
      }

      try {
        const refreshed = await refreshGoogleAccessToken(token.refreshToken);

        // accounts 테이블의 access_token / expires_at 도 업데이트
        // (getOwnerAccessToken 이 DB 에서 최신 토큰을 읽을 수 있도록)
        if (token.sub) {
          await db
            .update(accounts)
            .set({
              access_token: refreshed.accessToken,
              expires_at: refreshed.expiresAt,
            })
            .where(
              and(
                eq(accounts.userId, token.sub),
                eq(accounts.provider, "google")
              )
            );
        }

        return {
          ...token,
          accessToken: refreshed.accessToken,
          expiresAt: refreshed.expiresAt,
          error: undefined,
        };
      } catch {
        return { ...token, error: "RefreshAccessTokenError" as const };
      }
    },

    async session({ session, token }) {
      // accessToken 은 JWT 에만 보관 — 클라이언트에 노출 안 함
      // error 는 클라이언트가 재로그인 유도에 필요하므로 session 에 포함
      session.error = token.error as "RefreshAccessTokenError" | undefined;
      if (session.user) {
        session.user.id = token.sub ?? "";
      }
      return session;
    },
  },
  pages: {
    signIn: "/",
  },
  session: {
    strategy: "jwt",
  },
});

export const { handlers, auth, signIn, signOut } = nextAuth;
export const { GET, POST } = nextAuth.handlers;
