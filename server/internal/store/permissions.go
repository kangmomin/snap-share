package store

import (
	"context"
	"errors"
	"slices"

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
		// 평가는 기본 버전에서만 하므로 기본 버전에 접근할 수 없는 코드는 평가도 할 수 없다.
		AllowSelection: p.AllowSelection && (c.AllowSelection == nil || *c.AllowSelection) && c.CanAccessVersion(""),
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

// PrimaryVersionID 는 share_codes.version_ids 에서 기본 버전(프로젝트 폴더)을 가리킨다.
const PrimaryVersionID = "primary"

// CanAccessVersion 은 코드가 버전에 접근할 수 있는지 판단한다 ("" = 기본 버전).
// 버전 자체의 게스트 공개 여부는 따로 확인해야 한다.
func (c *ShareCode) CanAccessVersion(id string) bool {
	if c.VersionIDs == nil {
		return true
	}
	if id == "" {
		id = PrimaryVersionID
	}
	return slices.Contains(c.VersionIDs, id)
}

func sameVersionAccess(a, b []string) bool {
	if (a == nil) != (b == nil) || len(a) != len(b) {
		return false
	}
	for _, id := range a {
		if !slices.Contains(b, id) {
			return false
		}
	}
	return true
}

func sameOptionalPermission(a, b *bool) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}
