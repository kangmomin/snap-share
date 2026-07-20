package store

import "time"

// JSON 필드명은 기존 Next.js API 응답(drizzle 컬럼명)과 동일하게 유지한다.

type Project struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Title     string    `json:"title"`
	FolderID  string    `json:"folderId"`
	ShareMode string    `json:"shareMode"`
	Purpose   string    `json:"purpose"`
	Slug      string    `json:"slug"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type ShareCode struct {
	ID        string     `json:"id"`
	ProjectID string     `json:"projectId"`
	Code      string     `json:"code"`
	Memo      *string    `json:"memo"`
	ExpiresAt *time.Time `json:"expiresAt"`
	CreatedAt time.Time  `json:"createdAt"`
	RevokedAt *time.Time `json:"revokedAt"`
}

type Selection struct {
	ID          string    `json:"id"`
	ProjectID   string    `json:"projectId"`
	CodeID      string    `json:"codeId"`
	DriveFileID string    `json:"driveFileId"`
	FileName    string    `json:"fileName"`
	Liked       bool      `json:"liked"`
	Rating      *int      `json:"rating"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type User struct {
	ID    string  `json:"id"`
	Name  *string `json:"name"`
	Email *string `json:"email"`
	Image *string `json:"image"`
}
