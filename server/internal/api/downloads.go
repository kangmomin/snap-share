package api

import (
	"context"
	"errors"
	"io"
	"net/http"
	"sync/atomic"
	"time"

	"snapshare/server/internal/store"
)

func (s *Server) downloadActor(w http.ResponseWriter, r *http.Request) (*store.Project, store.DownloadActor) {
	if r.PathValue("projectId") != "" {
		p := s.requireProjectRole(w, r, "editor")
		return p, store.DownloadActor{UserID: s.sessionUserID(w, r)}
	}
	p := s.requireSlugAccess(w, r)
	if p == nil {
		return nil, store.DownloadActor{}
	}
	if userID := s.sessionUserID(w, r); userID == p.UserID {
		return p, store.DownloadActor{UserID: userID}
	}
	c, ok := s.activeGuest(w, r, p.ID)
	if !ok {
		return nil, store.DownloadActor{}
	}
	if c == nil {
		writeError(w, 401, "Unauthorized")
		return nil, store.DownloadActor{}
	}
	return p, store.DownloadActor{CodeID: c.ID}
}

func (s *Server) handleDownloadSession(w http.ResponseWriter, r *http.Request) {
	p, actor := s.downloadActor(w, r)
	if p == nil {
		return
	}
	if r.Method == http.MethodPost {
		job, err := s.Store.BeginDownload(r.Context(), p.ID, actor, "session", "")
		if err != nil {
			writeStoreError(w, "download.begin", err)
			return
		}
		writeJSON(w, 201, job)
		return
	}
	id := r.PathValue("downloadId")
	if !isUUID(id) {
		writeError(w, 400, "BAD_REQUEST")
		return
	}
	if r.Method == http.MethodDelete {
		if err := s.Store.EndDownload(r.Context(), p.ID, id, actor); err != nil {
			internalError(w, "download.end", err)
			return
		}
		w.WriteHeader(204)
		return
	}
	job, err := s.Store.RenewDownload(r.Context(), p.ID, id, actor)
	if err != nil {
		writeStoreError(w, "download.check", err)
		return
	}
	writeJSON(w, 200, job)
}

type downloadLeaseKey struct{}

// Track direct raw/preview requests as well as streams belonging to a browser ZIP.
func (s *Server) trackDownloadStream(w http.ResponseWriter, r *http.Request, projectID string, actor store.DownloadActor) (*http.Request, func(), bool) {
	if r.Method == http.MethodHead {
		return r, func() {}, true
	}
	parent := r.Header.Get("X-Download-Id")
	if parent != "" && !isUUID(parent) {
		writeError(w, 400, "BAD_REQUEST")
		return r, nil, false
	}
	beginCtx, cancelBegin := context.WithTimeout(r.Context(), 30*time.Second)
	job, err := s.Store.BeginDownload(beginCtx, projectID, actor, "stream", parent)
	cancelBegin()
	if err != nil {
		writeStoreError(w, "download.stream", err)
		return r, nil, false
	}
	ctx, cancel := context.WithCancel(r.Context())
	var lease atomic.Int64
	lease.Store(job.ExpiresAt.UnixNano())
	controller := http.NewResponseController(w)
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		ticker := time.NewTicker(500 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				_ = controller.SetWriteDeadline(time.Now())
				return
			case <-ticker.C:
				checkCtx, cancelCheck := context.WithTimeout(ctx, 2*time.Second)
				expires, err := s.Store.CheckDownloadStream(checkCtx, job.ID)
				cancelCheck()
				if err != nil {
					cancel()
					_ = controller.SetWriteDeadline(time.Now())
					return
				}
				lease.Store(expires.UnixNano())
			}
		}
	}()
	finish := func() {
		cancel()
		<-stopped
		_ = controller.SetWriteDeadline(time.Time{})
		cleanupCtx, cancelCleanup := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelCleanup()
		_ = s.Store.EndDownload(cleanupCtx, projectID, job.ID, actor)
	}
	return r.WithContext(context.WithValue(ctx, downloadLeaseKey{}, &lease)), finish, true
}

type downloadWriter struct {
	io.Writer
	controller *http.ResponseController
	ctx        context.Context
}

func (w downloadWriter) Write(body []byte) (int, error) {
	deadline := time.Now().Add(30 * time.Second)
	if lease, ok := w.ctx.Value(downloadLeaseKey{}).(*atomic.Int64); ok {
		deadline = time.Unix(0, lease.Load())
	}
	if err := w.controller.SetWriteDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return 0, err
	}
	// Check after setting the deadline: cancellation must never be overwritten by
	// a new idle deadline followed by a blocked write.
	if err := w.ctx.Err(); err != nil {
		return 0, err
	}
	if lease, ok := w.ctx.Value(downloadLeaseKey{}).(*atomic.Int64); ok && time.Now().UnixNano() >= lease.Load() {
		return 0, context.DeadlineExceeded
	}
	return w.Writer.Write(body)
}
