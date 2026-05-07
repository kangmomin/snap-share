import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

/** Google OAuth access token 갱신 */
async function refreshAccessToken(refreshToken: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });

  if (!response.ok) {
    throw new Error("Failed to refresh access token");
  }

  const data = (await response.json()) as {
    access_token: string;
    expires_in: number;
    token_type: string;
  };

  return {
    accessToken: data.access_token,
    // expires_in 은 초 단위 — Date.now() 와 비교하려면 초 단위로 변환
    expiresAt: Math.floor(Date.now() / 1000) + data.expires_in,
  };
}

const nextAuth = NextAuth({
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
        const refreshed = await refreshAccessToken(token.refreshToken);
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
