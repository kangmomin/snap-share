package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

const projectCols = `id::text, user_id, title, folder_id, share_mode, purpose, slug, created_at, updated_at`

func scanProject(row pgx.Row) (*Project, error) {
	var p Project
	err := row.Scan(
		&p.ID, &p.UserID, &p.Title, &p.FolderID,
		&p.ShareMode, &p.Purpose, &p.Slug, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Store) ListProjects(ctx context.Context, userID string) ([]Project, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT `+projectCols+` FROM projects WHERE user_id = $1 ORDER BY updated_at DESC`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	projects := []Project{}
	for rows.Next() {
		p, err := scanProject(rows)
		if err != nil {
			return nil, err
		}
		projects = append(projects, *p)
	}
	return projects, rows.Err()
}

// GetProject 는 소유자 확인을 포함해 프로젝트를 조회한다. 없으면 (nil, nil).
func (s *Store) GetProject(ctx context.Context, projectID, ownerUserID string) (*Project, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT `+projectCols+` FROM projects WHERE id = $1::uuid AND user_id = $2 LIMIT 1`,
		projectID, ownerUserID,
	)
	return scanProject(row)
}

func (s *Store) GetProjectBySlug(ctx context.Context, slug string) (*Project, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT `+projectCols+` FROM projects WHERE slug = $1 LIMIT 1`,
		slug,
	)
	return scanProject(row)
}

func (s *Store) SlugExists(ctx context.Context, slug string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM projects WHERE slug = $1)`, slug,
	).Scan(&exists)
	return exists, err
}

func (s *Store) CreateProject(ctx context.Context, userID, title, folderID, purpose, slug string) (*Project, error) {
	row := s.pool.QueryRow(ctx,
		`INSERT INTO projects (user_id, title, folder_id, share_mode, purpose, slug)
		 VALUES ($1, $2, $3, 'public', $4, $5)
		 RETURNING `+projectCols,
		userID, title, folderID, purpose, slug,
	)
	return scanProject(row)
}

// UpdateProjectInput 의 nil 필드는 변경하지 않는다. updated_at 은 항상 갱신된다.
type UpdateProjectInput struct {
	Title     *string
	ShareMode *string
	Purpose   *string
	FolderID  *string
}

func (s *Store) UpdateProject(ctx context.Context, projectID, ownerUserID string, input UpdateProjectInput) (*Project, error) {
	sets := []string{"updated_at = now()"}
	args := []any{projectID, ownerUserID}

	add := func(col string, val any) {
		args = append(args, val)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if input.Title != nil {
		add("title", *input.Title)
	}
	if input.ShareMode != nil {
		add("share_mode", *input.ShareMode)
	}
	if input.Purpose != nil {
		add("purpose", *input.Purpose)
	}
	if input.FolderID != nil {
		add("folder_id", *input.FolderID)
	}

	query := `UPDATE projects SET ` + strings.Join(sets, ", ") +
		` WHERE id = $1::uuid AND user_id = $2 RETURNING ` + projectCols
	return scanProject(s.pool.QueryRow(ctx, query, args...))
}

func (s *Store) DeleteProject(ctx context.Context, projectID, ownerUserID string) (bool, error) {
	tag, err := s.pool.Exec(ctx,
		`DELETE FROM projects WHERE id = $1::uuid AND user_id = $2`,
		projectID, ownerUserID,
	)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}
