import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import * as schema from "./schema";

/**
 * DB 클라이언트 팩토리.
 * DATABASE_URL 이 없으면 throw 한다 (빌드 시 정적 경로에서는 호출되지 않아야 한다).
 */
export function createDbClient() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL 환경변수가 설정되지 않았습니다. .env.local 에 DATABASE_URL 을 추가하세요."
    );
  }
  const sql = neon(url);
  return drizzle(sql, { schema });
}

// Node.js 프로세스 내 싱글톤
let _client: ReturnType<typeof createDbClient> | undefined;

export function getDb(): ReturnType<typeof createDbClient> {
  if (!_client) {
    _client = createDbClient();
  }
  return _client;
}
