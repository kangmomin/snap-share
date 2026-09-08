package store

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io/fs"
	"log"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// 마이그레이션 직렬화용 advisory lock 키 (임의 상수 — 다른 앱과 겹치지만 않으면 됨)
const migrationLockKey = 7215841102

// drizzle 시절 이미 적용된 스키마를 실행 없이 적용된 것으로 기록하기 위한
// 파일별 존재 확인 쿼리. 새 마이그레이션은 여기 추가하지 않는다 (그냥 실행됨).
var baselineProbes = map[string]string{
	"migrations/0000_clumsy_true_believers.sql": `SELECT to_regclass('public.projects') IS NOT NULL`,
	"migrations/0001_futuristic_reaper.sql":     `SELECT to_regclass('public.selections') IS NOT NULL`,
}

// Migrate 는 migrations/*.sql 을 순서대로 적용한다 (구 drizzle-kit 파이프라인 대체).
// 적용 이력은 snapshare_migrations 테이블에 기록된다. 여러 인스턴스가 동시에
// 기동해도 advisory lock 으로 직렬화된다.
func (s *Store) Migrate(ctx context.Context, fsys fs.FS) error {
	// [Assumption] Startup migrations must finish within two minutes, including lock waits.
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '120s'; SET LOCAL lock_timeout = '120s'`); err != nil {
		return err
	}
	// Transaction-scoped locking also works through transaction-pooling proxies.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, migrationLockKey); err != nil {
		return fmt.Errorf("acquire migration lock: %w", err)
	}

	if _, err := tx.Exec(ctx,
		`CREATE TABLE IF NOT EXISTS snapshare_migrations (
			filename text PRIMARY KEY,
			applied_at timestamptz NOT NULL DEFAULT now(),
 checksum text
		)`); err != nil {
		return fmt.Errorf("create migrations table: %w", err)
	}

	if _, err := tx.Exec(ctx, `ALTER TABLE snapshare_migrations ADD COLUMN IF NOT EXISTS checksum text`); err != nil {
		return err
	}

	files, err := fs.Glob(fsys, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(files)

	applied := map[string]*string{}
	rows, err := tx.Query(ctx, `SELECT filename,checksum FROM snapshare_migrations`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		var checksum *string
		if err := rows.Scan(&name, &checksum); err != nil {
			rows.Close()
			return err
		}
		applied[name] = checksum
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, f := range files {
		sql, err := fs.ReadFile(fsys, f)
		if err != nil {
			return err
		}
		checksum := fmt.Sprintf("%x", sha256.Sum256(sql))
		if previous, exists := applied[f]; exists {
			if previous != nil && *previous != checksum {
				return fmt.Errorf("migration checksum mismatch: %s", f)
			}
			if previous == nil {
				if _, err := tx.Exec(ctx, `UPDATE snapshare_migrations SET checksum=$2 WHERE filename=$1`, f, checksum); err != nil {
					return err
				}
			}
			continue
		}
		baseline := false
		if probe, ok := baselineProbes[f]; ok {
			if err := tx.QueryRow(ctx, probe).Scan(&baseline); err != nil {
				return err
			}
			if baseline {
				if err := verifyBaseline(ctx, tx, f); err != nil {
					return err
				}
			}
		}
		if !baseline {
			log.Printf("applying migration %s", f)
			if err := applyMigration(ctx, tx, string(sql)); err != nil {
				return fmt.Errorf("apply %s: %w", f, err)
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO snapshare_migrations(filename,checksum) VALUES($1,$2)`, f, checksum); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func applyMigration(ctx context.Context, tx pgx.Tx, sql string) error {
	for _, stmt := range strings.Split(sql, "--> statement-breakpoint") {
		if stmt = strings.TrimSpace(stmt); stmt == "" {
			continue
		}
		if _, err := tx.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}

// Reject incomplete legacy schemas instead of silently recording an entire migration as applied.
func verifyBaseline(ctx context.Context, tx pgx.Tx, filename string) error {
	columns := map[string][]string{
		"user":        {"id", "name", "email", "image"},
		"account":     {"userId", "provider", "providerAccountId", "access_token", "expires_at", "id_token", "scope", "token_type"},
		"projects":    {"id", "user_id", "title", "folder_id", "share_mode", "slug", "created_at", "updated_at"},
		"share_codes": {"id", "project_id", "code", "memo", "expires_at", "revoked_at", "created_at"},
	}
	constraints := []string{"projects_user_id_user_id_fk", "projects_slug_unique", "share_codes_project_id_projects_id_fk", "share_codes_code_unique"}
	if strings.Contains(filename, "0001_") {
		columns = map[string][]string{"projects": {"purpose"}, "selections": {"id", "project_id", "code_id", "drive_file_id", "file_name", "liked", "rating", "created_at", "updated_at"}}
		constraints = []string{"selections_project_id_projects_id_fk", "selections_code_id_share_codes_id_fk", "selections_rating_range"}
		var unique bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.selections_project_code_file_uniq') AND indisunique)`).Scan(&unique); err != nil {
			return err
		}
		if !unique {
			return fmt.Errorf("incomplete baseline %s: missing unique selection index", filename)
		}
	}
	for table, required := range columns {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=ANY($2)`, table, required).Scan(&n); err != nil {
			return err
		}
		if n != len(required) {
			return fmt.Errorf("incomplete baseline %s: %s columns", filename, table)
		}
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace AND conname=ANY($1)`, constraints).Scan(&n); err != nil {
		return err
	}
	if n != len(constraints) {
		return fmt.Errorf("incomplete baseline %s: missing constraints", filename)
	}
	return nil
}
