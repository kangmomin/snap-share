package api

import (
	"net/http"
	"slices"
	"strings"

	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

// 프로젝트 폴더가 기본 버전("셀렉" 등)이고, 추가 버전(1차 보정 …)은 각자의 Drive 폴더를 가진다.
// 파일 요청의 ?version=<id> 는 Drive 루트만 바꿔 끼우므로 권한 검사와 프록시 로직은 그대로 재사용된다.

type versionsResponse struct {
	PrimaryName string                 `json:"primaryName"`
	Versions    []store.ProjectVersion `json:"versions"`
}

func (s *Server) handleListVersions(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "viewer")
	if p == nil {
		return
	}
	versions, err := s.Store.ListVersions(r.Context(), p.ID)
	if err != nil {
		internalError(w, "listVersions", err)
		return
	}
	writeJSON(w, 200, versionsResponse{PrimaryName: p.PrimaryVersionName, Versions: versions})
}

func validVersionName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	return name, charLenBetween(name, 1, 40)
}

func (s *Server) handleCreateVersion(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	var body struct {
		Name          string `json:"name"`
		Source        string `json:"source"`
		FolderURL     string `json:"folderUrl"`
		FolderID      string `json:"folderId"`
		Published     *bool  `json:"published"`
		AllowDownload *bool  `json:"allowDownload"`
	}
	if decodeJSON(r, &body, false) != nil {
		writeErrorMsg(w, 400, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
	}
	name, ok := validVersionName(body.Name)
	if !ok {
		writeErrorMsg(w, 400, "BAD_REQUEST", "버전 이름은 1~40자여야 합니다")
		return
	}
	in := store.CreateVersionInput{Name: name, Source: body.Source, Published: true, AllowDownload: true}
	if body.Published != nil {
		in.Published = *body.Published
	}
	if body.AllowDownload != nil {
		in.AllowDownload = *body.AllowDownload
	}
	switch body.Source {
	case "link":
		in.FolderID = extractFolderID(body.FolderURL)
		in.ResourceKey = extractResourceKey(body.FolderURL)
		if in.FolderID == "" {
			writeErrorMsg(w, 400, "VALIDATION", "올바른 Google Drive 폴더 URL 을 입력해 주세요.")
			return
		}
		if verr := s.verifyDriveAccess(r.Context(), in.FolderID, in.ResourceKey, p.UserID, p.ShareMode); verr != nil {
			writeErrorMsg(w, verr.Status, "VALIDATION", verr.Message)
			return
		}
	case "subfolder":
		// 루트 폴더의 직속 하위 폴더만 허용한다 — 다른 폴더 ID 를 끼워 넣어 공유 범위를 넓히지 못하게.
		dr, key, ok := s.resolveDrive(w, r, p)
		if !ok {
			return
		}
		meta, err := s.fileInFolder(dr, p, key, body.FolderID, true)
		if err != nil {
			writeDriveError(w, "versions.subfolder", err)
			return
		}
		in.FolderID = body.FolderID
		in.ResourceKey = meta.ResourceKey
	default:
		writeErrorMsg(w, 400, "BAD_REQUEST", "폴더 링크 또는 하위 폴더를 선택해 주세요")
		return
	}
	v, err := s.Store.CreateVersion(r.Context(), p.ID, in)
	if err != nil {
		writeStoreError(w, "createVersion", err)
		return
	}
	writeJSON(w, 201, v)
}

func (s *Server) handleUpdateVersion(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	var body struct {
		Name          *string `json:"name"`
		Published     *bool   `json:"published"`
		AllowDownload *bool   `json:"allowDownload"`
		Position      *int    `json:"position"`
	}
	if decodeJSON(r, &body, false) != nil {
		writeErrorMsg(w, 400, "BAD_REQUEST", "요청 본문이 올바르지 않습니다")
		return
	}
	if body.Name != nil {
		name, ok := validVersionName(*body.Name)
		if !ok {
			writeErrorMsg(w, 400, "BAD_REQUEST", "버전 이름은 1~40자여야 합니다")
			return
		}
		body.Name = &name
	}
	id := r.PathValue("versionId")
	if id == "primary" {
		if body.Name == nil || body.Published != nil || body.AllowDownload != nil || body.Position != nil {
			writeErrorMsg(w, 400, "BAD_REQUEST", "기본 버전은 이름만 바꿀 수 있습니다")
			return
		}
		if err := s.Store.RenamePrimaryVersion(r.Context(), p.ID, *body.Name); err != nil {
			internalError(w, "renamePrimaryVersion", err)
			return
		}
		writeJSON(w, 200, map[string]string{"primaryName": *body.Name})
		return
	}
	if !isUUID(id) || (body.Position != nil && (*body.Position < 0 || *body.Position > 1000)) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	v, err := s.Store.UpdateVersion(r.Context(), p.ID, id, store.UpdateVersionInput{Name: body.Name, Published: body.Published, AllowDownload: body.AllowDownload, Position: body.Position})
	if err != nil {
		internalError(w, "updateVersion", err)
		return
	}
	if v == nil {
		writeError(w, 404, "Not Found")
		return
	}
	writeJSON(w, 200, v)
}

func (s *Server) handleDeleteVersion(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	id := r.PathValue("versionId")
	if !isUUID(id) {
		writeError(w, 404, "Not Found")
		return
	}
	deleted, err := s.Store.DeleteVersion(r.Context(), p.ID, id)
	if err != nil {
		internalError(w, "deleteVersion", err)
		return
	}
	if !deleted {
		writeError(w, 404, "Not Found")
		return
	}
	w.WriteHeader(204)
}

// handleListSubfolders 는 버전으로 연결할 수 있는 루트 폴더의 직속 하위 폴더 목록이다.
// 갤러리 파일 목록은 하위 폴더를 내려주지 않으므로 버전 추가 화면은 이 목록을 쓴다.
func (s *Server) handleListSubfolders(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "editor")
	if p == nil {
		return
	}
	r, key, ok := s.resolveDrive(w, r, p)
	if !ok {
		return
	}
	type folder struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	out := []folder{}
	token := ""
	for range 10 {
		page, err := drive.ListImages(r.Context(), key, p.FolderID, 1000, token, drive.ResourceKey(p.FolderID, p.ResourceKey))
		if err != nil {
			writeDriveError(w, "versions.subfolders", err)
			return
		}
		for _, f := range page.Folders {
			out = append(out, folder{ID: f.ID, Name: f.Name})
		}
		if page.NextPageToken == nil || *page.NextPageToken == token {
			break
		}
		token = *page.NextPageToken
	}
	writeJSON(w, 200, map[string]any{"folders": out})
}

// codeVersions 는 공유 코드의 접근 버전 목록을 검증하고 중복을 없앤다.
// nil(JSON null 또는 생략)은 공개된 모든 버전이고, 이 프로젝트에 없는 버전 ID 는 거부한다.
func (s *Server) codeVersions(w http.ResponseWriter, r *http.Request, projectID string, ids []string) ([]string, bool) {
	if ids == nil {
		return nil, true
	}
	if len(ids) == 0 || len(ids) > store.MaxProjectVersions+1 {
		writeErrorMsg(w, 400, "BAD_REQUEST", "접근할 버전을 하나 이상 선택해 주세요")
		return nil, false
	}
	versions, err := s.Store.ListVersions(r.Context(), projectID)
	if err != nil {
		internalError(w, "codeVersions", err)
		return nil, false
	}
	known := map[string]bool{store.PrimaryVersionID: true}
	for _, v := range versions {
		known[v.ID] = true
	}
	out := []string{}
	for _, id := range ids {
		if !known[id] {
			writeErrorMsg(w, 400, "BAD_REQUEST", "프로젝트에 없는 버전입니다")
			return nil, false
		}
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out, true
}

// withVersion 은 ?version= 으로 지정한 버전의 폴더를 Drive 루트로 하는 프로젝트 사본을 돌려준다.
// 버전을 지정하지 않으면 기본 버전 (p, nil). code 가 있으면(게스트) 공개되어 있고 코드에 허용된
// 버전만 볼 수 있다. 실패 시 응답을 쓰고 ok=false.
func (s *Server) withVersion(w http.ResponseWriter, r *http.Request, p *store.Project, code *store.ShareCode) (*store.Project, *store.ProjectVersion, bool) {
	id := r.URL.Query().Get("version")
	if id == "" {
		if code != nil && !code.CanAccessVersion("") {
			writeError(w, 404, "Not Found")
			return nil, nil, false
		}
		return p, nil, true
	}
	if !isUUID(id) {
		writeError(w, 404, "Not Found")
		return nil, nil, false
	}
	v, err := s.Store.GetVersion(r.Context(), p.ID, id)
	if err != nil {
		internalError(w, "getVersion", err)
		return nil, nil, false
	}
	if v == nil || (code != nil && (!v.Published || !code.CanAccessVersion(v.ID))) {
		writeError(w, 404, "Not Found")
		return nil, nil, false
	}
	copy := *p
	copy.FolderID = v.FolderID
	copy.ResourceKey = v.ResourceKey
	return &copy, v, true
}

// guestVersions 는 게스트 메타 응답용 버전 목록이다 (폴더 ID 등 내부 정보 제외).
func guestVersions(p *store.Project, versions []store.ProjectVersion, isOwner bool, code *store.ShareCode) []map[string]any {
	out := []map[string]any{}
	download := isOwner || p.GuestPermissions(code).AllowDownload
	for _, v := range versions {
		if !isOwner && (!v.Published || code == nil || !code.CanAccessVersion(v.ID)) {
			continue
		}
		out = append(out, map[string]any{"id": v.ID, "name": v.Name, "published": v.Published, "allowDownload": download && v.AllowDownload})
	}
	return out
}
