package api

import (
	"encoding/json"
	"net/http"

	"snapshare/server/internal/auth"
	"snapshare/server/internal/store"
)

// loadProjectBySlug 는 path 의 slug 로 프로젝트를 조회한다.
// 없으면 404, 조회 오류면 500 을 쓰고 nil 반환.
func (s *Server) loadProjectBySlug(w http.ResponseWriter, r *http.Request) *store.Project {
	project, err := s.Store.GetProjectBySlug(r.Context(), r.PathValue("slug"))
	if err != nil {
		internalError(w, "getProjectBySlug", err)
		return nil
	}
	if project == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return nil
	}
	return project
}

// requireSlugAccess 는 lib/slug-auth.ts 를 재현한다:
// slug 로 프로젝트 조회(404) → owner 세션 OR 게스트 쿠키(401).
func (s *Server) requireSlugAccess(w http.ResponseWriter, r *http.Request) *store.Project {
	project := s.loadProjectBySlug(w, r)
	if project == nil {
		return nil
	}
	if s.sessionUserID(w, r) == project.UserID {
		return project
	}
	if _, ok := auth.GuestCodeID(r, s.Cfg.AuthSecret, project.ID); ok {
		return project
	}
	writeError(w, http.StatusUnauthorized, "Unauthorized")
	return nil
}

// handleSlugMeta 는 신설 엔드포인트다 — 기존에 서버 컴포넌트가 하던
// hasAccess/isOwner 판정을 static export 프론트가 fetch 로 조회한다.
func (s *Server) handleSlugMeta(w http.ResponseWriter, r *http.Request) {
	project := s.loadProjectBySlug(w, r)
	if project == nil {
		return
	}

	isOwner := s.sessionUserID(w, r) == project.UserID
	hasAccess := isOwner
	if !hasAccess {
		_, hasAccess = auth.GuestCodeID(r, s.Cfg.AuthSecret, project.ID)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"id":        project.ID,
		"title":     project.Title,
		"purpose":   project.Purpose,
		"hasAccess": hasAccess,
		"isOwner":   isOwner,
	})
}

func (s *Server) handleVerifyCode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code *string `json:"code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Code == nil || *body.Code == "" {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	result, err := s.Store.VerifyCode(r.Context(), r.PathValue("slug"), *body.Code)
	if err != nil {
		internalError(w, "verifyCode", err)
		return
	}
	if !result.OK {
		writeError(w, http.StatusUnauthorized, result.Reason)
		return
	}

	token, err := auth.IssueGuestToken(s.Cfg.AuthSecret, result.Project.ID, result.CodeID)
	if err != nil {
		internalError(w, "issueGuestToken", err)
		return
	}
	auth.SetGuestCookie(w, result.Project.ID, token, s.Cfg.SecureCookies)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
