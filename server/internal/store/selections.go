package store

import (
	"context"
	"time"
)

const selectionCols = `id::text, project_id::text, code_id::text, drive_file_id, file_name,
	liked, rating, created_at, updated_at`

func (s *Store) UpsertSelection(ctx context.Context, projectID, codeID, driveFileID, fileName string, liked bool, rating *int) (*Selection, error) {
	row := s.pool.QueryRow(ctx,
		`INSERT INTO selections (project_id, code_id, drive_file_id, file_name, liked, rating)
		 VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
		 ON CONFLICT (project_id, code_id, drive_file_id)
		 DO UPDATE SET liked = $5, rating = $6, file_name = $4, updated_at = now()
		 RETURNING `+selectionCols,
		projectID, codeID, driveFileID, fileName, liked, rating,
	)

	var sel Selection
	err := row.Scan(
		&sel.ID, &sel.ProjectID, &sel.CodeID, &sel.DriveFileID, &sel.FileName,
		&sel.Liked, &sel.Rating, &sel.CreatedAt, &sel.UpdatedAt,
	)
	if err != nil {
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
	DriveFileID string
	FileName    string
	Liked       bool
	Rating      *int
	UpdatedAt   time.Time
	CodeMemo    *string
	CodeLabel   string
}

func (s *Store) ListProjectSelections(ctx context.Context, projectID, ownerUserID string) ([]ProjectSelectionRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT selections.drive_file_id, selections.file_name, selections.liked, selections.rating,
		        selections.updated_at, share_codes.memo, share_codes.code
		 FROM selections
		 JOIN share_codes ON selections.code_id = share_codes.id
		 JOIN projects ON selections.project_id = projects.id
		 WHERE selections.project_id = $1::uuid AND projects.user_id = $2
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
		if err := rows.Scan(&r.DriveFileID, &r.FileName, &r.Liked, &r.Rating, &r.UpdatedAt, &r.CodeMemo, &r.CodeLabel); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
