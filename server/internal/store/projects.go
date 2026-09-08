package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const projectCols = `id::text, user_id, title, folder_id, share_mode, purpose, slug, created_at, updated_at, resource_key, sharing_paused, lifecycle, selection_deadline, folder_version`

func projectDest(p *Project) []any {
	return []any{&p.ID, &p.UserID, &p.Title, &p.FolderID, &p.ShareMode, &p.Purpose, &p.Slug, &p.CreatedAt, &p.UpdatedAt, &p.ResourceKey, &p.SharingPaused, &p.Lifecycle, &p.SelectionDeadline, &p.FolderVersion}
}
func scanProject(row pgx.Row) (*Project, error) {
	var p Project
	err := row.Scan(projectDest(&p)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Store) ListProjects(ctx context.Context, userID string) ([]Project, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+projectCols+`,
 CASE WHEN user_id=$1 THEN 'owner' ELSE (SELECT role FROM project_members m WHERE m.project_id=projects.id AND m.user_id=$1) END,
 EXISTS(SELECT 1 FROM project_favorites f WHERE f.project_id=projects.id AND f.user_id=$1),
 (SELECT count(*) FROM share_codes c WHERE c.project_id=projects.id AND c.revoked_at IS NULL),
 (SELECT count(*) FROM share_codes c WHERE c.project_id=projects.id AND c.revoked_at IS NULL AND c.submitted_at IS NOT NULL),
 (SELECT count(DISTINCT drive_file_id) FROM selections s WHERE s.project_id=projects.id AND (liked OR rating IS NOT NULL))
 FROM projects WHERE user_id=$1 OR EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=projects.id AND m.user_id=$1 AND projects.lifecycle<>'trashed') ORDER BY updated_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Project{}
	for rows.Next() {
		var p Project
		if err := rows.Scan(append(projectDest(&p), &p.Role, &p.Favorite, &p.CodeCount, &p.SubmittedCount, &p.SelectionCount)...); err != nil {
			return nil, err
		}
		result = append(result, p)
	}
	return result, rows.Err()
}

func (s *Store) ProjectRole(ctx context.Context, projectID, userID string) (string, error) {
	var role string
	err := s.pool.QueryRow(ctx, `SELECT CASE WHEN user_id=$2 THEN 'owner' ELSE COALESCE((SELECT role FROM project_members WHERE project_id=$1::uuid AND user_id=$2),'') END FROM projects WHERE id=$1::uuid`, projectID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return role, err
}
func (s *Store) GetAccessibleProject(ctx context.Context, projectID, userID string) (*Project, error) {
	p, err := scanProject(s.pool.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid AND (user_id=$2 OR (lifecycle<>'trashed' AND EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=projects.id AND m.user_id=$2)))`, projectID, userID))
	if p == nil || err != nil {
		return p, err
	}
	p.Role, err = s.ProjectRole(ctx, projectID, userID)
	return p, err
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

func (s *Store) CreateProject(ctx context.Context, userID, title, folderID, purpose, slug string, resourceKey ...string) (*Project, error) {
	key := ""
	if len(resourceKey) > 0 {
		key = resourceKey[0]
	}
	return s.CreateProjectMode(ctx, userID, title, folderID, purpose, slug, key, "public")
}
func (s *Store) CreateProjectMode(ctx context.Context, userID, title, folderID, purpose, slug, resourceKey, mode string) (*Project, error) {
	return scanProject(s.pool.QueryRow(ctx, `INSERT INTO projects(user_id,title,folder_id,share_mode,purpose,slug,resource_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING `+projectCols, userID, title, folderID, mode, purpose, slug, resourceKey))
}

// UpdateProjectInput 의 nil 필드는 변경하지 않는다. updated_at 은 항상 갱신된다.
type UpdateProjectInput struct {
	Title                *string
	ShareMode            *string
	Purpose              *string
	FolderID             *string
	ResourceKey          *string
	SharingPaused        *bool
	Lifecycle            *string
	SelectionDeadlineSet bool
	SelectionDeadline    *time.Time
	FolderPolicy         string
}

func (s *Store) UpdateProject(ctx context.Context, projectID, ownerUserID string, input UpdateProjectInput) (*Project, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	current, err := scanProject(tx.QueryRow(ctx, `SELECT `+projectCols+` FROM projects WHERE id=$1::uuid AND user_id=$2 FOR UPDATE`, projectID, ownerUserID))
	if err != nil || current == nil {
		return current, err
	}
	sets := []string{"updated_at = now()"}
	args := []any{projectID, ownerUserID}

	add := func(col string, val any) {
		args = append(args, val)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if input.SharingPaused != nil {
		add("sharing_paused", *input.SharingPaused)
	}
	if input.Lifecycle != nil {
		add("lifecycle", *input.Lifecycle)
	}
	if input.SelectionDeadlineSet {
		add("selection_deadline", input.SelectionDeadline)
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
	if input.ResourceKey != nil {
		add("resource_key", *input.ResourceKey)
	}
	if input.FolderID != nil {
		add("folder_id", *input.FolderID)
		if *input.FolderID != current.FolderID {
			if input.FolderPolicy != "keep" && input.FolderPolicy != "reset" {
				return nil, PolicyError("FOLDER_POLICY_REQUIRED")
			}

			if input.FolderPolicy == "reset" {
				if _, err := tx.Exec(ctx, `UPDATE share_codes SET revoked_at=COALESCE(revoked_at,now()) WHERE project_id=$1::uuid`, projectID); err != nil {
					return nil, err
				}
				if _, err := tx.Exec(ctx, `DELETE FROM selections WHERE project_id=$1::uuid`, projectID); err != nil {
					return nil, err
				}
			}
		}
	}

	if (input.FolderID != nil && *input.FolderID != current.FolderID) || (input.ResourceKey != nil && *input.ResourceKey != current.ResourceKey) || (input.ShareMode != nil && *input.ShareMode != current.ShareMode) {
		add("folder_version", current.FolderVersion+1)
	}
	if input.Lifecycle != nil && *input.Lifecycle == "trashed" {
		if _, err := tx.Exec(ctx, `UPDATE share_codes SET revoked_at=COALESCE(revoked_at,now()) WHERE project_id=$1::uuid`, projectID); err != nil {
			return nil, err
		}
		if input.SharingPaused == nil {
			add("sharing_paused", true)
		}
	}
	query := `UPDATE projects SET ` + strings.Join(sets, ", ") +
		` WHERE id = $1::uuid AND user_id = $2 RETURNING ` + projectCols
	updated, err := scanProject(tx.QueryRow(ctx, query, args...))
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO project_events(project_id,kind) VALUES($1::uuid,'project_updated')`, projectID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return updated, nil
}

func (s *Store) DeleteProject(ctx context.Context, projectID, ownerUserID string) (bool, error) {
	lifecycle := "trashed"
	p, err := s.UpdateProject(ctx, projectID, ownerUserID, UpdateProjectInput{Lifecycle: &lifecycle})
	return p != nil, err
}

func (p *Project) GuestOpen() bool { return p.Lifecycle == "active" && !p.SharingPaused }

type PolicyError string

func (e PolicyError) Error() string { return string(e) }
