package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"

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
func (s *Server) verifyDriveAccess(ctx context.Context, folderID string) *validationError {
	if s.Cfg.GoogleAPIKey == "" {
		return &validationError{500, "서버에 GOOGLE_API_KEY 가 설정되지 않았습니다. 관리자에게 문의해주세요."}
	}
	_, err := drive.ListImages(ctx, s.Cfg.GoogleAPIKey, folderID, 1, "")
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
		Title     *string `json:"title"`
		FolderURL *string `json:"folderUrl"`
		ShareMode *string `json:"shareMode"`
		Purpose   *string `json:"purpose"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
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
	case body.ShareMode != nil && *body.ShareMode != "public":
		invalid = "지원하지 않는 공유 모드입니다"
	case body.Purpose != nil && *body.Purpose != "download" && *body.Purpose != "select":
		invalid = "지원하지 않는 용도입니다"
	}
	if invalid != "" {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", invalid)
		return
	}
	purpose := "download"
	if body.Purpose != nil {
		purpose = *body.Purpose
	}

	folderID := extractFolderID(*body.FolderURL)
	if folderID == "" {
		writeErrorMsg(w, http.StatusBadRequest, "VALIDATION", "올바른 Google Drive 폴더 URL 을 입력해 주세요.")
		return
	}
	if verr := s.verifyDriveAccess(r.Context(), folderID); verr != nil {
		writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
		return
	}

	slug, err := generateUniqueID(r.Context(), 12, s.Store.SlugExists, "slug")
	if err != nil {
		internalError(w, "createProject.slug", err)
		return
	}
	project, err := s.Store.CreateProject(r.Context(), userID, *body.Title, folderID, purpose, slug)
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
	userID := s.requireSession(w, r)
	if userID == "" {
		return nil
	}
	return s.getOwnedProject(w, r, userID)
}

func (s *Server) handleGetProject(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	writeJSON(w, http.StatusOK, project)
}

func (s *Server) handleUpdateProject(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}

	var body struct {
		Title     *string `json:"title"`
		ShareMode *string `json:"shareMode"`
		Purpose   *string `json:"purpose"`
		FolderURL *string `json:"folderUrl"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErrorMsg(w, http.StatusBadRequest, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
	}

	var invalid string
	switch {
	case body.Title != nil && !charLenBetween(*body.Title, 1, 120):
		invalid = "제목은 1~120자여야 합니다"
	case body.ShareMode != nil && *body.ShareMode != "public":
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

	input := store.UpdateProjectInput{
		Title:     body.Title,
		ShareMode: body.ShareMode,
		Purpose:   body.Purpose,
	}
	if body.FolderURL != nil {
		folderID := extractFolderID(*body.FolderURL)
		if folderID == "" {
			writeErrorMsg(w, http.StatusBadRequest, "VALIDATION", "올바른 Google Drive 폴더 URL 을 입력해 주세요.")
			return
		}
		if verr := s.verifyDriveAccess(r.Context(), folderID); verr != nil {
			writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
			return
		}
		input.FolderID = &folderID
	}

	updated, err := s.Store.UpdateProject(r.Context(), project.ID, project.UserID, input)
	if err != nil {
		internalError(w, "updateProject", err)
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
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
