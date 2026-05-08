#!/usr/bin/env node
/**
 * Drizzle 마이그레이션을 Neon HTTP 드라이버로 직접 적용한다.
 *
 * drizzle-kit migrate 가 Neon HTTP 환경에서 hang 하는 이슈 회피용.
 * Railway pre-deploy / 로컬 모두 동일하게 사용 가능.
 *
 * 흐름:
 *   1. lib/db/migrations/meta/_journal.json 에서 마이그레이션 순서 읽기
 *   2. drizzle.__drizzle_migrations 테이블이 없으면 생성
 *   3. 각 SQL 을 hash 비교로 미적용 분만 순서대로 실행
 *   4. 실행 성공한 마이그레이션을 __drizzle_migrations 에 기록
 */
import { neon } from "@neondatabase/serverless";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const MIGRATIONS_DIR = join(ROOT, "lib/db/migrations");

// Production(Railway 등)은 platform 환경변수에 DATABASE_URL 이 주입되므로 그대로 사용.
// 로컬에서는 .env.local 을 옵트인으로 읽는다 (dotenv 의존 추가 회피).
if (!process.env.DATABASE_URL) {
  const envPath = join(ROOT, ".env.local");
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
      }
    }
  }
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL 환경변수가 필요합니다.");
  process.exit(1);
}

const sql = neon(DATABASE_URL);

function sha256(s) {
  return createHash("sha256").update(s).digest("hex");
}

async function ensureMigrationsTable() {
  await sql.query("CREATE SCHEMA IF NOT EXISTS drizzle");
  await sql.query(`
    CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash TEXT NOT NULL,
      created_at BIGINT
    )
  `);
}

async function getAppliedHashes() {
  const rows = await sql.query(
    "SELECT hash FROM drizzle.__drizzle_migrations"
  );
  return new Set(rows.map((r) => r.hash));
}

async function applyMigration(tag) {
  const path = join(MIGRATIONS_DIR, `${tag}.sql`);
  const content = readFileSync(path, "utf8");
  const hash = sha256(content);

  const statements = content
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await sql.query(stmt);
  }

  await sql.query(
    "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
    [hash, Date.now()]
  );

  return hash;
}

async function main() {
  const journalPath = join(MIGRATIONS_DIR, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));

  await ensureMigrationsTable();
  const applied = await getAppliedHashes();

  let appliedCount = 0;
  for (const entry of journal.entries) {
    const path = join(MIGRATIONS_DIR, `${entry.tag}.sql`);
    const hash = sha256(readFileSync(path, "utf8"));

    if (applied.has(hash)) {
      console.log(`✓ skip ${entry.tag} (already applied)`);
      continue;
    }

    process.stdout.write(`→ apply ${entry.tag} ... `);
    try {
      await applyMigration(entry.tag);
      console.log("OK");
      appliedCount += 1;
    } catch (err) {
      console.log("FAIL");
      console.error(err);
      process.exit(1);
    }
  }

  console.log(`\nDone. ${appliedCount} migration(s) applied.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
