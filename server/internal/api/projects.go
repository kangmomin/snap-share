package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"time"

	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

// validationError 는 lib/projects.ts 의 ProjectValidationError 를 재현한다.
type validationError struct {
	Status  int
	Message string
}

func (e *validationError) Error() string { return e.Message }

// verifyDriveAccess 는 폴더 접근을 API key 로 시험한다 (lib/projects.ts).
func (s *Server) verifyDriveAccess(ctx context.Context, folderID, resourceKey, userID, mode string) *validationError {
	key := s.Cfg.GoogleAPIKey
	if mode == "private" {
		token, err := s.privateDriveAccess(ctx, userID)
		if err != nil {
			return &validationError{409, "비공개 Drive 연결을 먼저 완료해 주세요"}
		}
		ctx = drive.WithAccessToken(ctx, token)
		key = ""
	} else if key == "" {
		return &validationError{500, "Drive 연결 설정을 확인해 주세요"}
	}
	meta, err := drive.GetFileMeta(ctx, key, folderID, drive.ResourceKey(folderID, resourceKey))
	if err == nil && (meta.MimeType != drive.FolderMime || meta.Trashed) {
		return &validationError{400, "삭제되지 않은 Drive 폴더 링크를 입력해 주세요"}
	}
	if err == nil {
		_, err = drive.ListImages(ctx, key, folderID, 1, "", drive.ResourceKey(folderID, resourceKey))
	}
	if err == nil {
		return nil
	}
	status, _, _ := drive.MapError(err)
	switch status {
	case 403:
		return &validationError{403, "폴더에 접근할 수 없습니다. Drive 에서 폴더를 '링크가 있는 모든 사용자' 로 공유했는지 확인해주세요."}
	case 404:
		return &validationError{404, "폴더를 찾을 수 없습니다. URL 을 다시 확인해주세요."}
	}
	return &validationError{500, "Drive API 호출에 실패했습니다."}
}

func (s *Server) handleListProjects(w http.ResponseWriter, r *http.Request) {
	userID := s.requireSession(w, r)
	if userID == "" {
		return
	}
	projects, err := s.Store.ListProjects(r.Context(), userID)
	if err != nil {
		internalError(w, "listProjects", err)
		return
	}
	writeJSON(w, http.StatusOK, projects)
}

func (s *Server) handleCreateProject(w http.ResponseWriter, r *http.Request) {
	userID := s.requireSession(w, r)
	if userID == "" {
		return
	}

	var body struct {
		Title          *string `json:"title"`
		FolderURL      *string `json:"folderUrl"`
		ShareMode      *string `json:"shareMode"`
		Purpose        *string `json:"purpose"`
		AllowSelection *bool   `json:"allowSelection"`
		AllowDownload  *bool   `json:"allowDownload"`
	}
	if err := decodeJSON(r, &body, false); err != nil {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
	}

	if body.Title != nil {
		title := strings.TrimSpace(*body.Title)
		body.Title = &title
	}
	// 첫 번째 검증 실패 메시지를 message 로 내려준다 (프론트는 message ?? error 를 표시)
	var invalid string
	switch {
	case body.Title == nil || *body.Title == "":
		invalid = "제목을 입력해 주세요"
	case !charLenBetween(*body.Title, 1, 120):
		invalid = "제목은 120자 이하여야 합니다"
	case body.FolderURL == nil || *body.FolderURL == "":
		invalid = "폴더 URL 을 입력해 주세요"
	case body.ShareMode != nil && *body.ShareMode != "public" && *body.ShareMode != "private":
		invalid = "지원하지 않는 공유 모드입니다"
	case body.Purpose != nil && *body.Purpose != "download" && *body.Purpose != "select":
		invalid = "지원하지 않는 용도입니다"
	}
	if invalid != "" {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", invalid)
		return
	}
	permissions, valid := requestedPermissions(body.Purpose, body.AllowSelection, body.AllowDownload, store.Permissions{AllowDownload: true})
	if !valid {
		writeErrorMsg(w, 400, "PERMISSION_REQUIRED", "셀렉 또는 다운로드 권한을 하나 이상 허용해 주세요")
		return
	}

	folderID := extractFolderID(*body.FolderURL)
	if folderID == "" {
		writeErrorMsg(w, http.StatusBadRequest, "VALIDATION", "올바른 Google Drive 폴더 URL 을 입력해 주세요.")
		return
	}
	mode := "public"
	if body.ShareMode != nil {
		mode = *body.ShareMode
	}
	if verr := s.verifyDriveAccess(r.Context(), folderID, extractResourceKey(*body.FolderURL), userID, mode); verr != nil {
		writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
		return
	}

	slug, err := generateUniqueID(r.Context(), 12, s.Store.SlugExists, "slug")
	if err != nil {
		internalError(w, "createProject.slug", err)
		return
	}
	project, err := s.Store.CreateProjectMode(r.Context(), userID, *body.Title, folderID, permissions.LegacyPurpose(), slug, extractResourceKey(*body.FolderURL), mode, permissions)
	if err != nil {
		internalError(w, "createProject", err)
		return
	}
	writeJSON(w, http.StatusCreated, project)
}

// getOwnedProject 는 path 의 projectId 를 검증·조회한다. 실패 시 404 를 쓰고 nil 반환.
func (s *Server) getOwnedProject(w http.ResponseWriter, r *http.Request, userID string) *store.Project {
	projectID := r.PathValue("projectId")
	if !isUUID(projectID) {
		writeError(w, http.StatusNotFound, "Not Found")
		return nil
	}
	project, err := s.Store.GetProject(r.Context(), projectID, userID)
	if err != nil {
		internalError(w, "getProject", err)
		return nil
	}
	if project == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return nil
	}
	return project
}

// requireOwnedProject 는 세션을 검증하고 path 의 projectId 로 소유 프로젝트를 조회한다.
// 실패 시(미인증/404) 응답을 쓰고 nil 을 반환한다.
func (s *Server) requireOwnedProject(w http.ResponseWriter, r *http.Request) *store.Project {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	userID := s.requireSession(w, r)
	if userID == "" {
		return nil
	}
	return s.getOwnedProject(w, r, userID)
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "viewer")
	if project == nil {
		return
	}
	writeJSON(w, http.StatusOK, project)
}

func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "editor")
	if project == nil {
		return
	}

	var body struct {
		Title              *string         `json:"title"`
		ShareMode          *string         `json:"shareMode"`
		Purpose            *string         `json:"purpose"`
		AllowSelection     *bool           `json:"allowSelection"`
		AllowDownload      *bool           `json:"allowDownload"`
		FolderURL          *string         `json:"folderUrl"`
		FolderPolicy       string          `json:"folderPolicy"`
		SharingPaused      *bool           `json:"sharingPaused"`
		Lifecycle          *string         `json:"lifecycle"`
		SelectionDeadline  json.RawMessage `json:"selectionDeadline"`
		InterruptDownloads bool            `json:"interruptDownloads"`
	}
	if err := decodeJSON(r, &body, false); err != nil {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
	}

	if project.Role != "owner" && (body.FolderURL != nil || body.ShareMode != nil || body.Lifecycle != nil) {
		writeError(w, 403, "OWNER_REQUIRED")
		return
	}
	if body.Lifecycle != nil && *body.Lifecycle != "active" && *body.Lifecycle != "archived" && *body.Lifecycle != "trashed" {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	var deadline *time.Time
	if body.SelectionDeadline != nil && string(body.SelectionDeadline) != "null" {
		var value string
		if json.Unmarshal(body.SelectionDeadline, &value) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		var valid bool
		deadline, valid = parseExpiresAt(value)
		if !valid {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if body.Title != nil {
		title := strings.TrimSpace(*body.Title)
		body.Title = &title
	}
	var invalid string
	switch {
	case body.Title != nil && !charLenBetween(*body.Title, 1, 120):
		invalid = "제목은 1~120자여야 합니다"
	case body.ShareMode != nil && *body.ShareMode != "public" && *body.ShareMode != "private":
		invalid = "지원하지 않는 공유 모드입니다"
	case body.Purpose != nil && *body.Purpose != "download" && *body.Purpose != "select":
		invalid = "지원하지 않는 용도입니다"
	case body.FolderURL != nil && *body.FolderURL == "":
		invalid = "폴더 URL 을 입력해 주세요"
	}
	if invalid != "" {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", invalid)
		return
	}

	if _, valid := requestedPermissions(body.Purpose, body.AllowSelection, body.AllowDownload, project.Permissions()); !valid {
		writeErrorMsg(w, 400, "PERMISSION_REQUIRED", "셀렉 또는 다운로드 권한을 하나 이상 허용해 주세요")
		return
	}
	input := store.UpdateProjectInput{
		Actor:          &store.PermissionActor{UserID: s.currentUser(w, r).ID, SessionID: s.currentUser(w, r).SessionID},
		Title:          body.Title,
		ShareMode:      body.ShareMode,
		Purpose:        body.Purpose,
		AllowSelection: body.AllowSelection, AllowDownload: body.AllowDownload,
		InterruptDownloads: body.InterruptDownloads,
		SharingPaused:      body.SharingPaused, Lifecycle: body.Lifecycle,
		SelectionDeadlineSet: body.SelectionDeadline != nil, SelectionDeadline: deadline,
		FolderPolicy: body.FolderPolicy,
	}
	mode := project.ShareMode
	if body.ShareMode != nil {
		mode = *body.ShareMode
	}
	if body.ShareMode != nil && body.FolderURL == nil {
		if verr := s.verifyDriveAccess(r.Context(), project.FolderID, project.ResourceKey, project.UserID, mode); verr != nil {
			writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
			return
		}
	}
	if body.FolderURL != nil {
		folderID := extractFolderID(*body.FolderURL)
		if folderID == "" {
			writeErrorMsg(w, http.StatusBadRequest, "VALIDATION", "올바른 Google Drive 폴더 URL 을 입력해 주세요.")
			return
		}
		if verr := s.verifyDriveAccess(r.Context(), folderID, extractResourceKey(*body.FolderURL), project.UserID, mode); verr != nil {
			writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
			return
		}
		input.FolderID = &folderID
		key := extractResourceKey(*body.FolderURL)
		input.ResourceKey = &key
	}

	updated, err := s.Store.UpdateProject(r.Context(), project.ID, project.UserID, input)
	if err != nil {
		writeStoreError(w, "updateProject", err)
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	updated.Role = project.Role
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	if _, err := s.Store.DeleteProject(r.Context(), project.ID, project.UserID); err != nil {
		internalError(w, "deleteProject", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func internalError(w http.ResponseWriter, tag string, err error) {
	log.Printf("[%s] %v", tag, err)
	writeError(w, http.StatusInternalServerError, "Internal Error")
}
