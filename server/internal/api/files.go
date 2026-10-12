package api

import (
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

var fileIDRe = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

// Resolve credentials only after project authorization; private requests use the owner's connection.
func (s *Server) resolveDrive(w http.ResponseWriter, r *http.Request, p *store.Project) (*http.Request, string, bool) {
	if p.ShareMode == "private" {
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		token, err := s.privateDriveAccess(ctx, p.UserID)
		cancel()
		if err != nil {
			writeErrorMsg(w, 409, "DRIVE_RECONNECT_REQUIRED", "프로젝트 소유자가 비공개 Drive 연결을 확인해야 합니다")
			return r, "", false
		}
		return r.WithContext(drive.WithAccessToken(r.Context(), token)), "", true
	}
	if p.ShareMode != "public" {
		writeErrorMsg(w, 410, "LEGACY_TOKEN_MODE", "프로젝트 설정에서 Drive 연결 방식을 선택해 주세요")
		return r, "", false
	}
	if s.Cfg.GoogleAPIKey == "" {
		writeError(w, 500, "CONFIG_ERROR")
		return r, "", false
	}
	return r, s.Cfg.GoogleAPIKey, true
}

func writeDriveError(w http.ResponseWriter, tag string, err error) {
	log.Printf("[%s] %s", tag, drive.SafeError(err))
	var se *drive.StatusError
	if errors.As(err, &se) {
		if se.RetryAfter != "" {
			w.Header().Set("Retry-After", se.RetryAfter)
		}
		if se.Code == 416 && se.ContentRange != "" {
			w.Header().Set("Content-Range", se.ContentRange)
		}
	}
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
	r, apiKey, ok := s.resolveDrive(w, r, project)
	if !ok {
		return
	}
	pageSize, pageToken := pageParams(r)
	folder, breadcrumbs, err := s.resolveFolderPath(r, project, apiKey)
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	result, err := drive.ListImages(r.Context(), apiKey, folder.FolderID, pageSize, pageToken, drive.ResourceKey(folder.FolderID, folder.ResourceKey))
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	result.Breadcrumbs = breadcrumbs
	base := strings.TrimSuffix(r.URL.Path, "/")
	query := url.Values{"path": {r.URL.Query().Get("path")}}
	if version := r.URL.Query().Get("version"); version != "" {
		query.Set("version", version)
	}
	for i := range result.Images {
		item := &result.Images[i]
		item.FolderPath = r.URL.Query().Get("path")
		item.RawURL = base + "/" + url.PathEscape(item.ID) + "/raw?" + query.Encode()
		item.PreviewURL = base + "/" + url.PathEscape(item.ID) + "/preview?" + query.Encode()
		if project.ShareMode == "private" && item.ThumbnailURL != "" {
			item.ThumbnailURL = base + "/" + url.PathEscape(item.ID) + "/thumbnail?" + query.Encode() + "&size=400"
			item.FullURL = base + "/" + url.PathEscape(item.ID) + "/thumbnail?" + query.Encode() + "&size=1600"
		}
	}
	writeJSON(w, http.StatusOK, result)
}

// serveFileRaw 는 Drive 파일 프록시 스트리밍 공통 처리다.
func (s *Server) serveFileRaw(w http.ResponseWriter, r *http.Request, project *store.Project, fileID, tag string) {
	r, apiKey, ok := s.resolveDrive(w, r, project)
	if !ok {
		return
	}

	metaCtx, cancelMeta := context.WithTimeout(r.Context(), 30*time.Second)
	folder, _, err := s.resolveFolderPath(r.WithContext(metaCtx), project, apiKey)
	var meta *drive.FileMeta
	if err == nil {
		meta, err = s.fileInFolder(r.WithContext(metaCtx), folder, apiKey, fileID, false)
	}
	cancelMeta()
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	w.Header().Set("Content-Type", meta.MimeType)
	disposition := "attachment"
	if strings.HasSuffix(r.URL.Path, "/preview") {
		disposition = "inline"
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox")
	w.Header().Set("Content-Disposition", disposition+"; filename*=UTF-8''"+encodeRFC5987(meta.Name))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Accept-Ranges", "bytes")
	if r.Method == http.MethodHead {
		if _, err := strconv.ParseUint(meta.Size, 10, 64); err == nil {
			w.Header().Set("Content-Length", meta.Size)
		}
		w.WriteHeader(http.StatusOK)
		return
	}
	upstream, err := drive.OpenFileStream(r.Context(), apiKey, fileID, r.Header.Get("Range"), drive.ResourceKey(folder.FolderID, folder.ResourceKey), drive.ResourceKey(fileID, meta.ResourceKey))
	if err != nil {
		writeDriveError(w, tag, err)
		return
	}
	defer upstream.Body.Close()

	if cl := upstream.Header.Get("Content-Length"); cl != "" {
		w.Header().Set("Content-Length", cl)
	}
	if cr := upstream.Header.Get("Content-Range"); cr != "" {
		w.Header().Set("Content-Range", cr)
	}
	w.WriteHeader(upstream.StatusCode)
	controller := http.NewResponseController(w)
	defer controller.SetWriteDeadline(time.Time{})
	if n, err := io.Copy(downloadWriter{Writer: w, controller: controller, ctx: r.Context()}, upstream.Body); err != nil {
		log.Printf("[%s] stream interrupted after %d bytes: %s", tag, n, drive.SafeError(err))
		panic(http.ErrAbortHandler)
	}
}

// ─── owner 라우트 ────────────────────────────────────────────────────────────

func (s *Server) handleProjectFiles(w http.ResponseWriter, r *http.Request) {
	project := s.requireProjectRole(w, r, "viewer")
	if project == nil {
		return
	}
	project, _, ok := s.withVersion(w, r, project, false)
	if !ok {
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
	project := s.requireProjectRole(w, r, "editor")
	if project == nil {
		return
	}
	project, _, ok := s.withVersion(w, r, project, false)
	if !ok {
		return
	}
	r, finish, ok := s.trackDownloadStream(w, r, project.ID, store.DownloadActor{UserID: s.sessionUserID(w, r)})
	if !ok {
		return
	}
	defer finish()
	s.serveFileRaw(w, r, project, fileID, "projects.files.raw")
}

// ─── slug 라우트 (owner OR 게스트) ───────────────────────────────────────────

func (s *Server) handleSlugFiles(w http.ResponseWriter, r *http.Request) {
	project := s.requireSlugAccess(w, r)
	if project == nil {
		return
	}
	project, _, ok := s.withVersion(w, r, project, s.sessionUserID(w, r) != project.UserID)
	if !ok {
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
	guest := s.sessionUserID(w, r) != project.UserID
	project, version, ok := s.withVersion(w, r, project, guest)
	if !ok {
		return
	}
	actor := store.DownloadActor{UserID: project.UserID}
	if guest {
		c, ok := s.activeGuest(w, r, project.ID)
		if !ok {
			return
		}
		if !project.GuestPermissions(c).AllowDownload || (version != nil && !version.AllowDownload) {
			writeErrorMsg(w, 403, "DOWNLOAD_DISABLED", "이 코드에는 원본 다운로드 권한이 없습니다")
			return
		}
		actor = store.DownloadActor{CodeID: c.ID}
	}
	r, finish, ok := s.trackDownloadStream(w, r, project.ID, actor)
	if !ok {
		return
	}
	defer finish()
	s.serveFileRaw(w, r, project, fileID, "s.files.raw")
}

// projectImage validates image type, deletion and direct folder membership.
// Anonymous metadata can omit parents or require a file resource key; a folder listing is authoritative then.
func (s *Server) projectImage(r *http.Request, p *store.Project, key, id string) (*drive.FileMeta, error) {
	folder, _, err := s.resolveFolderPath(r, p, key)
	if err != nil {
		return nil, err
	}
	return s.fileInFolder(r, folder, key, id, false)
}
func (s *Server) fileInFolder(r *http.Request, p *store.Project, key, id string, wantFolder bool) (*drive.FileMeta, error) {
	if !fileIDRe.MatchString(id) {
		return nil, &drive.StatusError{Code: 404}
	}
	validType := func(mime string) bool {
		if wantFolder {
			return mime == drive.FolderMime
		}
		return drive.SupportedMedia(mime)
	}
	folderKey := drive.ResourceKey(p.FolderID, p.ResourceKey)
	meta, err := drive.GetFileMeta(r.Context(), key, id, folderKey)
	var se *drive.StatusError
	if err != nil && (!errors.As(err, &se) || se.Code != 404) {
		return nil, err
	}
	if meta != nil {
		if meta.Trashed || !validType(meta.MimeType) {
			return nil, &drive.StatusError{Code: 404}
		}
		if len(meta.Parents) > 0 {
			if !slices.Contains(meta.Parents, p.FolderID) {
				return nil, &drive.StatusError{Code: 404}
			}
			return meta, nil
		}
	}
	token := ""
	seen := map[string]bool{}
	for {
		page, err := drive.ListImages(r.Context(), key, p.FolderID, 1000, token, folderKey)
		if err != nil {
			return nil, err
		}
		for _, image := range append(page.Images, page.Folders...) {
			if image.ID != id {
				continue
			}
			if meta == nil {
				meta, err = drive.GetFileMeta(r.Context(), key, id, folderKey, drive.ResourceKey(id, image.ResourceKey))
				if err != nil {
					return nil, err
				}
			}
			if meta.Trashed || !validType(meta.MimeType) || (len(meta.Parents) > 0 && !slices.Contains(meta.Parents, p.FolderID)) {
				return nil, &drive.StatusError{Code: 404}
			}
			if meta.ResourceKey == "" {
				meta.ResourceKey = image.ResourceKey
			}
			return meta, nil
		}
		if page.NextPageToken == nil {
			return nil, &drive.StatusError{Code: 404}
		}
		token = *page.NextPageToken
		if seen[token] {
			return nil, errors.New("Drive repeated page token")
		}
		seen[token] = true
	}
}

func (s *Server) resolveFolderPath(r *http.Request, p *store.Project, key string) (*store.Project, []drive.Breadcrumb, error) {
	folder := *p
	crumbs := []drive.Breadcrumb{{ID: p.FolderID, Name: p.Title, Path: ""}}
	raw := r.URL.Query().Get("path")
	if raw == "" {
		return &folder, crumbs, nil
	}
	parts := strings.Split(raw, "/")
	if len(parts) > 10 {
		return nil, nil, &drive.StatusError{Code: 400}
	}
	seen := map[string]bool{p.FolderID: true}
	for index, id := range parts {
		if seen[id] || !fileIDRe.MatchString(id) {
			return nil, nil, &drive.StatusError{Code: 400}
		}
		seen[id] = true
		meta, err := s.fileInFolder(r, &folder, key, id, true)
		if err != nil {
			return nil, nil, err
		}
		folder.FolderID = id
		folder.ResourceKey = meta.ResourceKey
		crumbs = append(crumbs, drive.Breadcrumb{ID: id, Name: meta.Name, Path: strings.Join(parts[:index+1], "/")})
	}
	return &folder, crumbs, nil
}
func (s *Server) serveThumbnail(w http.ResponseWriter, r *http.Request, p *store.Project) {
	r, key, ok := s.resolveDrive(w, r, p)
	if !ok {
		return
	}
	meta, err := s.projectImage(r, p, key, r.PathValue("fileId"))
	if err != nil {
		writeDriveError(w, "thumbnail.meta", err)
		return
	}
	size := 400
	if r.URL.Query().Get("size") == "1600" {
		size = 1600
	}
	resp, err := drive.OpenThumbnail(r.Context(), meta.ThumbnailLink, size)
	if err != nil {
		writeDriveError(w, "thumbnail", err)
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", resp.Header.Get("Content-Type"))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method == http.MethodHead {
		return
	}
	if _, err := io.Copy(w, io.LimitReader(resp.Body, 16<<20)); err != nil {
		panic(http.ErrAbortHandler)
	}
}
func (s *Server) handleProjectThumbnail(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "viewer")
	if p == nil {
		return
	}
	if p, _, ok := s.withVersion(w, r, p, false); ok {
		s.serveThumbnail(w, r, p)
	}
}
func (s *Server) handleSlugThumbnail(w http.ResponseWriter, r *http.Request) {
	p := s.requireSlugAccess(w, r)
	if p == nil {
		return
	}
	if p, _, ok := s.withVersion(w, r, p, s.sessionUserID(w, r) != p.UserID); ok {
		s.serveThumbnail(w, r, p)
	}
}
