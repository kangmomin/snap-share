package store

import (
	"context"
	"fmt"
	"io/fs"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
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
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	// 동시 기동 인스턴스 간 직렬화 — 락 대기 후 적용 상태를 다시 읽으므로
	// 승자가 적용한 마이그레이션을 패자가 중복 실행하지 않는다.
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationLockKey); err != nil {
		return fmt.Errorf("acquire migration lock: %w", err)
	}
	defer conn.Exec(ctx, `SELECT pg_advisory_unlock($1)`, migrationLockKey)

	if _, err := conn.Exec(ctx,
		`CREATE TABLE IF NOT EXISTS snapshare_migrations (
			filename text PRIMARY KEY,
			applied_at timestamptz NOT NULL DEFAULT now()
		)`); err != nil {
		return fmt.Errorf("create migrations table: %w", err)
	}

	files, err := fs.Glob(fsys, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(files)

	applied := map[string]bool{}
	rows, err := conn.Query(ctx, `SELECT filename FROM snapshare_migrations`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		applied[name] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, f := range files {
		if applied[f] {
			continue
		}

		// baseline: drizzle 로 이미 스키마가 존재하는 파일은 실행 없이 기록만
		if probe, ok := baselineProbes[f]; ok {
			var exists bool
			if err := conn.QueryRow(ctx, probe).Scan(&exists); err != nil {
				return err
			}
			if exists {
				if _, err := conn.Exec(ctx,
					`INSERT INTO snapshare_migrations (filename) VALUES ($1)`, f); err != nil {
					return err
				}
				continue
			}
		}

		sql, err := fs.ReadFile(fsys, f)
		if err != nil {
			return err
		}
		if err := applyMigration(ctx, conn, f, string(sql)); err != nil {
			return fmt.Errorf("apply %s: %w", f, err)
		}
	}
	return nil
}

func applyMigration(ctx context.Context, conn *pgxpool.Conn, filename, sql string) error {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// drizzle-kit 이 생성한 SQL 은 statement 를 마커로 구분한다
	for _, stmt := range strings.Split(sql, "--> statement-breakpoint") {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		if _, err := tx.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO snapshare_migrations (filename) VALUES ($1)`, filename); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
