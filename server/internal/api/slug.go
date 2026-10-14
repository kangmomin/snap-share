package api

import (
	"context"
	"net/http"
	"strings"
	"time"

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
	project, _ := s.slugAccess(w, r)
	return project
}

// slugAccess 는 requireSlugAccess 와 같고 게스트의 공유 코드도 돌려준다 (owner 면 nil).
func (s *Server) slugAccess(w http.ResponseWriter, r *http.Request) (*store.Project, *store.ShareCode) {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	project := s.loadProjectBySlug(w, r)
	if project == nil {
		return nil, nil
	}
	if s.sessionUserID(w, r) == project.UserID {
		return project, nil
	}
	if !project.GuestOpen() {
		writeErrorMsg(w, 403, "SHARING_PAUSED", "공유가 일시 중지되었거나 종료된 프로젝트입니다")
		return nil, nil
	}
	code, ok := s.activeGuest(w, r, project.ID)
	if !ok {
		return nil, nil
	}
	if code != nil {
		return project, code
	}
	writeError(w, http.StatusUnauthorized, "Unauthorized")
	return nil, nil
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
	var codeID string
	var expiresAt any
	var guestCode *store.ShareCode
	if !hasAccess {
		code, ok := s.activeGuest(w, r, project.ID)
		if !ok {
			return
		}
		hasAccess = code != nil && project.GuestOpen()
		guestCode = code
		if code != nil {
			codeID = code.ID
			expiresAt = code.ExpiresAt
		}
	}

	var versions []store.ProjectVersion
	if hasAccess {
		var err error
		if versions, err = s.Store.ListVersions(r.Context(), project.ID); err != nil {
			internalError(w, "slugVersions", err)
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"primaryVersionName": project.PrimaryVersionName,
		"versions":           guestVersions(project, versions, isOwner, guestCode),
		"primaryAccessible":  guestCode == nil || guestCode.CanAccessVersion(""),
		"id":                 project.ID,
		"title":              project.Title,
		"purpose":            project.Purpose,
		"allowSelection":     project.AllowSelection,
		"allowDownload":      project.AllowDownload,
		"hasAccess":          hasAccess,
		"isOwner":            isOwner,
		"codeId":             codeID,
		"expiresAt":          expiresAt,
		"folderId":           project.FolderID,
		"folderVersion":      project.FolderVersion,
		"sharingPaused":      !project.GuestOpen(),
		"selectionDeadline":  project.SelectionDeadline,
		"guest":              guestPolicy(project, guestCode),
	})
}

func (s *Server) handleVerifyCode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code *string `json:"code"`
	}
	if err := decodeJSON(r, &body, false); err != nil || body.Code == nil || strings.TrimSpace(*body.Code) == "" {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	p := s.loadProjectBySlug(w, r)
	if p == nil {
		return
	}
	admitted, _ := auth.GuestCodeID(r, s.Cfg.AuthSecret, p.ID)
	result, err := s.Store.VerifyCode(r.Context(), r.PathValue("slug"), strings.TrimSpace(*body.Code), admitted)
	if err != nil {
		internalError(w, "verifyCode", err)
		return
	}
	if !result.OK {
		writeError(w, http.StatusUnauthorized, result.Reason)
		return
	}

	token, err := auth.IssueGuestToken(s.Cfg.AuthSecret, result.Project.ID, result.CodeID, result.ExpiresAt)
	if err != nil {
		internalError(w, "issueGuestToken", err)
		return
	}
	auth.SetGuestCookie(w, result.Project.ID, token, s.Cfg.SecureCookies, result.ExpiresAt)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "codeId": result.CodeID, "expiresAt": result.ExpiresAt})
}

func guestPolicy(p *store.Project, c *store.ShareCode) map[string]any {
	if c == nil {
		return nil
	}
	permissions := p.GuestPermissions(c)
	return map[string]any{"label": c.Memo, "allowSelection": permissions.AllowSelection, "allowDownload": permissions.AllowDownload, "maxSelections": c.MaxSelections, "submittedAt": c.SubmittedAt, "lastActiveAt": c.LastActiveAt}
}

// ok=false means a DB error was already reported; it must not clear a valid cookie.
func (s *Server) activeGuest(w http.ResponseWriter, r *http.Request, projectID string) (*store.ShareCode, bool) {
	codeID, valid := auth.GuestCodeID(r, s.Cfg.AuthSecret, projectID)
	if valid && isUUID(codeID) {
		code, err := s.Store.ActiveGuestCode(r.Context(), projectID, codeID)
		if err != nil {
			internalError(w, "activeGuest", err)
			return nil, false
		}
		if code != nil {
			return code, true
		}
	}
	if _, err := r.Cookie(auth.GuestCookieName(projectID)); err == nil {
		auth.ClearGuestCookie(w, projectID, s.Cfg.SecureCookies)
	}
	return nil, true
}
