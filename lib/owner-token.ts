import { getDb } from "@/lib/db/client";
import { accounts } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { refreshGoogleAccessToken } from "@/lib/google-oauth";

/** 소유자의 refresh_token 이 없거나 갱신에 실패했을 때 throw 한다 */
export class OwnerTokenRevokedError extends Error {
  constructor() {
    super("Owner access token is unavailable. Re-authentication required.");
    this.name = "OwnerTokenRevokedError";
  }
}

/**
 * DB accounts 테이블에서 소유자의 Google access_token 을 가져온다.
 * 만료 60초 이내이면 refresh_token 으로 갱신 후 DB 에 저장한다.
 *
 * @throws OwnerTokenRevokedError — refresh_token 없음 또는 갱신 실패
 */
export async function getOwnerAccessToken(userId: string): Promise<string> {
  const [account] = await getDb()
    .select()
    .from(accounts)
    .where(
      and(eq(accounts.userId, userId), eq(accounts.provider, "google"))
    )
    .limit(1);

  if (!account) {
    throw new OwnerTokenRevokedError();
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const isExpiringSoon =
    !account.expires_at || account.expires_at < nowSec + 60;

  if (!isExpiringSoon && account.access_token) {
    return account.access_token;
  }

  // 만료 임박 또는 만료됨 — refresh_token 으로 갱신
  if (!account.refresh_token) {
    throw new OwnerTokenRevokedError();
  }

  try {
    const refreshed = await refreshGoogleAccessToken(account.refresh_token);

    await getDb()
      .update(accounts)
      .set({
        access_token: refreshed.accessToken,
        expires_at: refreshed.expiresAt,
      })
      .where(
        and(eq(accounts.userId, userId), eq(accounts.provider, "google"))
      );

    return refreshed.accessToken;
  } catch {
    throw new OwnerTokenRevokedError();
  }
}
