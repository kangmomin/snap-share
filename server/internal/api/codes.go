package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"snapshare/server/internal/store"
)

func (s *Server) handleListCodes(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "editor")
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
	project := s.requireProjectRole(w, r, "editor")
	if project == nil {
		return
	}

	var body struct {
		Memo           *string  `json:"memo"`
		ExpiresAt      *string  `json:"expiresAt"`
		AllowSelection *bool    `json:"allowSelection"`
		AllowDownload  *bool    `json:"allowDownload"`
		MaxUses        *int     `json:"maxUses"`
		MaxSelections  *int     `json:"maxSelections"`
		VersionIDs     []string `json:"versionIds"`
	}
	// 빈 body 는 허용하되, 잘못된 타입/형식은 400 — 삼키면 만료 없는 코드가 조용히 발급된다
	if err := decodeOptionalJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	var expiresAt *time.Time
	if (body.Memo != nil && !charLenBetween(*body.Memo, 0, 120)) || !validLimit(body.MaxUses) || !validLimit(body.MaxSelections) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	if body.ExpiresAt != nil {
		t, ok := parseExpiresAt(*body.ExpiresAt)
		if !ok || !t.After(time.Now()) {
			writeError(w, http.StatusBadRequest, "BAD_REQUEST")
			return
		}
		expiresAt = t
	}

	versionIDs, ok := s.codeVersions(w, r, project.ID, body.VersionIDs)
	if !ok {
		return
	}

	code, err := generateUniqueID(r.Context(), 16, s.Store.CodeExists, "공유 코드")
	if err != nil {
		internalError(w, "issueCode.code", err)
		return
	}
	created, err := s.Store.IssueCodes(r.Context(), project.ID, []store.NewCode{{Code: code, Memo: body.Memo, ExpiresAt: expiresAt, AllowDownload: body.AllowDownload, AllowSelection: body.AllowSelection, MaxUses: body.MaxUses, MaxSelections: body.MaxSelections, VersionIDs: versionIDs}})
	if err != nil {
		internalError(w, "issueCode", err)
		return
	}
	writeJSON(w, http.StatusCreated, created[0])
}

func (s *Server) handleUpdateCode(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "editor")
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

	user := s.currentUser(w, r)
	input := store.UpdateCodeInput{Actor: &store.PermissionActor{UserID: user.ID, SessionID: user.SessionID}}
	if value, ok := raw["interruptDownloads"]; ok {
		if json.Unmarshal(value, &input.InterruptDownloads) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if value, ok := raw["allowSelection"]; ok {
		input.AllowSelectionSet = true
		if json.Unmarshal(value, &input.AllowSelection) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if value, ok := raw["allowDownload"]; ok {
		input.AllowDownloadSet = true
		if json.Unmarshal(value, &input.AllowDownload) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if value, ok := raw["maxUses"]; ok {
		input.MaxUsesSet = true
		if json.Unmarshal(value, &input.MaxUses) != nil || !validLimit(input.MaxUses) {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if value, ok := raw["maxSelections"]; ok {
		input.MaxSelectionsSet = true
		if json.Unmarshal(value, &input.MaxSelections) != nil || !validLimit(input.MaxSelections) {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	if value, ok := raw["versionIds"]; ok {
		input.VersionIDsSet = true
		if json.Unmarshal(value, &input.VersionIDs) != nil {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		if input.VersionIDs, ok = s.codeVersions(w, r, project.ID, input.VersionIDs); !ok {
			return
		}
	}
	if v, ok := raw["memo"]; ok {
		input.MemoSet = true
		if string(v) != "null" {
			var memo string
			if err := json.Unmarshal(v, &memo); err != nil || !charLenBetween(memo, 0, 120) {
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
		writeStoreError(w, "updateCode", err)
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "Not Found")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func validLimit(value *int) bool { return value == nil || (*value > 0 && *value <= 1000000) }

func (s *Server) handleBatchCodes(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	var body struct {
		Recipients     []string `json:"recipients"`
		ExpiresAt      *string  `json:"expiresAt"`
		AllowSelection *bool    `json:"allowSelection"`
		AllowDownload  *bool    `json:"allowDownload"`
		MaxUses        *int     `json:"maxUses"`
		MaxSelections  *int     `json:"maxSelections"`
		VersionIDs     []string `json:"versionIds"`
	}
	if decodeJSON(r, &body, false) != nil || len(body.Recipients) < 1 || len(body.Recipients) > 50 || !validLimit(body.MaxUses) || !validLimit(body.MaxSelections) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	var expiry *time.Time
	if body.ExpiresAt != nil {
		var valid bool
		expiry, valid = parseExpiresAt(*body.ExpiresAt)
		if !valid || !expiry.After(time.Now()) {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
	}
	versionIDs, ok := s.codeVersions(w, r, p.ID, body.VersionIDs)
	if !ok {
		return
	}
	inputs := []store.NewCode{}
	for _, name := range body.Recipients {
		name = strings.TrimSpace(name)
		if !charLenBetween(name, 1, 120) {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		code, err := generateUniqueID(r.Context(), 16, s.Store.CodeExists, "code")
		if err != nil {
			internalError(w, "batchCode", err)
			return
		}
		inputs = append(inputs, store.NewCode{Code: code, Memo: &name, ExpiresAt: expiry, AllowDownload: body.AllowDownload, AllowSelection: body.AllowSelection, MaxUses: body.MaxUses, MaxSelections: body.MaxSelections, VersionIDs: versionIDs})
	}
	rows, err := s.Store.IssueCodes(r.Context(), p.ID, inputs)
	if err != nil {
		writeStoreError(w, "batchCodes", err)
		return
	}
	writeJSON(w, 201, rows)
}
func (s *Server) handleBatchRevokeCodes(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	var body struct {
		CodeIDs []string `json:"codeIds"`
	}
	if decodeJSON(r, &body, false) != nil || len(body.CodeIDs) < 1 || len(body.CodeIDs) > 50 {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	seen := map[string]bool{}
	ids := []string{}
	for _, id := range body.CodeIDs {
		if !isUUID(id) {
			writeError(w, 400, "BAD_REQUEST")
			return
		}
		if !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	if err := s.Store.RevokeCodes(r.Context(), p.ID, ids); err != nil {
		writeStoreError(w, "batchRevoke", err)
		return
	}
	w.WriteHeader(204)
}

func (s *Server) handleRevokeCode(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "editor")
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
