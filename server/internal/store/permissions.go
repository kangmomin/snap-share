package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

type PermissionActor struct {
	UserID    string
	SessionID string
}

// HTTP permission changes revalidate the actor after waiting for downloads.
// Row locks serialize the final commit with member/session revocation.
func checkPermissionActor(ctx context.Context, tx pgx.Tx, p *Project, actor *PermissionActor) error {
	if actor == nil {
		return nil // Trusted in-process store callers.
	}
	var sessionID string
	err := tx.QueryRow(ctx, `SELECT id::text FROM owner_sessions WHERE id=$1::uuid AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() FOR SHARE`, actor.SessionID, actor.UserID).Scan(&sessionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PolicyError("SESSION_REVOKED")
	}
	if err != nil || actor.UserID == p.UserID {
		return err
	}
	var role string
	err = tx.QueryRow(ctx, `SELECT role FROM project_members WHERE project_id=$1::uuid AND user_id=$2 FOR SHARE`, p.ID, actor.UserID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (role != "editor" || p.Lifecycle == "trashed")) {
		return PolicyError("EDITOR_REQUIRED")
	}
	return err
}

type Permissions struct {
	AllowSelection bool `json:"allowSelection"`
	AllowDownload  bool `json:"allowDownload"`
}

func (p *Project) Permissions() Permissions {
	return Permissions{AllowSelection: p.AllowSelection, AllowDownload: p.AllowDownload}
}

func (p *Project) GuestPermissions(c *ShareCode) Permissions {
	if c == nil {
		return Permissions{}
	}
	return Permissions{
		AllowSelection: p.AllowSelection && (c.AllowSelection == nil || *c.AllowSelection),
		AllowDownload:  p.AllowDownload && (c.AllowDownload == nil || *c.AllowDownload),
	}
}

// Retained only for legacy API clients; permissions are the source of truth.
func (p Permissions) LegacyPurpose() string {
	if p.AllowSelection {
		return "select"
	}
	return "download"
}

func sameOptionalPermission(a, b *bool) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}
