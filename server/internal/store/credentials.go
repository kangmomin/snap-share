package store

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
)

type DriveCredential struct {
	EncryptedToken string
	Version        int
}

func (s *Store) DriveCredential(ctx context.Context, userID string) (*DriveCredential, error) {
	var c DriveCredential
	err := s.pool.QueryRow(ctx, `SELECT encrypted_token,version FROM drive_credentials WHERE user_id=$1`, userID).Scan(&c.EncryptedToken, &c.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &c, err
}
func (s *Store) SaveDriveConsent(ctx context.Context, userID, encrypted string) error {
	_, err := s.pool.Exec(ctx, `INSERT INTO drive_credentials(user_id,encrypted_token) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET encrypted_token=$2,version=drive_credentials.version+1,updated_at=now()`, userID, encrypted)
	return err
}
func (s *Store) RefreshDriveCredential(ctx context.Context, userID, encrypted, previous string) (bool, error) {
	tag, err := s.pool.Exec(ctx, `UPDATE drive_credentials SET encrypted_token=$2,version=version+1,updated_at=now() WHERE user_id=$1 AND encrypted_token=$3`, userID, encrypted, previous)
	return tag.RowsAffected() == 1, err
}
func (s *Store) DisconnectDrive(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM drive_credentials WHERE user_id=$1`, userID)
	return err
}
