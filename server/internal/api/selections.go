package api

import (
	"encoding/json"
	"net/http"

	"snapshare/server/internal/auth"
	"snapshare/server/internal/store"
)

// ─── owner: 셀렉 결과 ────────────────────────────────────────────────────────

// selectionRawRow 는 셀렉 결과 화면(SelectionResultsView)이 클라이언트에서
// 집계하는 raw 행이다 — 기존엔 서버 컴포넌트가 DB 를 직접 조회해 내려주던 데이터.
type selectionRawRow struct {
	DriveFileID string  `json:"driveFileId"`
	FileName    string  `json:"fileName"`
	Liked       bool    `json:"liked"`
	Rating      *int    `json:"rating"`
	UpdatedAt   string  `json:"updatedAt"`
	CodeMemo    *string `json:"codeMemo"`
	CodeLabel   string  `json:"codeLabel"`
}

func (s *Server) handleProjectSelections(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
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
			DriveFileID: row.DriveFileID,
			FileName:    row.FileName,
			Liked:       row.Liked,
			Rating:      row.Rating,
			UpdatedAt:   row.UpdatedAt.UTC().Format("2006-01-02T15:04:05.000Z"),
			CodeMemo:    row.CodeMemo,
			CodeLabel:   row.CodeLabel,
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{"rows": rawRows})
}

// ─── 게스트: 평가 조회/저장 ──────────────────────────────────────────────────

// resolveGuest 는 기존 /api/s/[slug]/selections 의 게스트 전용 가드를 재현한다.
// 실패 시 응답을 쓰고 codeID="" 반환.
func (s *Server) resolveGuest(w http.ResponseWriter, r *http.Request) (project *store.Project, codeID string) {
	p := s.loadProjectBySlug(w, r)
	if p == nil {
		return nil, ""
	}
	if p.Purpose != "select" {
		writeErrorMsg(w, http.StatusBadRequest, "NOT_SELECT_PROJECT", "셀렉용 프로젝트가 아닙니다.")
		return nil, ""
	}
	if s.sessionUserID(w, r) == p.UserID {
		writeErrorMsg(w, http.StatusForbidden, "OWNER_FORBIDDEN", "관리자는 평가할 수 없습니다. 게스트 코드로 접속하세요.")
		return nil, ""
	}
	id, ok := auth.GuestCodeID(r, s.Cfg.AuthSecret, p.ID)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return nil, ""
	}
	return p, id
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
	writeJSON(w, http.StatusOK, map[string]any{"selections": selections})
}

func (s *Server) handleGuestSelectionsPost(w http.ResponseWriter, r *http.Request) {
	project, codeID := s.resolveGuest(w, r)
	if project == nil {
		return
	}

	// rating 은 필수 키이면서 null 허용 (zod .nullable()) — RawMessage 로 구분
	var raw struct {
		DriveFileID *string         `json:"driveFileId"`
		FileName    *string         `json:"fileName"`
		Liked       *bool           `json:"liked"`
		Rating      json.RawMessage `json:"rating"`
	}
	if err := json.NewDecoder(r.Body).Decode(&raw); err != nil {
		writeError(w, http.StatusBadRequest, "BAD_REQUEST")
		return
	}

	// 길이는 문자 수 기준 (기존 zod .max() 및 varchar(n) 과 동일) — byte 길이로 재면
	// 한글 등 멀티바이트 파일명이 부당하게 거부된다
	valid := raw.DriveFileID != nil && charLenBetween(*raw.DriveFileID, 1, 255) &&
		raw.FileName != nil && charLenBetween(*raw.FileName, 1, 512) &&
		raw.Liked != nil && raw.Rating != nil
	var rating *int
	if valid && string(raw.Rating) != "null" {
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

	selection, err := s.Store.UpsertSelection(r.Context(), project.ID, codeID, *raw.DriveFileID, *raw.FileName, *raw.Liked, rating)
	if err != nil {
		internalError(w, "upsertSelection", err)
		return
	}
	writeJSON(w, http.StatusOK, selection)
}
