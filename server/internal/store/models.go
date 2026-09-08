package store

import "time"

// JSON 필드명은 기존 Next.js API 응답(drizzle 컬럼명)과 동일하게 유지한다.

type Project struct {
	ID                string     `json:"id"`
	UserID            string     `json:"userId"`
	Title             string     `json:"title"`
	ResourceKey       string     `json:"resourceKey"`
	FolderID          string     `json:"folderId"`
	ShareMode         string     `json:"shareMode"`
	Purpose           string     `json:"purpose"`
	AllowSelection    bool       `json:"allowSelection"`
	AllowDownload     bool       `json:"allowDownload"`
	Slug              string     `json:"slug"`
	CreatedAt         time.Time  `json:"createdAt"`
	UpdatedAt         time.Time  `json:"updatedAt"`
	SharingPaused     bool       `json:"sharingPaused"`
	Lifecycle         string     `json:"lifecycle"`
	SelectionDeadline *time.Time `json:"selectionDeadline"`
	FolderVersion     int        `json:"folderVersion"`
	Role              string     `json:"role"`
	Favorite          bool       `json:"favorite"`
	CodeCount         int        `json:"codeCount"`
	SubmittedCount    int        `json:"submittedCount"`
	SelectionCount    int        `json:"selectionCount"`
}

type ShareCode struct {
	SelectionCount int        `json:"selectionCount"`
	ID             string     `json:"id"`
	ProjectID      string     `json:"projectId"`
	Code           string     `json:"code"`
	Memo           *string    `json:"memo"`
	ExpiresAt      *time.Time `json:"expiresAt"`
	CreatedAt      time.Time  `json:"createdAt"`
	RevokedAt      *time.Time `json:"revokedAt"`
	AllowDownload  *bool      `json:"allowDownload"`
	AllowSelection *bool      `json:"allowSelection"`
	MaxUses        *int       `json:"maxUses"`
	UseCount       int        `json:"useCount"`
	MaxSelections  *int       `json:"maxSelections"`
	SubmittedAt    *time.Time `json:"submittedAt"`
	LastActiveAt   *time.Time `json:"lastActiveAt"`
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
	FolderPath  string    `json:"folderPath"`
}

type User struct {
	ID    string  `json:"id"`
	Name  *string `json:"name"`
	Email *string `json:"email"`
	Image *string `json:"image"`
}
