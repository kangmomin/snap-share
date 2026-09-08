package store

import (
	"context"
	"github.com/jackc/pgx/v5"
	"time"
)

// Serialize project policies before code policies, including writes validated against Drive.
func lockWorkflow(ctx context.Context, tx pgx.Tx, projectID, codeID string) (*Project, *ShareCode, error) {
	p, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID))
	if err != nil {
		return nil, nil, err
	}
	if p == nil {
		return nil, nil, PolicyError("PROJECT_NOT_FOUND")
	}
	c, err := scanShareCode(tx.QueryRow(ctx, `SELECT `+shareCodeReturnCols+` FROM share_codes WHERE id=$1::uuid AND project_id=$2::uuid FOR UPDATE`, codeID, projectID))
	if err != nil {
		return nil, nil, err
	}
	if c == nil {
		return nil, nil, PolicyError("CODE_NOT_FOUND")
	}
	return p, c, nil
}
func editableSelection(p *Project, c *ShareCode, version int) error {
	if !p.GuestOpen() || !p.GuestPermissions(c).AllowSelection {
		return PolicyError("SELECTIONS_LOCKED")
	}
	if p.FolderVersion != version {
		return PolicyError("FOLDER_CHANGED")
	}
	if c.RevokedAt != nil || (c.ExpiresAt != nil && !c.ExpiresAt.After(time.Now())) {
		return PolicyError("GUEST_INACTIVE")
	}
	if c.SubmittedAt != nil {
		return PolicyError("ALREADY_SUBMITTED")
	}
	if p.SelectionDeadline != nil && !p.SelectionDeadline.After(time.Now()) {
		return PolicyError("DEADLINE_PASSED")
	}
	return nil
}
func (s *Store) ChangeSubmission(ctx context.Context, projectID, codeID string, version int, submit bool) (*ShareCode, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, c, err := lockWorkflow(ctx, tx, projectID, codeID)
	if err != nil {
		return nil, err
	}
	if submit && c.SubmittedAt != nil {
		return c, nil
	}
	if submit {
		if err := editableSelection(p, c, version); err != nil {
			return nil, err
		}
	}
	if !submit && c.SubmittedAt == nil {
		return c, nil
	}
	var at *time.Time
	kind := "reopened"
	if submit {
		now := time.Now()
		at = &now
		kind = "submitted"
	}
	updated, err := scanShareCode(tx.QueryRow(ctx, `UPDATE share_codes SET submitted_at=$3,last_active_at=now() WHERE id=$1::uuid AND project_id=$2::uuid RETURNING `+shareCodeReturnCols, codeID, projectID, at))
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO project_events(project_id,code_id,kind) VALUES($1::uuid,$2::uuid,$3)`, projectID, codeID, kind); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return updated, nil
}
