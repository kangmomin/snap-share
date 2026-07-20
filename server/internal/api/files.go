package api

import (
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"

	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

var fileIDRe = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

// resolveDriveAPIKey 는 lib/drive-auth.ts 의 resolveDriveAuth 를 재현한다.
// 실패 시 응답을 쓰고 "" 반환.
func (s *Server) resolveDriveAPIKey(w http.ResponseWriter, project *store.Project) string {
	if project.ShareMode != "public" {
		writeErrorMsg(w, http.StatusGone, "LEGACY_TOKEN_MODE",
			"이 프로젝트는 더 이상 지원되지 않는 모드입니다. 프로젝트 설정에서 폴더 URL 을 다시 입력해 공개 폴더 모드로 전환해주세요.")
		return ""
	}
	if s.Cfg.GoogleAPIKey == "" {
		writeErrorMsg(w, http.StatusInternalServerError, "CONFIG_ERROR", "GOOGLE_API_KEY 가 설정되지 않았습니다")
		return ""
	}
	return s.Cfg.GoogleAPIKey
}

func writeDriveError(w http.ResponseWriter, tag string, err error) {
	log.Printf("[%s] Drive API error: %v", tag, err)
	status, code, message := drive.MapError(err)
	writeErrorMsg(w, status, code, message)
}

func pageParams(r *http.Request) (pageSize int, pageToken string) {
	pageSize = 50
	if v := r.URL.Query().Get("pageSize"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			pageSize = n
		}
	}
	// Drive files.list 의 최대 pageSize 는 1000 — 초과하면 Drive 가 400 을 주고
	// 우리 쪽에서 500 UNKNOWN 으로 새어 나가므로 상한을 건다.
	if pageSize > 1000 {
		pageSize = 1000
	}
	return pageSize, r.URL.Query().Get("pageToken")
}

// serveFileList 는 files 목록 응답 공통 처리다.
func (s *Server) serveFileList(w http.ResponseWriter, r *http.Request, project *store.Project, tag string) {
	apiKey := s.resolveDriveAPIKey(w, project)
	if apiKey == "" {
		return
	}
	pageSize, pageToken := pageParams(r)
	result, err := drive.ListImages(r.Context(), apiKey, project.FolderID, pageSize, pageToken)
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// serveFileRaw 는 Drive 파일 프록시 스트리밍 공통 처리다.
func (s *Server) serveFileRaw(w http.ResponseWriter, r *http.Request, project *store.Project, fileID, tag string) {
	apiKey := s.resolveDriveAPIKey(w, project)
	if apiKey == "" {
		return
	}

	meta, err := drive.GetFileMeta(r.Context(), apiKey, fileID)
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	// 요청한 파일이 이 프로젝트의 폴더 직속인지 검증한다 — 없으면 다른 폴더의 임의
	// Drive 파일을 프록시로 노출하게 된다. parents 가 조회된 경우에만 강제한다.
	// Drive 가 API key(익명) 접근에서 parents 를 생략하는 폴더 구성이 있어(링크공유),
	// 비어 있으면 다운로드를 막지 않는다(크로스폴더 프록시엔 랜덤 파일 ID 선지식이
	// 필요해 실질 위험이 낮고, 전면 차단은 정상 다운로드까지 깨뜨린다).
	if len(meta.Parents) > 0 && !slices.Contains(meta.Parents, project.FolderID) {
		writeErrorMsg(w, http.StatusNotFound, "NOT_FOUND", "파일을 찾을 수 없습니다")
		return
	}
	if len(meta.Parents) == 0 {
		log.Printf("[%s] parents not visible for file %s — allowing (folder scope unverifiable)", tag, fileID)
	}
	upstream, err := drive.OpenFileStream(r.Context(), apiKey, fileID, r.Header.Get("Range"))
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	defer upstream.Body.Close()

	w.Header().Set("Content-Type", meta.MimeType)
	w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+encodeRFC5987(meta.Name))
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("Accept-Ranges", "bytes")
	if cl := upstream.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := upstream.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	w.WriteHeader(upstream.StatusCode)
	io.Copy(w, upstream.Body)
}

// ─── owner 라우트 ────────────────────────────────────────────────────────────

func (s *Server) handleProjectFiles(w http.ResponseWriter, r *http.Request) {
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	s.serveFileList(w, r, project, "projects.files")
}

func (s *Server) handleProjectFileRaw(w http.ResponseWriter, r *http.Request) {
	fileID := r.PathValue("fileId")
	if !fileIDRe.MatchString(fileID) {
		writeError(w, http.StatusBadRequest, "Invalid fileId")
		return
	}
	project := s.requireOwnedProject(w, r)
	if project == nil {
		return
	}
	s.serveFileRaw(w, r, project, fileID, "projects.files.raw")
}

// ─── slug 라우트 (owner OR 게스트) ───────────────────────────────────────────

func (s *Server) handleSlugFiles(w http.ResponseWriter, r *http.Request) {
	project := s.requireSlugAccess(w, r)
	if project == nil {
		return
	}
	s.serveFileList(w, r, project, "s.files")
}

func (s *Server) handleSlugFileRaw(w http.ResponseWriter, r *http.Request) {
	fileID := r.PathValue("fileId")
	if !fileIDRe.MatchString(fileID) {
		writeError(w, http.StatusBadRequest, "Invalid fileId")
		return
	}
	project := s.requireSlugAccess(w, r)
	if project == nil {
		return
	}
	s.serveFileRaw(w, r, project, fileID, "s.files.raw")
}
