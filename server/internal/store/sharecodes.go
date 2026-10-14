package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// shareCodeCols: JOIN 쿼리용(테이블 한정), shareCodeReturnCols: 단일 테이블 RETURNING 용.
// scanShareCode 의 스캔 순서와 반드시 일치해야 한다.
const shareCodeCols = `share_codes.id::text, share_codes.project_id::text, share_codes.code,
	share_codes.memo, share_codes.expires_at, share_codes.created_at, share_codes.revoked_at, share_codes.allow_download, share_codes.max_uses, share_codes.use_count, share_codes.max_selections, share_codes.submitted_at, share_codes.last_active_at, share_codes.allow_selection, share_codes.version_ids`

const shareCodeReturnCols = `id::text, project_id::text, code, memo, expires_at, created_at, revoked_at, allow_download, max_uses, use_count, max_selections, submitted_at, last_active_at, allow_selection, version_ids`

func shareCodeDest(c *ShareCode) []any {
	return []any{&c.ID, &c.ProjectID, &c.Code, &c.Memo, &c.ExpiresAt, &c.CreatedAt, &c.RevokedAt, &c.AllowDownload, &c.MaxUses, &c.UseCount, &c.MaxSelections, &c.SubmittedAt, &c.LastActiveAt, &c.AllowSelection, &c.VersionIDs}
}
func scanShareCode(row pgx.Row) (*ShareCode, error) {
	var c ShareCode
	err := row.Scan(shareCodeDest(&c)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (s *Store) CodeExists(ctx context.Context, code string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM share_codes WHERE code = $1)`, code,
	).Scan(&exists)
	return exists, err
}

func (s *Store) ListCodes(ctx context.Context, projectID, ownerUserID string) ([]ShareCode, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT `+shareCodeCols+`, (SELECT count(*) FROM selections WHERE code_id=share_codes.id AND (liked OR rating IS NOT NULL))
		 FROM share_codes
		 JOIN projects ON share_codes.project_id = projects.id
		 WHERE share_codes.project_id = $1::uuid AND projects.user_id = $2
		 ORDER BY share_codes.created_at`,
		projectID, ownerUserID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	codes := []ShareCode{}
	for rows.Next() {
		var c ShareCode
		err := rows.Scan(append(shareCodeDest(&c), &c.SelectionCount)...)
		if err != nil {
			return nil, err
		}
		codes = append(codes, c)
	}
	return codes, rows.Err()
}

type NewCode struct {
	Code           string
	Memo           *string
	ExpiresAt      *time.Time
	AllowDownload  *bool
	AllowSelection *bool
	MaxUses        *int
	MaxSelections  *int
	VersionIDs     []string
}

func (s *Store) IssueCodes(ctx context.Context, projectID string, inputs []NewCode) ([]ShareCode, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID))
	if err != nil {
		return nil, err
	}
	if p == nil || p.Lifecycle == "trashed" {
		return nil, PolicyError("PROJECT_UNAVAILABLE")
	}
	out := []ShareCode{}
	for _, i := range inputs {
		c, err := scanShareCode(tx.QueryRow(ctx, `INSERT INTO share_codes(project_id,code,memo,expires_at,allow_download,max_uses,max_selections,allow_selection,version_ids) VALUES($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING `+shareCodeReturnCols, projectID, i.Code, i.Memo, i.ExpiresAt, i.AllowDownload, i.MaxUses, i.MaxSelections, i.AllowSelection, i.VersionIDs))
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return out, nil
}
func (s *Store) IssueCode(ctx context.Context, projectID, code string, memo *string, expiresAt *time.Time) (*ShareCode, error) {
	rows, err := s.IssueCodes(ctx, projectID, []NewCode{{Code: code, Memo: memo, ExpiresAt: expiresAt}})
	if err != nil {
		return nil, err
	}
	return &rows[0], nil
}

// UpdateCodeInput: Set 플래그가 false 면 해당 컬럼은 건드리지 않는다 (3상태: 미변경/null/값).
type UpdateCodeInput struct {
	Actor                *PermissionActor
	InterruptDownloads   bool
	permissionTransition string
	MemoSet              bool
	Memo                 *string
	ExpiresAtSet         bool
	ExpiresAt            *time.Time
	AllowSelectionSet    bool
	AllowSelection       *bool
	AllowDownloadSet     bool
	AllowDownload        *bool
	MaxUsesSet           bool
	MaxUses              *int
	MaxSelectionsSet     bool
	MaxSelections        *int
	VersionIDsSet        bool
	VersionIDs           []string // nil = 공개된 모든 버전
}

func (s *Store) UpdateCode(ctx context.Context, codeID, projectID string, input UpdateCodeInput) (*ShareCode, error) {
	updated, err := s.updateCode(ctx, codeID, projectID, input)
	var active *ActiveDownloadsError
	if !input.InterruptDownloads || !errors.As(err, &active) {
		return updated, err
	}
	token, err := s.interruptDownloads(ctx, projectID, codeID, input.Actor)
	if err != nil {
		return nil, err
	}
	defer s.finishPermissionTransition(projectID, token)
	input.permissionTransition = token
	return s.updateCode(ctx, codeID, projectID, input)
}

func (s *Store) updateCode(ctx context.Context, codeID, projectID string, input UpdateCodeInput) (*ShareCode, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, c, err := lockWorkflow(ctx, tx, projectID, codeID)
	if err != nil {
		return nil, err
	}
	if err := checkPermissionActor(ctx, tx, p, input.Actor); err != nil {
		return nil, err
	}
	sets := []string{}
	args := []any{codeID, projectID}

	if input.MemoSet {
		args = append(args, input.Memo)
		sets = append(sets, fmt.Sprintf("memo = $%d", len(args)))
	}
	if input.ExpiresAtSet {
		args = append(args, input.ExpiresAt)
		sets = append(sets, fmt.Sprintf("expires_at = $%d", len(args)))
	}
	if input.AllowSelectionSet {
		args = append(args, input.AllowSelection)
		sets = append(sets, fmt.Sprintf("allow_selection=$%d", len(args)))
	}
	if input.AllowDownloadSet {
		args = append(args, input.AllowDownload)
		sets = append(sets, fmt.Sprintf("allow_download=$%d", len(args)))
	}
	if input.MaxUsesSet {
		args = append(args, input.MaxUses)
		sets = append(sets, fmt.Sprintf("max_uses=$%d", len(args)))
	}
	if input.MaxSelectionsSet {
		if input.MaxSelections != nil {
			var count int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM selections WHERE code_id=$1::uuid AND (liked OR rating IS NOT NULL)`, codeID).Scan(&count); err != nil {
				return nil, err
			}
			if *input.MaxSelections < count {
				return nil, PolicyError("LIMIT_BELOW_CURRENT_SELECTIONS")
			}
		}
		args = append(args, input.MaxSelections)
		sets = append(sets, fmt.Sprintf("max_selections=$%d", len(args)))
	}
	if input.VersionIDsSet {
		args = append(args, input.VersionIDs)
		sets = append(sets, fmt.Sprintf("version_ids=$%d", len(args)))
	}
	if (input.AllowSelectionSet && !sameOptionalPermission(input.AllowSelection, c.AllowSelection)) || (input.AllowDownloadSet && !sameOptionalPermission(input.AllowDownload, c.AllowDownload)) || (input.VersionIDsSet && !sameVersionAccess(input.VersionIDs, c.VersionIDs)) {
		if err := checkPermissionTransition(ctx, tx, projectID, input.permissionTransition); err != nil {
			return nil, err
		}
		if err := requireDownloadsStopped(ctx, tx, projectID, codeID); err != nil {
			return nil, err
		}
	}
	if len(sets) == 0 {
		return c, nil
	}

	query := `UPDATE share_codes SET ` + strings.Join(sets, ", ") +
		` WHERE id = $1::uuid AND project_id = $2::uuid RETURNING ` + shareCodeReturnCols
	updated, err := scanShareCode(tx.QueryRow(ctx, query, args...))
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return updated, nil
}

func (s *Store) RevokeCodes(ctx context.Context, projectID string, codeIDs []string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT id FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE share_codes SET revoked_at=COALESCE(revoked_at,now()) WHERE project_id=$1::uuid AND id::text=ANY($2::text[])`, projectID, codeIDs)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != int64(len(codeIDs)) {
		return PolicyError("CODE_NOT_FOUND")
	}
	return tx.Commit(ctx)
}
func (s *Store) RevokeCode(ctx context.Context, codeID, projectID string) (bool, error) {
	err := s.RevokeCodes(ctx, projectID, []string{codeID})
	if err == PolicyError("CODE_NOT_FOUND") {
		return false, nil
	}
	return err == nil, err
}

// VerifyCodeResult 는 lib/share-codes.ts 의 VerifyResult 를 재현한다.
// 만료 판정은 SQL 이 아닌 앱 레벨 비교 (EXPIRED / INVALID 구분을 위해).
type VerifyCodeResult struct {
	OK        bool
	Reason    string // "EXPIRED" | "INVALID" (OK=false 일 때)
	Project   *Project
	CodeID    string
	ExpiresAt *time.Time
}

func (s *Store) VerifyCode(ctx context.Context, slug, code string, admittedCodeID ...string) (*VerifyCodeResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	// Every workflow uses the same project -> code lock order.
	p, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE slug=$1 FOR UPDATE`, slug))
	if err != nil {
		return nil, err
	}
	if p == nil {
		return &VerifyCodeResult{Reason: "INVALID"}, nil
	}
	if !p.GuestOpen() {
		return &VerifyCodeResult{Reason: "SHARING_PAUSED"}, nil
	}
	c, err := scanShareCode(tx.QueryRow(ctx, `SELECT `+shareCodeReturnCols+` FROM share_codes WHERE project_id=$1::uuid AND code=$2 AND revoked_at IS NULL FOR UPDATE`, p.ID, code))
	if err != nil {
		return nil, err
	}
	if c == nil {
		return &VerifyCodeResult{Reason: "INVALID"}, nil
	}
	if c.ExpiresAt != nil && !c.ExpiresAt.After(time.Now()) {
		return &VerifyCodeResult{Reason: "EXPIRED"}, nil
	}
	admitted := len(admittedCodeID) > 0 && admittedCodeID[0] == c.ID
	if !admitted && c.MaxUses != nil && c.UseCount >= *c.MaxUses {
		return &VerifyCodeResult{Reason: "USE_LIMIT"}, nil
	}
	if !admitted {
		if _, err := tx.Exec(ctx, `UPDATE share_codes SET use_count=use_count+1,last_active_at=now() WHERE id=$1::uuid`, c.ID); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &VerifyCodeResult{OK: true, Project: p, CodeID: c.ID, ExpiresAt: c.ExpiresAt}, nil
}

// ActiveGuestCode rechecks revocation, expiration and project membership for each request.
func (s *Store) ActiveGuestCode(ctx context.Context, projectID, codeID string) (*ShareCode, error) {
	c, err := scanShareCode(s.pool.QueryRow(ctx, `SELECT `+shareCodeReturnCols+` FROM share_codes WHERE id=$1::uuid AND project_id=$2::uuid AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now())`, codeID, projectID))
	if err != nil || c == nil {
		return c, err
	}
	if c.LastActiveAt == nil || time.Since(*c.LastActiveAt) > time.Minute {
		if _, err := s.pool.Exec(ctx, `UPDATE share_codes SET last_active_at=now() WHERE id=$1::uuid AND revoked_at IS NULL AND (last_active_at IS NULL OR last_active_at<now()-interval '1 minute')`, codeID); err != nil {
			return nil, err
		}
	}
	return c, nil
}
