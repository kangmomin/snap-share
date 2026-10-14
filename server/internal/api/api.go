package api

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"time"

	"snapshare/server/internal/auth"
	"snapshare/server/internal/config"
	"snapshare/server/internal/store"
)

type Server struct {
	Cfg   *config.Config
	Store *store.Store
}

// API 요청 본문 상한 — JSON 페이로드는 전부 소형이므로 1MB 로 제한해
// 대용량 본문으로 인한 메모리 고갈을 차단한다.
const maxBodyBytes = 1 << 20

// Register 는 모든 /api/* 라우트를 mux 에 등록한다.
func (s *Server) Register(mux *http.ServeMux) {
	handle := func(pattern string, h http.HandlerFunc) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
					writeError(w, 403, "Forbidden")
					return
				}
				if origin := r.Header.Get("Origin"); origin != "" {
					u, err := url.Parse(origin)
					if err != nil || (u.Scheme != "https" && u.Scheme != "http") || (u.Host != r.Host && origin != s.Cfg.PublicBaseURL) {
						writeError(w, 403, "Forbidden")
						return
					}
				}
			}
			if !strings.HasSuffix(pattern, "/raw") && !strings.HasSuffix(pattern, "/preview") {
				ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
				defer cancel()
				r = r.WithContext(ctx)
			}
			if r.Body != nil {
				r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
			}
			user, err := s.checkedCurrentUser(w, r)
			if err != nil {
				writeError(w, http.StatusServiceUnavailable, "SESSION_UNAVAILABLE")
				return
			}
			r = r.WithContext(context.WithValue(r.Context(), sessionContextKey{}, sessionContext{user}))
			h(w, r)
		})
	}

	// 인증
	handle("GET /api/me", s.handleMe)
	handle("GET /api/auth/google/start", s.handleAuthStart)
	handle("GET /api/auth/callback/google", s.handleAuthCallback)
	handle("POST /api/auth/signout", s.handleSignout)

	handle("GET /api/account/sessions", s.handleSessions)
	handle("GET /api/account/drive", s.handleDriveConnection)
	handle("DELETE /api/account/drive", s.handleDriveConnection)
	handle("DELETE /api/account/sessions/{sessionId}", s.handleRevokeSessions)
	handle("GET /api/account/export", s.handleAccountExport)
	handle("DELETE /api/account", s.handleDeleteAccount)
	handle("GET /api/account/notifications", s.handleNotifications)
	handle("PATCH /api/account/notifications", s.handleNotifications)
	handle("GET /api/projects/{projectId}/members", s.handleMembers)
	handle("POST /api/projects/{projectId}/members", s.handleMembers)
	handle("DELETE /api/projects/{projectId}/members/{userId}", s.handleRemoveMember)
	handle("PUT /api/projects/{projectId}/favorite", s.handleFavorite)
	handle("GET /api/projects/{projectId}/events", s.handleProjectEvents)
	handle("GET /api/s/{slug}/events", s.handleGuestEvents)

	// 프로젝트 (owner)
	handle("GET /api/projects", s.handleListProjects)
	handle("POST /api/projects", s.handleCreateProject)
	handle("POST /api/drive/diagnose", s.handleFolderDiagnosis)
	handle("POST /api/projects/{projectId}/files/resolve", s.handleResolveProjectFiles)
	handle("POST /api/projects/{projectId}/duplicate", s.handleDuplicateProject)
	handle("GET /api/projects/{projectId}", s.handleGetProject)
	handle("PATCH /api/projects/{projectId}", s.handleUpdateProject)
	handle("DELETE /api/projects/{projectId}", s.handleDeleteProject)

	// 공유 코드 (owner)
	handle("GET /api/projects/{projectId}/codes", s.handleListCodes)
	handle("POST /api/projects/{projectId}/codes", s.handleIssueCode)
	handle("POST /api/projects/{projectId}/codes/batch", s.handleBatchCodes)
	handle("POST /api/projects/{projectId}/codes/revoke", s.handleBatchRevokeCodes)
	handle("PATCH /api/projects/{projectId}/codes/{codeId}", s.handleUpdateCode)
	handle("DELETE /api/projects/{projectId}/codes/{codeId}", s.handleRevokeCode)

	// Drive 파일 (owner)
	handle("GET /api/projects/{projectId}/files", s.handleProjectFiles)
	handle("GET /api/projects/{projectId}/files/{fileId}/raw", s.handleProjectFileRaw)
	handle("GET /api/projects/{projectId}/files/{fileId}/preview", s.handleProjectFileRaw)
	handle("GET /api/projects/{projectId}/files/{fileId}/thumbnail", s.handleProjectThumbnail)
	handle("GET /api/projects/{projectId}/selections", s.handleProjectSelections)
	handle("POST /api/projects/{projectId}/downloads", s.handleDownloadSession)
	handle("PATCH /api/projects/{projectId}/downloads/{downloadId}", s.handleDownloadSession)
	handle("DELETE /api/projects/{projectId}/downloads/{downloadId}", s.handleDownloadSession)

	// 게스트 (slug)
	handle("GET /api/s/{slug}", s.handleSlugMeta)
	handle("POST /api/s/{slug}/verify", s.handleVerifyCode)
	handle("GET /api/s/{slug}/files", s.handleSlugFiles)
	handle("GET /api/s/{slug}/files/{fileId}/raw", s.handleSlugFileRaw)
	handle("GET /api/s/{slug}/files/{fileId}/preview", s.handleSlugFileRaw)
	handle("GET /api/s/{slug}/files/{fileId}/thumbnail", s.handleSlugThumbnail)
	handle("GET /api/s/{slug}/selections", s.handleGuestSelectionsGet)
	handle("POST /api/s/{slug}/selections", s.handleGuestSelectionsPost)
	handle("POST /api/s/{slug}/submit", s.handleSubmitSelections)
	handle("POST /api/s/{slug}/downloads", s.handleDownloadSession)
	handle("PATCH /api/s/{slug}/downloads/{downloadId}", s.handleDownloadSession)
	handle("DELETE /api/s/{slug}/downloads/{downloadId}", s.handleDownloadSession)
	handle("POST /api/projects/{projectId}/codes/{codeId}/reopen", s.handleReopenSelections)

	// 버전 (셀렉 / n차 보정)
	handle("GET /api/projects/{projectId}/versions", s.handleListVersions)
	handle("GET /api/projects/{projectId}/subfolders", s.handleListSubfolders)
	handle("POST /api/projects/{projectId}/versions", s.handleCreateVersion)
	handle("PATCH /api/projects/{projectId}/versions/{versionId}", s.handleUpdateVersion)
	handle("DELETE /api/projects/{projectId}/versions/{versionId}", s.handleDeleteVersion)
}

// 발급 후 이만큼 지난 세션은 요청 처리 시 새 쿠키로 갱신한다
// (기존 next-auth 의 rolling session 재현 — 활동 중인 소유자는 로그아웃되지 않음).
const sessionRefreshAfter = 24 * time.Hour

// currentUser 는 세션을 검증하고, 오래된 토큰이면 슬라이딩 갱신한다. 미인증이면 nil.
type sessionContextKey struct{}
type sessionContext struct{ user *auth.SessionUser }

func (s *Server) currentUser(_ http.ResponseWriter, r *http.Request) *auth.SessionUser {
	session, _ := r.Context().Value(sessionContextKey{}).(sessionContext)
	return session.user
}

func (s *Server) checkedCurrentUser(w http.ResponseWriter, r *http.Request) (*auth.SessionUser, error) {
	u := auth.UserFromRequest(r, s.Cfg.AuthSecret)
	if u == nil {
		return nil, nil
	}
	// Legacy owner JWTs must sign in once to obtain a revocable device session.
	if !isUUID(u.SessionID) {
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	valid, err := s.Store.CheckSession(ctx, u.ID, u.SessionID)
	if err != nil || !valid {
		return nil, err
	}
	if time.Since(u.IssuedAt) > sessionRefreshAfter {
		if token, err := auth.IssueSessionToken(s.Cfg.AuthSecret, *u); err == nil {
			auth.SetSessionCookie(w, token, s.Cfg.SecureCookies)
		}
	}
	return u, nil
}

// requireSession 은 세션을 검증해 userId 를 반환한다. 실패 시 401 을 쓰고 "" 반환.
func (s *Server) requireSession(w http.ResponseWriter, r *http.Request) string {
	u := s.currentUser(w, r)
	if u == nil {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return ""
	}
	return u.ID
}

// sessionUserID 는 401 을 쓰지 않고 세션 userId 만 조회한다 (미인증이면 "").
func (s *Server) sessionUserID(w http.ResponseWriter, r *http.Request) string {
	u := s.currentUser(w, r)
	if u == nil {
		return ""
	}
	return u.ID
}
