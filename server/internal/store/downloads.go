package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

const DownloadLease = 15 * time.Second

type DownloadActor struct {
	UserID string
	CodeID string
}

type DownloadJob struct {
	ID        string    `json:"id"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type ActiveDownloadsError struct{ Count int }

func (e *ActiveDownloadsError) Error() string {
	return fmt.Sprintf("다운로드 %d건이 진행 중입니다. 중단한 뒤 권한을 변경할까요?", e.Count)
}

// Every admission takes the project lock used by permission changes.
func (s *Store) BeginDownload(ctx context.Context, projectID string, actor DownloadActor, kind, parentID string) (*DownloadJob, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID))
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, PolicyError("PROJECT_NOT_FOUND")
	}
	if err := checkPermissionTransition(ctx, tx, projectID, ""); err != nil {
		return nil, err
	}
	if actor.CodeID != "" {
		c, err := scanShareCode(tx.QueryRow(ctx, `SELECT `+shareCodeReturnCols+` FROM share_codes WHERE id=$1::uuid AND project_id=$2::uuid FOR UPDATE`, actor.CodeID, projectID))
		if err != nil {
			return nil, err
		}
		if c == nil || c.RevokedAt != nil || (c.ExpiresAt != nil && !c.ExpiresAt.After(time.Now())) {
			return nil, PolicyError("GUEST_INACTIVE")
		}
		if !p.GuestOpen() || !p.GuestPermissions(c).AllowDownload {
			return nil, PolicyError("DOWNLOAD_DISABLED")
		}
	} else if actor.UserID != p.UserID {
		var editor bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM project_members WHERE project_id=$1::uuid AND user_id=$2 AND role='editor')`, projectID, actor.UserID).Scan(&editor); err != nil {
			return nil, err
		}
		if !editor || p.Lifecycle == "trashed" {
			return nil, PolicyError("DOWNLOAD_DISABLED")
		}
	}
	if parentID != "" {
		var valid bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM download_jobs WHERE id=$1::uuid AND project_id=$2::uuid AND kind='session' AND coalesce(code_id::text,'')=$3 AND coalesce(user_id,'')=$4 AND cancelled_at IS NULL AND expires_at>now())`, parentID, projectID, actor.CodeID, actor.UserID).Scan(&valid); err != nil {
			return nil, err
		}
		if !valid {
			return nil, PolicyError("DOWNLOAD_CANCELLED")
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM download_jobs WHERE project_id=$1::uuid AND expires_at<=now()`, projectID); err != nil {
		return nil, err
	}
	var job DownloadJob
	if err := tx.QueryRow(ctx, `INSERT INTO download_jobs(project_id,code_id,user_id,kind,parent_id) VALUES($1::uuid,nullif($2,'')::uuid,nullif($3,''),$4,nullif($5,'')::uuid) RETURNING id::text,expires_at`, projectID, actor.CodeID, actor.UserID, kind, parentID).Scan(&job.ID, &job.ExpiresAt); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &job, nil
}

func (s *Store) RenewDownload(ctx context.Context, projectID, jobID string, actor DownloadActor) (*DownloadJob, error) {
	var job DownloadJob
	err := s.pool.QueryRow(ctx, `UPDATE download_jobs j SET expires_at=now()+interval '15 seconds'
 WHERE j.id=$1::uuid AND j.project_id=$2::uuid AND j.kind='session'
 AND coalesce(j.code_id::text,'')=$3 AND coalesce(j.user_id,'')=$4
 AND j.cancelled_at IS NULL AND j.expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM permission_transitions t WHERE t.project_id=j.project_id AND t.expires_at>now() AND (t.code_id IS NULL OR t.code_id=j.code_id))
 RETURNING j.id::text,j.expires_at`, jobID, projectID, actor.CodeID, actor.UserID).Scan(&job.ID, &job.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, PolicyError("DOWNLOAD_CANCELLED")
	}
	return &job, err
}

func (s *Store) EndDownload(ctx context.Context, projectID, jobID string, actor DownloadActor) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM download_jobs WHERE id=$1::uuid AND project_id=$2::uuid AND coalesce(code_id::text,'')=$3 AND coalesce(user_id,'')=$4`, jobID, projectID, actor.CodeID, actor.UserID)
	return err
}

// Streams acknowledge interruption only after their upstream body has been closed.
func (s *Store) CheckDownloadStream(ctx context.Context, jobID string) (time.Time, error) {
	var expires time.Time
	err := s.pool.QueryRow(ctx, `SELECT j.expires_at FROM download_jobs j
 WHERE j.id=$1::uuid AND j.kind='stream' AND j.cancelled_at IS NULL AND j.expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM permission_transitions t WHERE t.project_id=j.project_id AND t.expires_at>now() AND (t.code_id IS NULL OR t.code_id=j.code_id))
 AND (j.parent_id IS NULL OR EXISTS(SELECT 1 FROM download_jobs p WHERE p.id=j.parent_id AND p.cancelled_at IS NULL AND p.expires_at>now()))`, jobID).Scan(&expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, PolicyError("DOWNLOAD_CANCELLED")
	}
	if err != nil || time.Until(expires) >= DownloadLease/2 {
		return expires, err
	}
	err = s.pool.QueryRow(ctx, `UPDATE download_jobs j SET expires_at=now()+interval '15 seconds'
 WHERE j.id=$1::uuid AND j.cancelled_at IS NULL AND j.expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM permission_transitions t WHERE t.project_id=j.project_id AND t.expires_at>now() AND (t.code_id IS NULL OR t.code_id=j.code_id))
 RETURNING expires_at`, jobID).Scan(&expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, PolicyError("DOWNLOAD_CANCELLED")
	}
	return expires, err
}

func checkPermissionTransition(ctx context.Context, tx pgx.Tx, projectID, token string) error {
	var current string
	err := tx.QueryRow(ctx, `SELECT id::text FROM permission_transitions WHERE project_id=$1::uuid AND expires_at>now()`, projectID).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		if token != "" {
			return PolicyError("PERMISSION_TRANSITION_EXPIRED")
		}
		return nil
	}
	if err != nil {
		return err
	}
	if current != token {
		return PolicyError("PERMISSIONS_CHANGING")
	}
	return nil
}

func activeDownloads(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, projectID, codeID string) (int, error) {
	var count int
	err := db.QueryRow(ctx, `SELECT count(DISTINCT coalesce(parent_id,id)) FROM download_jobs WHERE project_id=$1::uuid AND ($2='' OR code_id::text=$2) AND expires_at>now()`, projectID, codeID).Scan(&count)
	return count, err
}

func requireDownloadsStopped(ctx context.Context, tx pgx.Tx, projectID, codeID string) error {
	count, err := activeDownloads(ctx, tx, projectID, codeID)
	if err != nil {
		return err
	}
	if count > 0 {
		return &ActiveDownloadsError{Count: count}
	}
	return nil
}

func (s *Store) interruptDownloads(ctx context.Context, projectID, codeID string, actor *PermissionActor) (string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	p, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID))
	if err != nil {
		return "", err
	}
	if p == nil {
		return "", PolicyError("PROJECT_NOT_FOUND")
	}
	if err := checkPermissionActor(ctx, tx, p, actor); err != nil {
		return "", err
	}
	if err := checkPermissionTransition(ctx, tx, projectID, ""); err != nil {
		return "", err
	}
	var token string
	if err := tx.QueryRow(ctx, `INSERT INTO permission_transitions(project_id,code_id) VALUES($1::uuid,nullif($2,'')::uuid)
 ON CONFLICT(project_id) DO UPDATE SET code_id=EXCLUDED.code_id,id=gen_random_uuid(),expires_at=now()+interval '30 seconds' RETURNING id::text`, projectID, codeID).Scan(&token); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, `UPDATE download_jobs SET cancelled_at=coalesce(cancelled_at,now()) WHERE project_id=$1::uuid AND ($2='' OR code_id::text=$2)`, projectID, codeID); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	// Wait for live clients and server streams to acknowledge cancellation. Crashed
	// clients lose their lease and must validate again before delivering any file.
	waitCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		count, err := activeDownloads(waitCtx, s.pool, projectID, codeID)
		if err != nil {
			s.finishPermissionTransition(projectID, token)
			return "", err
		}
		if count == 0 {
			return token, nil
		}
		select {
		case <-waitCtx.Done():
			s.finishPermissionTransition(projectID, token)
			return "", PolicyError("DOWNLOADS_STOPPING")
		case <-ticker.C:
		}
	}
}

func (s *Store) finishPermissionTransition(projectID, token string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = s.pool.Exec(ctx, `DELETE FROM permission_transitions WHERE project_id=$1::uuid AND id=$2::uuid`, projectID, token)
}
