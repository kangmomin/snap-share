package api

import (
	"context"
	"errors"
	"net/http"
	"snapshare/server/internal/store"
	"strings"
	"time"
)

func (s *Server) requireProjectRole(w http.ResponseWriter, r *http.Request, minimum string) *store.Project {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	userID := s.requireSession(w, r)
	if userID == "" {
		return nil
	}
	if !isUUID(r.PathValue("projectId")) {
		writeError(w, 404, "Not Found")
		return nil
	}
	p, err := s.Store.GetAccessibleProject(r.Context(), r.PathValue("projectId"), userID)
	if err != nil {
		internalError(w, "projectAccess", err)
		return nil
	}
	if p == nil {
		writeError(w, 404, "Not Found")
		return nil
	}
	allowed := p.Role == "owner" || (minimum == "viewer" && p.Role != "") || (minimum == "editor" && p.Role == "editor")
	if !allowed {
		writeError(w, 403, "Forbidden")
		return nil
	}
	return p
}
func writeStoreError(w http.ResponseWriter, tag string, err error) {
	var p store.PolicyError
	if errors.As(err, &p) {
		writeError(w, 409, string(p))
		return
	}
	internalError(w, tag, err)
}
func (s *Server) handleMembers(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "owner")
	if p == nil {
		return
	}
	if r.Method == http.MethodPost {
		var body struct {
			Email string `json:"email"`
			Role  string `json:"role"`
		}
		if decodeJSON(r, &body, false) != nil || !charLenBetween(strings.TrimSpace(body.Email), 3, 320) || (body.Role != "editor" && body.Role != "viewer") {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		if err := s.Store.PutMember(r.Context(), p.ID, p.UserID, strings.TrimSpace(body.Email), body.Role); err != nil {
			writeStoreError(w, "member.add", err)
			return
		}
	}
	rows, err := s.Store.ListMembers(r.Context(), p.ID)
	if err != nil {
		internalError(w, "members", err)
		return
	}
	writeJSON(w, 200, rows)
}
func (s *Server) handleRemoveMember(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "owner")
	if p == nil {
		return
	}
	if err := s.Store.RemoveMember(r.Context(), p.ID, r.PathValue("userId")); err != nil {
		internalError(w, "member.remove", err)
		return
	}
	w.WriteHeader(204)
}
func (s *Server) handleFavorite(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "viewer")
	if p == nil {
		return
	}
	var body struct {
		Favorite bool `json:"favorite"`
	}
	if decodeJSON(r, &body, false) != nil {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	if err := s.Store.SetFavorite(r.Context(), p.ID, s.sessionUserID(w, r), body.Favorite); err != nil {
		internalError(w, "favorite", err)
		return
	}
	w.WriteHeader(204)
}
func (s *Server) handleProjectEvents(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	events, err := s.Store.ProjectEvents(r.Context(), p.ID)
	if err != nil {
		internalError(w, "events", err)
		return
	}
	writeJSON(w, 200, events)
}
