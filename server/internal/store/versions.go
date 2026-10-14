package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// MaxProjectVersions 는 기본 버전을 제외한 추가 버전 수 상한이다.
const MaxProjectVersions = 20

const versionCols = `id::text, project_id::text, name, source, folder_id, resource_key, published, allow_download, position, created_at, updated_at`

func scanVersion(row pgx.Row) (*ProjectVersion, error) {
	var v ProjectVersion
	err := row.Scan(&v.ID, &v.ProjectID, &v.Name, &v.Source, &v.FolderID, &v.ResourceKey, &v.Published, &v.AllowDownload, &v.Position, &v.CreatedAt, &v.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func (s *Store) ListVersions(ctx context.Context, projectID string) ([]ProjectVersion, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+versionCols+` FROM project_versions WHERE project_id=$1::uuid ORDER BY position, created_at`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ProjectVersion{}
	for rows.Next() {
		v, err := scanVersion(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *v)
	}
	return out, rows.Err()
}

// GetVersion 은 프로젝트에 속한 버전만 조회한다. 없으면 (nil, nil).
func (s *Store) GetVersion(ctx context.Context, projectID, versionID string) (*ProjectVersion, error) {
	return scanVersion(s.pool.QueryRow(ctx, `SELECT `+versionCols+` FROM project_versions WHERE project_id=$1::uuid AND id=$2::uuid`, projectID, versionID))
}

type CreateVersionInput struct {
	Name, Source, FolderID, ResourceKey string
	Published, AllowDownload            bool
}

func (s *Store) CreateVersion(ctx context.Context, projectID string, in CreateVersionInput) (*ProjectVersion, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	// 동시 생성으로 상한을 넘지 않도록 프로젝트 행을 잠근다.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM projects WHERE id=$1::uuid FOR UPDATE`, projectID); err != nil {
		return nil, err
	}
	var count, next int
	if err := tx.QueryRow(ctx, `SELECT count(*), COALESCE(max(position)+1,0) FROM project_versions WHERE project_id=$1::uuid`, projectID).Scan(&count, &next); err != nil {
		return nil, err
	}
	if count >= MaxProjectVersions {
		return nil, PolicyError("VERSION_LIMIT")
	}
	v, err := scanVersion(tx.QueryRow(ctx, `INSERT INTO project_versions(project_id,name,source,folder_id,resource_key,published,allow_download,position)
 VALUES($1::uuid,$2,$3,$4,$5,$6,$7,$8) RETURNING `+versionCols, projectID, in.Name, in.Source, in.FolderID, in.ResourceKey, in.Published, in.AllowDownload, next))
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE projects SET updated_at=now() WHERE id=$1::uuid`, projectID); err != nil {
		return nil, err
	}
	return v, tx.Commit(ctx)
}

// UpdateVersionInput 의 nil 필드는 변경하지 않는다.
type UpdateVersionInput struct {
	Name          *string
	Published     *bool
	AllowDownload *bool
	Position      *int
}

func (s *Store) UpdateVersion(ctx context.Context, projectID, versionID string, in UpdateVersionInput) (*ProjectVersion, error) {
	return scanVersion(s.pool.QueryRow(ctx, `UPDATE project_versions SET
 name=COALESCE($3,name), published=COALESCE($4,published), allow_download=COALESCE($5,allow_download),
 position=COALESCE($6,position), updated_at=now()
 WHERE project_id=$1::uuid AND id=$2::uuid RETURNING `+versionCols, projectID, versionID, in.Name, in.Published, in.AllowDownload, in.Position))
}

// DeleteVersion 은 버전을 지우고 공유 코드의 접근 목록에서도 뺀다.
// 그 버전만 허용했던 코드는 빈 목록이 되어 어떤 버전도 볼 수 없다 (다른 버전으로 넓어지지 않는다).
func (s *Store) DeleteVersion(ctx context.Context, projectID, versionID string) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `DELETE FROM project_versions WHERE project_id=$1::uuid AND id=$2::uuid`, projectID, versionID)
	if err != nil || tag.RowsAffected() == 0 {
		return false, err
	}
	if _, err := tx.Exec(ctx, `UPDATE share_codes SET version_ids=array_remove(version_ids,$2) WHERE project_id=$1::uuid AND $2=ANY(version_ids)`, projectID, versionID); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

func (s *Store) RenamePrimaryVersion(ctx context.Context, projectID, name string) error {
	_, err := s.pool.Exec(ctx, `UPDATE projects SET primary_version_name=$2, updated_at=now() WHERE id=$1::uuid`, projectID, name)
	return err
}

// CopyVersions 는 프로젝트 복제 시 기본 버전 이름과 추가 버전 구성을 그대로 옮긴다.
func (s *Store) CopyVersions(ctx context.Context, fromProjectID, toProjectID string) error {
	_, err := s.pool.Exec(ctx, `WITH primary_name AS (
 UPDATE projects SET primary_version_name=(SELECT primary_version_name FROM projects WHERE id=$1::uuid) WHERE id=$2::uuid
)
INSERT INTO project_versions(project_id,name,source,folder_id,resource_key,published,allow_download,position)
SELECT $2::uuid,name,source,folder_id,resource_key,published,allow_download,position FROM project_versions WHERE project_id=$1::uuid`, fromProjectID, toProjectID)
	return err
}
