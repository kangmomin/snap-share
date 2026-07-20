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
	share_codes.memo, share_codes.expires_at, share_codes.created_at, share_codes.revoked_at`

const shareCodeReturnCols = `id::text, project_id::text, code, memo, expires_at, created_at, revoked_at`

func scanShareCode(row pgx.Row) (*ShareCode, error) {
	var c ShareCode
	err := row.Scan(
		&c.ID, &c.ProjectID, &c.Code, &c.Memo,
		&c.ExpiresAt, &c.CreatedAt, &c.RevokedAt,
	)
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
		`SELECT `+shareCodeCols+`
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
		c, err := scanShareCode(rows)
		if err != nil {
			return nil, err
		}
		codes = append(codes, *c)
	}
	return codes, rows.Err()
}

func (s *Store) IssueCode(ctx context.Context, projectID, code string, memo *string, expiresAt *time.Time) (*ShareCode, error) {
	row := s.pool.QueryRow(ctx,
		`INSERT INTO share_codes (project_id, code, memo, expires_at)
		 VALUES ($1::uuid, $2, $3, $4)
		 RETURNING `+shareCodeReturnCols,
		projectID, code, memo, expiresAt,
	)
	return scanShareCode(row)
}

// UpdateCodeInput: Set 플래그가 false 면 해당 컬럼은 건드리지 않는다 (3상태: 미변경/null/값).
type UpdateCodeInput struct {
	MemoSet      bool
	Memo         *string
	ExpiresAtSet bool
	ExpiresAt    *time.Time
}

func (s *Store) UpdateCode(ctx context.Context, codeID, projectID string, input UpdateCodeInput) (*ShareCode, error) {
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
	if len(sets) == 0 {
		// 변경 없음 — 현재 행 반환 (PATCH body 에 memo/expiresAt 키가 하나도 없는 경우)
		row := s.pool.QueryRow(ctx,
			`SELECT `+shareCodeReturnCols+`
			 FROM share_codes WHERE id = $1::uuid AND project_id = $2::uuid LIMIT 1`,
			codeID, projectID,
		)
		return scanShareCode(row)
	}

	query := `UPDATE share_codes SET ` + strings.Join(sets, ", ") +
		` WHERE id = $1::uuid AND project_id = $2::uuid RETURNING ` + shareCodeReturnCols
	return scanShareCode(s.pool.QueryRow(ctx, query, args...))
}

func (s *Store) RevokeCode(ctx context.Context, codeID, projectID string) (bool, error) {
	tag, err := s.pool.Exec(ctx,
		`UPDATE share_codes SET revoked_at = now()
		 WHERE id = $1::uuid AND project_id = $2::uuid`,
		codeID, projectID,
	)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

// VerifyCodeResult 는 lib/share-codes.ts 의 VerifyResult 를 재현한다.
// 만료 판정은 SQL 이 아닌 앱 레벨 비교 (EXPIRED / INVALID 구분을 위해).
type VerifyCodeResult struct {
	OK      bool
	Reason  string // "EXPIRED" | "INVALID" (OK=false 일 때)
	Project *Project
	CodeID  string
}

func (s *Store) VerifyCode(ctx context.Context, slug, code string) (*VerifyCodeResult, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT `+projectColsPrefixed+`, share_codes.id::text, share_codes.expires_at
		 FROM share_codes
		 JOIN projects ON share_codes.project_id = projects.id
		 WHERE share_codes.code = $1 AND projects.slug = $2 AND share_codes.revoked_at IS NULL
		 LIMIT 1`,
		code, slug,
	)

	var p Project
	var codeID string
	var expiresAt *time.Time
	err := row.Scan(
		&p.ID, &p.UserID, &p.Title, &p.FolderID,
		&p.ShareMode, &p.Purpose, &p.Slug, &p.CreatedAt, &p.UpdatedAt,
		&codeID, &expiresAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return &VerifyCodeResult{OK: false, Reason: "INVALID"}, nil
	}
	if err != nil {
		return nil, err
	}
	if expiresAt != nil && !expiresAt.After(time.Now()) {
		return &VerifyCodeResult{OK: false, Reason: "EXPIRED"}, nil
	}
	return &VerifyCodeResult{OK: true, Project: &p, CodeID: codeID}, nil
}

const projectColsPrefixed = `projects.id::text, projects.user_id, projects.title, projects.folder_id,
	projects.share_mode, projects.purpose, projects.slug, projects.created_at, projects.updated_at`
