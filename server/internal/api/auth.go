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

func (s *Server) handleAuthStart(w http.ResponseWriter, r *http.Request) {
	redirect := safeRedirect(r.URL.Query().Get("redirect"))

	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		internalError(w, "authStart", err)
		return
	}
	state := hex.EncodeToString(buf[:])
	verifier := oauth2.GenerateVerifier()

	http.SetCookie(w, &http.Cookie{
		Name: stateCookieName,
		// redirect 를 QueryEscape — 세미콜론 등 RFC 6265 비허용 바이트가 쿠키에서
		// 잘려 경로가 변형되는 것을 막는다 (콜백에서 unescape).
		Value:    state + "|" + verifier + "|" + url.QueryEscape(redirect),
		MaxAge:   600,
		HttpOnly: true,
		Secure:   s.Cfg.SecureCookies,
		SameSite: http.SameSiteLaxMode,
		Path:     "/",
	})
	http.Redirect(w, r, s.oauthConfig().AuthCodeURL(state, oauth2.S256ChallengeOption(verifier)), http.StatusFound)
}

// googleUserInfo 는 OIDC userinfo 응답이다.
type googleUserInfo struct {
	Sub     string `json:"sub"`
	Name    string `json:"name"`
	Email   string `json:"email"`
	Picture string `json:"picture"`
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
		log.Printf("[auth.callback] %s: %v", tag, cause)
		http.Redirect(w, r, "/?error=auth", http.StatusFound)
	}

	if err != nil {
		failRedirect("state cookie missing", err)
		return
	}
	parts := strings.SplitN(stateCookie.Value, "|", 3)
	if len(parts) < 3 {
		failRedirect("state malformed", nil)
		return
	}
	state, verifier, rawRedirect := parts[0], parts[1], parts[2]
	if state == "" || r.URL.Query().Get("state") != state {
		failRedirect("state mismatch", nil)
		return
	}
	// 쿠키가 변조 가능한 환경(non-HTTPS, sibling subdomain)을 대비해 콜백에서도 재검증
	redirect, err := url.QueryUnescape(rawRedirect)
	if err != nil {
		redirect = "/dashboard"
	}
	redirect = safeRedirect(redirect)
	code := r.URL.Query().Get("code")
	if code == "" {
		failRedirect("missing code", nil)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	token, err := s.oauthConfig().Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		failRedirect("code exchange", err)
		return
	}
	info, err := fetchGoogleUserInfo(ctx, token.AccessToken)
	if err != nil {
		failRedirect("userinfo", err)
		return
	}

	user, err := s.upsertGoogleUser(ctx, info, token)
	if err != nil {
		failRedirect("upsert user", err)
		return
	}

	sessionUser := auth.SessionUser{ID: user.ID, Name: info.Name, Email: info.Email, Picture: info.Picture}
	sessionToken, err := auth.IssueSessionToken(s.Cfg.AuthSecret, sessionUser)
	if err != nil {
		failRedirect("issue session", err)
		return
	}
	auth.SetSessionCookie(w, sessionToken, s.Cfg.SecureCookies)
	http.Redirect(w, r, redirect, http.StatusFound)
}

// upsertGoogleUser 는 next-auth adapter 의 로그인 처리를 재현한다:
// account(provider, providerAccountId) 로 조회 → 없으면 이메일로 기존 user 에 연결 → 없으면 신규 생성.
func (s *Server) upsertGoogleUser(ctx context.Context, info *googleUserInfo, token *oauth2.Token) (*store.User, error) {
	acc := store.GoogleAccountInput{ProviderAccountID: info.Sub}
	if token.AccessToken != "" {
		acc.AccessToken = &token.AccessToken
	}
	if !token.Expiry.IsZero() {
		exp := token.Expiry.Unix()
		acc.ExpiresAt = &exp
	}
	if token.TokenType != "" {
		acc.TokenType = &token.TokenType
	}
	scope := strings.Join(googleScopes, " ")
	acc.Scope = &scope
	if idToken, ok := token.Extra("id_token").(string); ok && idToken != "" {
		acc.IDToken = &idToken
	}

	if user, err := s.Store.FindUserByGoogleAccount(ctx, info.Sub); err != nil {
		return nil, err
	} else if user != nil {
		// 재로그인 — 토큰 컬럼 갱신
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
	auth.ClearSessionCookie(w, s.Cfg.SecureCookies)
	w.WriteHeader(http.StatusNoContent)
}
