package store

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"time"
)

const selectionCols = `id::text, project_id::text, code_id::text, drive_file_id, file_name,
	liked, rating, created_at, updated_at, folder_path`

func (s *Store) UpsertSelection(ctx context.Context, projectID, codeID, driveFileID, fileName string, liked *bool, rating *int, ratingSet bool, folderPath string, folderVersion int) (*Selection, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, c, err := lockWorkflow(ctx, tx, projectID, codeID)
	if err != nil {
		return nil, err
	}
	if err := editableSelection(p, c, folderVersion); err != nil {
		return nil, err
	}
	var beforeLiked bool
	var beforeRating *int
	err = tx.QueryRow(ctx, `SELECT liked,rating FROM selections WHERE project_id=$1::uuid AND code_id=$2::uuid AND drive_file_id=$3`, projectID, codeID, driveFileID).Scan(&beforeLiked, &beforeRating)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	afterLiked, afterRating := beforeLiked, beforeRating
	if liked != nil {
		afterLiked = *liked
	}
	if ratingSet {
		afterRating = rating
	}
	if c.MaxSelections != nil && (afterLiked || afterRating != nil) && !(beforeLiked || beforeRating != nil) {
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM selections WHERE project_id=$1::uuid AND code_id=$2::uuid AND (liked OR rating IS NOT NULL)`, projectID, codeID).Scan(&count); err != nil {
			return nil, err
		}
		if count >= *c.MaxSelections {
			return nil, PolicyError("SELECTION_LIMIT")
		}
	}
	row := tx.QueryRow(ctx,
		`INSERT INTO selections (project_id, code_id, drive_file_id, file_name, liked, rating,folder_path)
		 VALUES ($1::uuid, $2::uuid, $3, $4, COALESCE($5,false), $6,$8)
		 ON CONFLICT (project_id, code_id, drive_file_id)
		 DO UPDATE SET liked = COALESCE($5,selections.liked),
 rating = CASE WHEN $7 THEN $6 ELSE selections.rating END, file_name = $4, updated_at = now(),folder_path=$8
		 RETURNING `+selectionCols,
		projectID, codeID, driveFileID, fileName, liked, rating, ratingSet, folderPath,
	)

	var sel Selection
	err = row.Scan(
		&sel.ID, &sel.ProjectID, &sel.CodeID, &sel.DriveFileID, &sel.FileName,
		&sel.Liked, &sel.Rating, &sel.CreatedAt, &sel.UpdatedAt, &sel.FolderPath,
	)
	if err != nil {
		return nil, err
	}
	detail, _ := json.Marshal(map[string]any{"fileId": driveFileID, "fileName": fileName, "liked": sel.Liked, "rating": sel.Rating, "previousLiked": beforeLiked, "previousRating": beforeRating})
	if _, err := tx.Exec(ctx, `INSERT INTO project_events(project_id,code_id,kind,detail) VALUES($1::uuid,$2::uuid,'selection',$3::jsonb)`, projectID, codeID, detail); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE share_codes SET last_active_at=now() WHERE id=$1::uuid`, codeID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &sel, nil
}

// GuestSelection 은 게스트 초기 상태 복원용 축약 행이다.
type GuestSelection struct {
	DriveFileID string `json:"driveFileId"`
	Liked       bool   `json:"liked"`
	Rating      *int   `json:"rating"`
}

func (s *Store) ListGuestSelections(ctx context.Context, projectID, codeID string) ([]GuestSelection, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT drive_file_id, liked, rating FROM selections
		 WHERE project_id = $1::uuid AND code_id = $2::uuid`,
		projectID, codeID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []GuestSelection{}
	for rows.Next() {
		var g GuestSelection
		if err := rows.Scan(&g.DriveFileID, &g.Liked, &g.Rating); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// ProjectSelectionRow 는 소유자 결과 화면 집계용 raw 행이다 (lib/selections.ts 의 listProjectSelections).
type ProjectSelectionRow struct {
	CodeID      string
	DriveFileID string
	FileName    string
	Liked       bool
	Rating      *int
	UpdatedAt   time.Time
	CodeMemo    *string
	CodeLabel   string
	FolderPath  string
}

func (s *Store) ListProjectSelections(ctx context.Context, projectID, ownerUserID string) ([]ProjectSelectionRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT selections.drive_file_id, selections.file_name, selections.liked, selections.rating,
		        selections.updated_at, selections.code_id::text, share_codes.memo, '수신자 ' || left(share_codes.id::text, 8), selections.folder_path
		 FROM selections
		 JOIN share_codes ON selections.code_id = share_codes.id
		 JOIN projects ON selections.project_id = projects.id
		 WHERE selections.project_id = $1::uuid AND projects.user_id = $2 AND (selections.liked OR selections.rating IS NOT NULL)
		 ORDER BY selections.drive_file_id, selections.updated_at`,
		projectID, ownerUserID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ProjectSelectionRow{}
	for rows.Next() {
		var r ProjectSelectionRow
		if err := rows.Scan(&r.DriveFileID, &r.FileName, &r.Liked, &r.Rating, &r.UpdatedAt, &r.CodeID, &r.CodeMemo, &r.CodeLabel, &r.FolderPath); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
