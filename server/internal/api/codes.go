package api

import (
	"encoding/json"
	"net/http"
	"time"

	"snapshare/server/internal/store"
)

func (s *Server) handleListCodes(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	codes, err := s.Store.ListCodes(r.Context(), project.ID, project.UserID)
	if err != nil {
		internalError(w, "listCodes", err)
		return
	}
	writeJSON(w, http.StatusOK, codes)
}

// parseExpiresAt 은 zod .datetime() 이 받던 ISO 문자열을 파싱한다.
func parseExpiresAt(value string) (*time.Time, bool) {
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, value); err == nil {
			return &t, true
		}
	}
	return nil, false
}

func (s *Server) handleIssueCode(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}

	var body struct {
		Memo      *string `json:"memo"`
		ExpiresAt *string `json:"expiresAt"`
	}
	// 빈 body 는 허용하되, 잘못된 타입/형식은 400 — 삼키면 만료 없는 코드가 조용히 발급된다
	if err := decodeOptionalJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	var expiresAt *time.Time
	if body.ExpiresAt != nil {
		t, ok := parseExpiresAt(*body.ExpiresAt)
		if !ok {
			writeError(w, http.StatusBadRequest, "BAD_REQUEST")
			return
		}
		expiresAt = t
	}

	code, err := generateUniqueID(r.Context(), 16, s.Store.CodeExists, "공유 코드")
	if err != nil {
		internalError(w, "issueCode.code", err)
		return
	}
	created, err := s.Store.IssueCode(r.Context(), project.ID, code, body.Memo, expiresAt)
	if err != nil {
		internalError(w, "issueCode", err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateCode(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	codeID := r.PathValue("codeId")
	if !isUUID(codeID) {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}

	// memo/expiresAt 는 3상태 (키 없음=미변경 / null=해제 / 값=설정) — RawMessage 로 구분.
	// 빈 body 는 변경 없음으로 허용하되, 객체가 아닌 body 는 400 (기존 zod 동작).
	raw := map[string]json.RawMessage{}
	if err := decodeOptionalJSON(r, &raw); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	input := store.UpdateCodeInput{}
	if v, ok := raw["memo"]; ok {
		input.MemoSet = true
		if string(v) != "null" {
			var memo string
			if err := json.Unmarshal(v, &memo); err != nil {
				writeError(w, http.StatusBadRequest, "BAD_REQUEST")
				return
			}
			input.Memo = &memo
		}
	}
	if v, ok := raw["expiresAt"]; ok {
		input.ExpiresAtSet = true
		if string(v) != "null" {
			var str string
			if err := json.Unmarshal(v, &str); err != nil {
				writeError(w, http.StatusBadRequest, "BAD_REQUEST")
				return
			}
			t, valid := parseExpiresAt(str)
			if !valid {
				writeError(w, http.StatusBadRequest, "BAD_REQUEST")
				return
			}
			input.ExpiresAt = t
		}
	}

	updated, err := s.Store.UpdateCode(r.Context(), codeID, project.ID, input)
	if err != nil {
		internalError(w, "updateCode", err)
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleRevokeCode(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	codeID := r.PathValue("codeId")
	if !isUUID(codeID) {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	ok, err := s.Store.RevokeCode(r.Context(), codeID, project.ID)
	if err != nil {
		internalError(w, "revokeCode", err)
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
