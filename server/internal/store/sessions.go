package store

import (
	"context"
	"time"
)

type OwnerSession struct {
	ID         string    `json:"id"`
	Device     string    `json:"device"`
	CreatedAt  time.Time `json:"createdAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
	Current    bool      `json:"current"`
}

func (s *Store) CreateSession(ctx context.Context, userID, device string) (string, error) {
	var id string
	err := s.pool.QueryRow(ctx, `INSERT INTO owner_sessions(user_id,device) VALUES($1,$2) RETURNING id::text`, userID, device).Scan(&id)
	return id, err
}

func (s *Store) CheckSession(ctx context.Context, userID, id string) (bool, error) {
	var valid bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM owner_sessions WHERE id=$1::uuid AND user_id=$2 AND revoked_at IS NULL AND expires_at>now())`, id, userID).Scan(&valid)
	if err != nil || !valid {
		return valid, err
	}
	// Updating an existing active record never recreates a concurrently revoked session.
	_, err = s.pool.Exec(ctx, `UPDATE owner_sessions SET last_seen_at=now(),expires_at=now()+interval '30 days' WHERE id=$1::uuid AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() AND last_seen_at<now()-interval '1 minute'`, id, userID)
	return valid, err
}

func (s *Store) ListSessions(ctx context.Context, userID, current string) ([]OwnerSession, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text,device,created_at,last_seen_at,expires_at FROM owner_sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []OwnerSession{}
	for rows.Next() {
		var row OwnerSession
		if err := rows.Scan(&row.ID, &row.Device, &row.CreatedAt, &row.LastSeenAt, &row.ExpiresAt); err != nil {
			return nil, err
		}
		row.Current = row.ID == current
		result = append(result, row)
	}
	return result, rows.Err()
}

func (s *Store) RevokeSessions(ctx context.Context, userID, id string) error {
	_, err := s.pool.Exec(ctx, `UPDATE owner_sessions SET revoked_at=now() WHERE user_id=$1 AND ($2='' OR id::text=$2) AND revoked_at IS NULL`, userID, id)
	return err
}
