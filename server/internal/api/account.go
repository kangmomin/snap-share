package api

import (
	"net/http"
	"snapshare/server/internal/auth"
)

func (s *Server) handleSessions(w http.ResponseWriter, r *http.Request) {
	u := s.currentUser(w, r)
	if u == nil {
		writeError(w, 401, "Unauthorized")
		return
	}
	sessions, err := s.Store.ListSessions(r.Context(), u.ID, u.SessionID)
	if err != nil {
		internalError(w, "sessions", err)
		return
	}
	writeJSON(w, 200, sessions)
}
func (s *Server) handleRevokeSessions(w http.ResponseWriter, r *http.Request) {
	u := s.currentUser(w, r)
	if u == nil {
		writeError(w, 401, "Unauthorized")
		return
	}
	id := r.PathValue("sessionId")
	if id == "all" {
		id = ""
	} else if !isUUID(id) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	if err := s.Store.RevokeSessions(r.Context(), u.ID, id); err != nil {
		internalError(w, "revokeSessions", err)
		return
	}
	if id == "" || id == u.SessionID {
		auth.ClearSessionCookie(w, s.Cfg.SecureCookies)
	}
	w.WriteHeader(204)
}
func (s *Server) handleAccountExport(w http.ResponseWriter, r *http.Request) {
	id := s.requireSession(w, r)
	if id == "" {
		return
	}
	data, err := s.Store.ExportAccount(r.Context(), id)
	if err != nil {
		internalError(w, "accountExport", err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="snap-share-account.json"`)
	writeJSON(w, 200, data)
}
func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	id := s.requireSession(w, r)
	if id == "" {
		return
	}
	var body struct {
		Confirmation string `json:"confirmation"`
	}
	if decodeJSON(r, &body, false) != nil || body.Confirmation != "DELETE" {
		writeErrorMsg(w, 400, "CONFIRMATION_REQUIRED", "DELETE를 입력해 탈퇴를 확인해 주세요")
		return
	}
	if err := s.Store.DeleteAccount(r.Context(), id); err != nil {
		internalError(w, "deleteAccount", err)
		return
	}
	auth.ClearSessionCookie(w, s.Cfg.SecureCookies)
	w.WriteHeader(204)
}
func (s *Server) handleNotifications(w http.ResponseWriter, r *http.Request) {
	id := s.requireSession(w, r)
	if id == "" {
		return
	}
	if r.Method == http.MethodPatch {
		var b struct {
			Enabled *bool `json:"enabled"`
			Read    bool  `json:"read"`
		}
		if decodeJSON(r, &b, false) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		if err := s.Store.UpdateNotifications(r.Context(), id, b.Enabled, b.Read); err != nil {
			internalError(w, "notifications.update", err)
			return
		}
	}
	result, err := s.Store.Notifications(r.Context(), id)
	if err != nil {
		internalError(w, "notifications", err)
		return
	}
	writeJSON(w, 200, result)
}
