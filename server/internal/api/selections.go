package api

import (
	"encoding/json"
	"net/http"

	"snapshare/server/internal/store"
)

// ─── owner: 셀렉 결과 ────────────────────────────────────────────────────────

// selectionRawRow 는 셀렉 결과 화면(SelectionResultsView)이 클라이언트에서
// 집계하는 raw 행이다 — 기존엔 서버 컴포넌트가 DB 를 직접 조회해 내려주던 데이터.
type selectionRawRow struct {
	CodeID      string  `json:"codeId"`
	DriveFileID string  `json:"driveFileId"`
	FileName    string  `json:"fileName"`
	Liked       bool    `json:"liked"`
	Rating      *int    `json:"rating"`
	UpdatedAt   string  `json:"updatedAt"`
	CodeMemo    *string `json:"codeMemo"`
	CodeLabel   string  `json:"codeLabel"`
	FolderPath  string  `json:"folderPath"`
}

func (s *Server) handleProjectSelections(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "viewer")
	if project == nil {
		return
	}

	rows, err := s.Store.ListProjectSelections(r.Context(), project.ID, project.UserID)
	if err != nil {
		internalError(w, "projectSelections", err)
		return
	}

	rawRows := make([]selectionRawRow, 0, len(rows))
	for _, row := range rows {
		rawRows = append(rawRows, selectionRawRow{
			CodeID:      row.CodeID,
			DriveFileID: row.DriveFileID,
			FileName:    row.FileName,
			Liked:       row.Liked,
			Rating:      row.Rating,
			UpdatedAt:   row.UpdatedAt.UTC().Format("2006-01-02T15:04:05.000Z"),
			CodeMemo:    row.CodeMemo,
			CodeLabel:   row.CodeLabel,
			FolderPath:  row.FolderPath,
		})
	}

	codes, err := s.Store.ListCodes(r.Context(), project.ID, project.UserID)
	if err != nil {
		internalError(w, "participants", err)
		return
	}
	participants := []map[string]any{}
	for _, code := range codes {
		label := "수신자 " + code.ID[:8]
		if code.Memo != nil && *code.Memo != "" {
			label = *code.Memo
		}
		participants = append(participants, map[string]any{"codeId": code.ID, "label": label, "submittedAt": code.SubmittedAt, "revokedAt": code.RevokedAt, "selectionCount": code.SelectionCount, "lastActiveAt": code.LastActiveAt})
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": rawRows, "participants": participants})
}

// ─── 게스트: 평가 조회/저장 ──────────────────────────────────────────────────

// resolveGuest 는 기존 /api/s/[slug]/selections 의 게스트 전용 가드를 재현한다.
// 실패 시 응답을 쓰고 codeID="" 반환.
func (s *Server) resolveGuest(w http.ResponseWriter, r *http.Request) (project *store.Project, codeID string) {
	p := s.loadProjectBySlug(w, r)
	if p == nil {
		return nil, ""
	}
	if !p.GuestOpen() {
		writeError(w, 403, "SHARING_PAUSED")
		return nil, ""
	}
	if s.sessionUserID(w, r) == p.UserID {
		writeErrorMsg(w, http.StatusForbidden, "OWNER_FORBIDDEN", "관리자는 평가할 수 없습니다. 게스트 코드로 접속하세요.")
		return nil, ""
	}
	code, ok := s.activeGuest(w, r, p.ID)
	if !ok {
		return nil, ""
	}
	if code == nil {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return nil, ""
	}
	if !p.GuestPermissions(code).AllowSelection {
		writeErrorMsg(w, http.StatusForbidden, "SELECTION_DISABLED", "이 코드에는 셀렉 권한이 없습니다.")
		return nil, ""
	}
	return p, code.ID
}

func (s *Server) handleGuestSelectionsGet(w http.ResponseWriter, r *http.Request) {
	project, codeID := s.resolveGuest(w, r)
	if project == nil {
		return
	}
	selections, err := s.Store.ListGuestSelections(r.Context(), project.ID, codeID)
	if err != nil {
		internalError(w, "guestSelections", err)
		return
	}
	code, err := s.Store.ActiveGuestCode(r.Context(), project.ID, codeID)
	if err != nil {
		internalError(w, "guestStatus", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"selections": selections, "guest": guestPolicy(project, code), "selectionDeadline": project.SelectionDeadline, "folderVersion": project.FolderVersion})
}

func (s *Server) handleGuestEvents(w http.ResponseWriter, r *http.Request) {
	p, codeID := s.resolveGuest(w, r)
	if p == nil {
		return
	}
	events, err := s.Store.ProjectEvents(r.Context(), p.ID, codeID)
	if err != nil {
		internalError(w, "guestEvents", err)
		return
	}
	writeJSON(w, http.StatusOK, events)
}

func (s *Server) handleGuestSelectionsPost(w http.ResponseWriter, r *http.Request) {
	project, codeID := s.resolveGuest(w, r)
	if project == nil {
		return
	}

	// Omitted fields remain unchanged; explicit rating:null clears the rating.
	var raw struct {
		CodeID      *string         `json:"codeId"`
		DriveFileID *string         `json:"driveFileId"`
		FileName    *string         `json:"fileName"`
		Liked       *bool           `json:"liked"`
		Rating      json.RawMessage `json:"rating"`
	}
	if err := decodeJSON(r, &raw, false); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	// 길이는 문자 수 기준 (기존 zod .max() 및 varchar(n) 과 동일) — byte 길이로 재면
	// 한글 등 멀티바이트 파일명이 부당하게 거부된다
	valid := raw.DriveFileID != nil && charLenBetween(*raw.DriveFileID, 1, 255) &&
		fileIDRe.MatchString(*raw.DriveFileID) && (raw.Liked != nil || raw.Rating != nil)
	var rating *int
	if valid && raw.Rating != nil && string(raw.Rating) != "null" {
		var n int
		if err := json.Unmarshal(raw.Rating, &n); err != nil || n < 1 || n > 5 {
			valid = false
		} else {
			rating = &n
		}
	}
	if !valid {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	if raw.CodeID != nil && *raw.CodeID != codeID {
		writeError(w, http.StatusConflict, "GUEST_CHANGED")
		return
	}
	r, apiKey, ok := s.resolveDrive(w, r, project)
	if !ok {
		return
	}
	meta, err := s.projectImage(r, project, apiKey, *raw.DriveFileID)
	if err != nil {
		writeDriveError(w, "selections.file", err)
		return
	}
	if !charLenBetween(meta.Name, 1, 512) {
		writeError(w, http.StatusBadRequest, "INVALID_FILE_NAME")
		return
	}
	selection, err := s.Store.UpsertSelection(r.Context(), project.ID, codeID, *raw.DriveFileID, meta.Name, raw.Liked, rating, raw.Rating != nil, r.URL.Query().Get("path"), project.FolderVersion)
	if err != nil {
		writeStoreError(w, "upsertSelection", err)
		return
	}
	writeJSON(w, http.StatusOK, selection)
}

func (s *Server) handleSubmitSelections(w http.ResponseWriter, r *http.Request) {
	p, codeID := s.resolveGuest(w, r)
	if p == nil {
		return
	}
	var body struct {
		CodeID        string `json:"codeId"`
		FolderVersion int    `json:"folderVersion"`
	}
	if decodeJSON(r, &body, false) != nil || body.CodeID != codeID {
		writeError(w, 409, "GUEST_CHANGED")
		return
	}
	c, err := s.Store.ChangeSubmission(r.Context(), p.ID, codeID, body.FolderVersion, true)
	if err != nil {
		writeStoreError(w, "submit", err)
		return
	}
	writeJSON(w, 200, guestPolicy(p, c))
}
func (s *Server) handleReopenSelections(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	id := r.PathValue("codeId")
	if !isUUID(id) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	c, err := s.Store.ChangeSubmission(r.Context(), p.ID, id, p.FolderVersion, false)
	if err != nil {
		writeStoreError(w, "reopen", err)
		return
	}
	writeJSON(w, 200, c)
}
