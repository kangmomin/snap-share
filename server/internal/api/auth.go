package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"

	"snapshare/server/internal/auth"
	"snapshare/server/internal/store"
)

const stateCookieName = "snapshare_oauth_state"

// googleScopes 는 oauthConfig() 와 upsertGoogleUser() 가 공유하는 OAuth scope 목록이다.
var googleScopes = []string{"openid", "email", "profile"}

func (s *Server) oauthConfig() *oauth2.Config {
	return &oauth2.Config{
		ClientID:     s.Cfg.GoogleClientID,
		ClientSecret: s.Cfg.GoogleClientSecret,
		// 기존 next-auth 콜백과 동일 경로 — Google 콘솔의 redirect URI 를 재사용한다
		RedirectURL: s.Cfg.PublicBaseURL + "/api/auth/callback/google",
		Scopes:      googleScopes,
		Endpoint:    google.Endpoint,
	}
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	// currentUser 경유 — 슬라이딩 세션 갱신이 /api/me 만 호출하는 사용자에게도 적용되도록
	u := s.currentUser(w, r)
	if u == nil {
		writeJSON(w, http.StatusOK, map[string]any{"user": nil})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user": map[string]string{
			"id":    u.ID,
			"name":  u.Name,
			"email": u.Email,
			"image": u.Picture,
		},
	})
}

// safeRedirect 는 로그인 후 이동 경로를 사이트 내 절대경로로 제한한다.
// 백슬래시는 브라우저가 슬래시로 정규화해 //host 가 될 수 있으므로 함께 차단.
func safeRedirect(path string) string {
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") ||
		strings.Contains(path, "\\") {
		return "/dashboard"
	}
	return path
}

type oauthState struct {
	Nonce     string `json:"nonce"`
	Verifier  string `json:"verifier"`
	Redirect  string `json:"redirect"`
	Drive     bool   `json:"drive"`
	UserID    string `json:"userId"`
	SessionID string `json:"sessionId"`
	Expires   int64  `json:"expires"`
}

func (s *Server) handleAuthStart(w http.ResponseWriter, r *http.Request) {
	state := oauthState{Redirect: safeRedirect(r.URL.Query().Get("redirect")), Verifier: oauth2.GenerateVerifier(), Drive: r.URL.Query().Get("drive") == "1", Expires: time.Now().Add(10 * time.Minute).Unix()}
	cfg := s.oauthConfig()
	options := []oauth2.AuthCodeOption{oauth2.S256ChallengeOption(state.Verifier)}
	if state.Drive {
		u := s.currentUser(w, r)
		if u == nil {
			writeError(w, 401, "Unauthorized")
			return
		}
		state.UserID = u.ID
		state.SessionID = u.SessionID
		cfg.Scopes = append(cfg.Scopes, driveReadScope)
		options = append(options, oauth2.AccessTypeOffline, oauth2.SetAuthURLParam("include_granted_scopes", "true"), oauth2.SetAuthURLParam("prompt", "consent"), oauth2.SetAuthURLParam("login_hint", u.Email))
	}
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		internalError(w, "authStart", err)
		return
	}
	state.Nonce = hex.EncodeToString(buf[:])
	plain, _ := json.Marshal(state)
	sealed, err := auth.Seal(s.Cfg.AuthSecret, "oauth-state", plain)
	if err != nil {
		internalError(w, "authState", err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: stateCookieName, Value: sealed, MaxAge: 600, HttpOnly: true, Secure: s.Cfg.SecureCookies, SameSite: http.SameSiteLaxMode, Path: "/"})
	http.Redirect(w, r, cfg.AuthCodeURL(state.Nonce, options...), http.StatusFound)
}

// googleUserInfo 는 OIDC userinfo 응답이다.
type googleUserInfo struct {
	Sub           string `json:"sub"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Email         string `json:"email"`
	Picture       string `json:"picture"`
}

var userinfoClient = &http.Client{Timeout: 15 * time.Second}

func fetchGoogleUserInfo(ctx context.Context, accessToken string) (*googleUserInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		"https://openidconnect.googleapis.com/v1/userinfo", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)

	resp, err := userinfoClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		io.Copy(io.Discard, resp.Body)
		return nil, fmt.Errorf("userinfo status %d", resp.StatusCode)
	}

	var info googleUserInfo
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return nil, err
	}
	if info.Sub == "" {
		return nil, fmt.Errorf("userinfo: empty sub")
	}
	return &info, nil
}

func (s *Server) handleAuthCallback(w http.ResponseWriter, r *http.Request) {
	// state 쿠키 검증 및 즉시 제거
	stateCookie, err := r.Cookie(stateCookieName)
	http.SetCookie(w, &http.Cookie{
		Name: stateCookieName, Value: "", MaxAge: -1, HttpOnly: true,
		Secure: s.Cfg.SecureCookies, SameSite: http.SameSiteLaxMode, Path: "/",
	})

	failRedirect := func(tag string, cause error) {
		log.Printf("[auth.callback] %s (%T)", tag, cause)
		http.Redirect(w, r, "/?error=auth", http.StatusFound)
	}

	if err != nil {
		failRedirect("state cookie missing", err)
		return
	}
	plain, err := auth.Unseal(s.Cfg.AuthSecret, "oauth-state", stateCookie.Value)
	var state oauthState
	if err != nil || json.Unmarshal(plain, &state) != nil || state.Expires <= time.Now().Unix() || state.Nonce == "" || r.URL.Query().Get("state") != state.Nonce {
		failRedirect("state mismatch", nil)
		return
	}
	redirect := safeRedirect(state.Redirect)
	if state.Drive {
		u := s.currentUser(w, r)
		if u == nil || u.ID != state.UserID || u.SessionID != state.SessionID {
			failRedirect("Drive initiating session changed", nil)
			return
		}
	}
	code := r.URL.Query().Get("code")
	if code == "" {
		failRedirect("missing code", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	token, err := s.oauthConfig().Exchange(ctx, code, oauth2.VerifierOption(state.Verifier))
	if err != nil {
		failRedirect("code exchange", err)
		return
	}
	info, err := fetchGoogleUserInfo(ctx, token.AccessToken)
	if err != nil {
		failRedirect("userinfo", err)
		return
	}

	if state.Drive {
		linked, err := s.Store.FindUserByGoogleAccount(ctx, info.Sub)
		if err != nil || linked == nil || linked.ID != state.UserID {
			failRedirect("Drive account mismatch", err)
			return
		}
		if err := s.saveDriveConsent(ctx, state.UserID, token); err != nil {
			failRedirect("Drive consent", err)
			return
		}
		http.Redirect(w, r, redirect, http.StatusFound)
		return
	}
	user, err := s.upsertGoogleUser(ctx, info)
	if err != nil {
		failRedirect("upsert user", err)
		return
	}

	if err := s.Store.UpdateGoogleProfile(ctx, user.ID, info.Name, info.Email, info.Picture, info.EmailVerified); err != nil {
		failRedirect("update profile", err)
		return
	}
	device := r.UserAgent()
	if len(device) > 256 {
		device = device[:256]
	}
	sessionID, err := s.Store.CreateSession(ctx, user.ID, device)
	if err != nil {
		failRedirect("create session", err)
		return
	}
	sessionUser := auth.SessionUser{ID: user.ID, Name: info.Name, Email: info.Email, Picture: info.Picture, SessionID: sessionID}
	sessionToken, err := auth.IssueSessionToken(s.Cfg.AuthSecret, sessionUser)
	if err != nil {
		failRedirect("issue session", err)
		return
	}
	auth.SetSessionCookie(w, sessionToken, s.Cfg.SecureCookies)
	http.Redirect(w, r, redirect, http.StatusFound)
}

// upsertGoogleUser 는 next-auth adapter 의 로그인 처리를 재현한다:
// Google subject로 조회하고, 미연결 이메일이 이미 있으면 거부하며, 없으면 새 계정을 만든다.
func (s *Server) upsertGoogleUser(ctx context.Context, info *googleUserInfo) (*store.User, error) {
	acc := store.GoogleAccountInput{ProviderAccountID: info.Sub}
	// Login credentials are not retained. Private Drive consent has separate encrypted storage.
	scope := strings.Join(googleScopes, " ")
	acc.Scope = &scope

	if user, err := s.Store.FindUserByGoogleAccount(ctx, info.Sub); err != nil {
		return nil, err
	} else if user != nil {
		// 재로그인 — 식별 연결만 갱신하고 로그인 토큰은 제거한다.
		if err := s.Store.LinkGoogleAccount(ctx, user.ID, acc); err != nil {
			return nil, err
		}
		return user, nil
	}

	if info.Email != "" {
		if user, err := s.Store.FindUserByEmail(ctx, info.Email); err != nil {
			return nil, err
		} else if user != nil {
			// 같은 이메일의 기존 user 가 다른 Google 계정(sub)에 연결돼 있으면 로그인 거부 —
			// 기존 next-auth 의 OAuthAccountNotLinked 동작 재현. 이메일 기반 자동 연결은
			// 재발급된 이메일(퇴사자 주소 재사용 등)로 타인 계정을 탈취할 수 있어 허용하지 않는다.
			return nil, fmt.Errorf("account not linked: email %q belongs to an existing user", info.Email)
		}
	}

	userID, err := newUUID()
	if err != nil {
		return nil, err
	}
	var name, email, image *string
	if info.Name != "" {
		name = &info.Name
	}
	if info.Email != "" {
		email = &info.Email
	}
	if info.Picture != "" {
		image = &info.Picture
	}
	return s.Store.CreateUserWithGoogleAccount(ctx, userID, name, email, image, acc)
}

func (s *Server) handleSignout(w http.ResponseWriter, r *http.Request) {
	// CSRF 방지: 브라우저가 항상 보내는 Sec-Fetch-Site 로 cross-site 를 차단하고,
	// Origin 이 있으면 요청 host 와 일치하는지 확인한다.
	if sfs := r.Header.Get("Sec-Fetch-Site"); sfs != "" && sfs != "same-origin" && sfs != "none" {
		writeError(w, http.StatusForbidden, "Forbidden")
		return
	}
	if origin := r.Header.Get("Origin"); origin != "" {
		u, err := url.Parse(origin)
		if err != nil || u.Host != r.Host {
			writeError(w, http.StatusForbidden, "Forbidden")
			return
		}
	}
	if u := s.currentUser(w, r); u != nil {
		if err := s.Store.RevokeSessions(r.Context(), u.ID, u.SessionID); err != nil {
			internalError(w, "signout", err)
			return
		}
	}
	auth.ClearSessionCookie(w, s.Cfg.SecureCookies)
	w.WriteHeader(http.StatusNoContent)
}
