package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func scanUser(row pgx.Row) (*User, error) {
	var u User
	err := row.Scan(&u.ID, &u.Name, &u.Email, &u.Image)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// FindUserByGoogleAccount 는 account (provider='google') 로 연결된 user 를 찾는다.
func (s *Store) FindUserByGoogleAccount(ctx context.Context, providerAccountID string) (*User, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT "user".id, "user".name, "user".email, "user".image
		 FROM account
		 JOIN "user" ON account."userId" = "user".id
		 WHERE account.provider = 'google' AND account."providerAccountId" = $1
		 LIMIT 1`,
		providerAccountID,
	)
	return scanUser(row)
}

func (s *Store) FindUserByEmail(ctx context.Context, email string) (*User, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT id, name, email, image FROM "user" WHERE email = $1 LIMIT 1`,
		email,
	)
	return scanUser(row)
}

// GoogleAccountInput 은 OAuth 콜백에서 받은 계정 정보다.
// 토큰류는 기존 스키마 컬럼 유지 차원에서 저장하지만 런타임에서 쓰이지 않는다
// (Drive 접근은 GOOGLE_API_KEY 단일 경로).
type GoogleAccountInput struct {
	ProviderAccountID string
	AccessToken       *string
	ExpiresAt         *int64
	TokenType         *string
	Scope             *string
	IDToken           *string
}

// CreateUserWithGoogleAccount 는 user 행과 account 행을 트랜잭션으로 생성한다.
// userID 는 호출자가 생성한 UUID (기존 drizzle $defaultFn(crypto.randomUUID) 재현).
func (s *Store) CreateUserWithGoogleAccount(ctx context.Context, userID string, name, email, image *string, acc GoogleAccountInput) (*User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	row := tx.QueryRow(ctx,
		`INSERT INTO "user" (id, name, email, image) VALUES ($1, $2, $3, $4)
		 RETURNING id, name, email, image`,
		userID, name, email, image,
	)
	u, err := scanUser(row)
	if err != nil {
		return nil, err
	}

	if err := insertAccount(ctx, tx, userID, acc); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return u, nil
}

// LinkGoogleAccount 는 기존 user 에 google account 행을 연결한다
// (동일 이메일로 재가입한 케이스 — provider 가 google 하나뿐이므로 이메일 연결이 안전하다).
func (s *Store) LinkGoogleAccount(ctx context.Context, userID string, acc GoogleAccountInput) error {
	return insertAccount(ctx, s.pool, userID, acc)
}

// execer 는 pgxpool.Pool 과 pgx.Tx 양쪽을 받기 위한 최소 인터페이스다.
type execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func insertAccount(ctx context.Context, db execer, userID string, acc GoogleAccountInput) error {
	_, err := db.Exec(ctx,
		`INSERT INTO account ("userId", type, provider, "providerAccountId",
		                      access_token, expires_at, token_type, scope, id_token)
		 VALUES ($1, 'oidc', 'google', $2, $3, $4, $5, $6, $7)
		 ON CONFLICT (provider, "providerAccountId")
		 DO UPDATE SET access_token = $3, expires_at = $4, id_token = $7`,
		userID, acc.ProviderAccountID,
		acc.AccessToken, acc.ExpiresAt, acc.TokenType, acc.Scope, acc.IDToken,
	)
	return err
}
