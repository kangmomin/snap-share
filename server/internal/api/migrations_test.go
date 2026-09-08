package api

import (
	"context"
	"io/fs"
	"os"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func migrationFiles(t *testing.T) fstest.MapFS {
	t.Helper()
	files := fstest.MapFS{}
	err := fs.WalkDir(os.DirFS("../.."), "migrations", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		bytes, err := os.ReadFile("../../" + path)
		if err != nil {
			return err
		}
		files[path] = &fstest.MapFile{Data: bytes}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}
func TestIntegrationMigrationChecksumAndAtomicRollback(t *testing.T) {
	f := newAPIFixture(t, "download")
	files := migrationFiles(t)
	files["migrations/0002_project_resource_key.sql"].Data = []byte("SELECT 1")
	if err := f.server.Store.Migrate(t.Context(), files); err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("changed migration accepted: %v", err)
	}
	files = migrationFiles(t)
	files["migrations/0003_failing_test.sql"] = &fstest.MapFile{Data: []byte("CREATE TABLE migration_rollback_test(id int);\n--> statement-breakpoint\n SELECT nonexistent_test_function();")}
	if err := f.server.Store.Migrate(t.Context(), files); err == nil {
		t.Fatal("invalid migration accepted")
	}
	var exists bool
	if err := f.db.QueryRow(t.Context(), `SELECT to_regclass('public.migration_rollback_test') IS NOT NULL`).Scan(&exists); err != nil {
		t.Fatal(err)
	}
	if exists {
		t.Fatal("failed migration leaked partial DDL")
	}
	if err := f.server.Store.Migrate(t.Context(), migrationFiles(t)); err != nil {
		t.Fatal(err)
	}
}
func TestIntegrationMigrationLegacyBaseline(t *testing.T) {
	f := newAPIFixture(t, "download")
	if _, err := f.db.Exec(t.Context(), `DROP SCHEMA public CASCADE;CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	files := migrationFiles(t)
	for _, name := range []string{"migrations/0000_clumsy_true_believers.sql", "migrations/0001_futuristic_reaper.sql"} {
		if _, err := f.db.Exec(t.Context(), string(files[name].Data)); err != nil {
			t.Fatal(err)
		}
	}

	if err := f.server.Store.Migrate(t.Context(), migrationFiles(t)); err != nil {
		t.Fatalf("valid legacy baseline rejected: %v", err)
	}
	if _, err := f.db.Exec(t.Context(), `DELETE FROM snapshare_migrations WHERE filename LIKE '%0001_%'; ALTER TABLE selections DROP CONSTRAINT selections_rating_range`); err != nil {
		t.Fatal(err)
	}
	if err := f.server.Store.Migrate(t.Context(), migrationFiles(t)); err == nil || !strings.Contains(err.Error(), "incomplete baseline") {
		t.Fatalf("partial baseline accepted: %v", err)
	}
}
func TestIntegrationMigrationLockHonorsDeadline(t *testing.T) {
	f := newAPIFixture(t, "download")
	tx, err := f.db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(t.Context(), `SELECT pg_advisory_xact_lock(7215841102)`); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	started := time.Now()
	if err := f.server.Store.Migrate(ctx, migrationFiles(t)); err == nil {
		t.Fatal("migration bypassed lock")
	}
	if time.Since(started) > time.Second {
		t.Fatal("migration ignored request deadline")
	}
	if err := tx.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := f.server.Store.Migrate(t.Context(), migrationFiles(t)); err != nil {
		t.Fatalf("lock was not released: %v", err)
	}
}
