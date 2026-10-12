package api

import (
	"errors"
	"net/http"
	"net/url"
	"time"

	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

func (s *Server) handleFolderDiagnosis(w http.ResponseWriter, r *http.Request) {
	userID := s.requireSession(w, r)
	if userID == "" {
		return
	}
	var body struct {
		FolderURL string `json:"folderUrl"`
		ShareMode string `json:"shareMode"`
	}
	if decodeJSON(r, &body, false) != nil {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	id := extractFolderID(body.FolderURL)
	if id == "" {
		writeError(w, 400, "INVALID_FOLDER_URL")
		return
	}
	if body.ShareMode == "" {
		body.ShareMode = "public"
	}
	if body.ShareMode != "public" && body.ShareMode != "private" {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	p := &store.Project{UserID: userID, FolderID: id, ResourceKey: extractResourceKey(body.FolderURL), ShareMode: body.ShareMode}
	r, key, ok := s.resolveDrive(w, r, p)
	if !ok {
		return
	}
	meta, err := drive.GetFileMeta(r.Context(), key, id, drive.ResourceKey(id, p.ResourceKey))
	if err != nil {
		writeDriveError(w, "diagnosis", err)
		return
	}
	if meta.Trashed || meta.MimeType != drive.FolderMime {
		writeErrorMsg(w, 400, "NOT_A_FOLDER", "삭제되지 않은 폴더 링크를 입력해 주세요")
		return
	}
	page, err := drive.ListImages(r.Context(), key, id, 50, "", drive.ResourceKey(id, p.ResourceKey))
	if err != nil {
		writeDriveError(w, "diagnosis.list", err)
		return
	}
	previews := 0
	for _, item := range page.Images {
		if item.ThumbnailURL != "" {
			previews++
		}
	}
	writeJSON(w, 200, map[string]any{"folderId": id, "name": meta.Name, "shareMode": p.ShareMode, "mediaCount": len(page.Images), "previewCount": previews, "folderCount": len(page.Folders), "hasMore": page.NextPageToken != nil, "checkedAt": time.Now()})
}

func (s *Server) handleResolveProjectFiles(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "viewer")
	if p == nil {
		return
	}
	var body struct {
		Files []struct {
			ID   string `json:"id"`
			Path string `json:"path"`
			Name string `json:"name"`
		} `json:"files"`
	}
	if decodeJSON(r, &body, false) != nil || len(body.Files) > 50 {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	r, key, ok := s.resolveDrive(w, r, p)
	if !ok {
		return
	}
	// Explicit batches keep Drive sync bounded and cancellable. Never delete historical evaluations.
	type resolved struct {
		ID     string       `json:"id"`
		Status string       `json:"status"`
		Image  *drive.Image `json:"image,omitempty"`
	}
	out := []resolved{}
	for _, item := range body.Files {
		query := url.Values{"path": {item.Path}}
		copyURL := *r.URL
		copyURL.RawQuery = query.Encode()
		req := r.Clone(r.Context())
		req.URL = &copyURL
		meta, err := s.projectImage(req, p, key, item.ID)
		if err != nil {
			status := "error"
			var se *drive.StatusError
			if errors.As(err, &se) {
				if se.Code == 404 {
					status = "missing_or_moved"
				} else if se.Code == 403 {
					status = "forbidden"
				}
			}
			out = append(out, resolved{ID: item.ID, Status: status})
			continue
		}
		status := "current"
		if meta.Name != item.Name {
			status = "renamed"
		}
		base := "/api/projects/" + p.ID + "/files/" + url.PathEscape(item.ID)
		image := &drive.Image{ID: item.ID, Name: meta.Name, MimeType: meta.MimeType, FolderPath: item.Path, Size: meta.Size, CapturedAt: meta.CapturedAt, ModifiedTime: meta.ModifiedTime, ThumbnailURL: drive.ResizeThumbnail(meta.ThumbnailLink, 400), FullURL: drive.ResizeThumbnail(meta.ThumbnailLink, 1600), RawURL: base + "/raw?" + query.Encode(), PreviewURL: base + "/preview?" + query.Encode()}
		if p.ShareMode == "private" && meta.ThumbnailLink != "" {
			image.ThumbnailURL = base + "/thumbnail?" + query.Encode() + "&size=400"
			image.FullURL = base + "/thumbnail?" + query.Encode() + "&size=1600"
		}
		out = append(out, resolved{ID: item.ID, Status: status, Image: image})
	}
	writeJSON(w, 200, map[string]any{"files": out, "checkedAt": time.Now()})
}

func (s *Server) handleDuplicateProject(w http.ResponseWriter, r *http.Request) {
	p := s.requireProjectRole(w, r, "owner")
	if p == nil {
		return
	}
	slug, err := generateUniqueID(r.Context(), 12, s.Store.SlugExists, "slug")
	if err != nil {
		internalError(w, "duplicate.slug", err)
		return
	}
	title := []rune(p.Title)
	if len(title) > 115 {
		title = title[:115]
	}
	copy, err := s.Store.CreateProjectMode(r.Context(), p.UserID, string(title)+" (복제)", p.FolderID, p.Purpose, slug, p.ResourceKey, p.ShareMode, p.Permissions())
	if err != nil {
		internalError(w, "duplicate", err)
		return
	}
	if err := s.Store.CopyVersions(r.Context(), p.ID, copy.ID); err != nil {
		internalError(w, "duplicate.versions", err)
		return
	}
	copy.PrimaryVersionName = p.PrimaryVersionName
	writeJSON(w, 201, copy)
}
