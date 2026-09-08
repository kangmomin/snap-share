package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/oauth2"
	"snapshare/server/internal/auth"
	"snapshare/server/internal/store"
)

func TestFeatureDriveOAuthConsentBinding(t *testing.T) {
	for _, scenario := range []string{"valid", "wrong_account", "missing_scope", "changed_session", "bad_state"} {
		t.Run(scenario, func(t *testing.T) {
			f := newAPIFixture(t, "download")
			if err := f.server.Store.LinkGoogleAccount(t.Context(), "owner", store.GoogleAccountInput{ProviderAccountID: "google-owner"}); err != nil {
				t.Fatal(err)
			}
			start := f.request("GET", "/api/auth/google/start?drive=1&redirect=%2Faccount", "", f.owner)
			target, err := url.Parse(start.Header().Get("Location"))
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(target.Query().Get("scope"), driveReadScope) || target.Query().Get("code_challenge_method") != "S256" {
				t.Fatal("consent missing PKCE/scope", target)
			}
			var exchanged atomic.Int32
			fakeDrive(t, func(r *http.Request) (*http.Response, error) {
				if strings.Contains(r.URL.Path, "userinfo") {
					sub := "google-owner"
					if scenario == "wrong_account" {
						sub = "different"
					}
					return driveResponse(200, fmt.Sprintf(`{"sub":%q,"email_verified":true}`, sub)), nil
				}
				exchanged.Add(1)
				if err := r.ParseForm(); err != nil || r.Form.Get("code_verifier") == "" {
					t.Error("token exchange missing verifier")
				}
				scope := driveReadScope
				if scenario == "missing_scope" {
					scope = "openid email profile"
				}
				res := driveResponse(200, fmt.Sprintf(`{"access_token":"consented-access","refresh_token":"consented-refresh","token_type":"Bearer","expires_in":3600,"scope":%q}`, scope))
				res.Header.Set("Content-Type", "application/json")
				return res, nil
			})
			state := target.Query().Get("state")
			if scenario == "bad_state" {
				state = "wrong"
			}
			req := httptest.NewRequest("GET", "/api/auth/callback/google?code=FAKE&state="+state, nil)
			session := f.owner
			if scenario == "changed_session" {
				session = fixtureSession(t, f, "owner")
			}
			req.AddCookie(session)
			for _, c := range start.Result().Cookies() {
				if c.Name == stateCookieName {
					req.AddCookie(c)
				}
			}
			w := httptest.NewRecorder()
			f.mux.ServeHTTP(w, req)
			row, err := f.server.Store.DriveCredential(t.Context(), "owner")
			if err != nil {
				t.Fatal(err)
			}
			if scenario == "valid" {
				if w.Header().Get("Location") != "/account" || row == nil || strings.Contains(row.EncryptedToken, "consented") {
					t.Fatal("consent failed", w.Header(), row)
				}
			} else if row != nil || w.Header().Get("Location") != "/?error=auth" {
				t.Fatal("invalid consent accepted", scenario, w.Header())
			}
			if (scenario == "changed_session" || scenario == "bad_state") && exchanged.Load() != 0 {
				t.Fatal("invalid state/session exchanged token")
			}
			var count int
			if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM account WHERE access_token IS NOT NULL OR refresh_token IS NOT NULL OR id_token IS NOT NULL`).Scan(&count); err != nil || count != 0 {
				t.Fatal("plaintext token retained", count, err)
			}
		})
	}
}

func TestFeatureDriveRefreshConcurrency(t *testing.T) {
	for _, reconnect := range []bool{false, true} {
		t.Run(fmt.Sprint("reconnect=", reconnect), func(t *testing.T) {
			f := newAPIFixture(t, "download")
			expired := (&oauth2.Token{AccessToken: "expired", RefreshToken: "old-refresh", Expiry: time.Now().Add(-time.Hour)}).WithExtra(map[string]any{"scope": driveReadScope})
			if err := f.server.saveDriveConsent(t.Context(), "owner", expired); err != nil {
				t.Fatal(err)
			}
			started := make(chan struct{}, 2)
			release := make(chan struct{})
			fakeDrive(t, func(r *http.Request) (*http.Response, error) {
				started <- struct{}{}
				select {
				case <-release:
				case <-r.Context().Done():
					return nil, r.Context().Err()
				}
				res := driveResponse(200, `{"access_token":"refreshed","token_type":"Bearer","expires_in":3600}`)
				res.Header.Set("Content-Type", "application/json")
				return res, nil
			})
			type result struct {
				token string
				err   error
			}
			results := make(chan result, 2)
			n := 2
			if reconnect {
				n = 1
			}
			for range n {
				go func() { v, err := f.server.privateDriveAccess(t.Context(), "owner"); results <- result{v, err} }()
			}
			for range n {
				select {
				case <-started:
				case <-time.After(3 * time.Second):
					t.Fatal("refresh not started")
				}
			}
			expected := "refreshed"
			if reconnect {
				if err := f.server.Store.DisconnectDrive(t.Context(), "owner"); err != nil {
					t.Fatal(err)
				}
				fresh := (&oauth2.Token{AccessToken: "reconnected", RefreshToken: "new-refresh", Expiry: time.Now().Add(time.Hour)}).WithExtra(map[string]any{"scope": driveReadScope})
				if err := f.server.saveDriveConsent(t.Context(), "owner", fresh); err != nil {
					t.Fatal(err)
				}
				expected = "reconnected"
			}
			close(release)
			for range n {
				r := <-results
				if r.err != nil || r.token != expected {
					t.Fatal("refresh conflict", r.token, r.err)
				}
			}
			token, _, err := f.server.storedDriveToken(t.Context(), "owner")
			if err != nil || token.AccessToken != expected {
				t.Fatal("stale credential overwrote new consent", token, err)
			}
		})
	}
}

func TestFeatureSessionStorageFailureDoesNotPretendLogout(t *testing.T) {
	f := newAPIFixture(t, "download")
	if _, err := f.db.Exec(t.Context(), `ALTER TABLE owner_sessions RENAME TO unavailable_sessions`); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/me", "/api/auth/signout"} {
		method := "GET"
		if strings.HasSuffix(path, "signout") {
			method = "POST"
		}
		w := f.request(method, path, "", f.owner)
		if w.Code != 503 || w.Header().Get("Set-Cookie") != "" {
			t.Fatal("session failure reported success/removed cookie", path, w.Code, w.Header())
		}
	}
	if _, err := f.db.Exec(t.Context(), `ALTER TABLE unavailable_sessions RENAME TO owner_sessions`); err != nil {
		t.Fatal(err)
	}
	if w := f.request("POST", "/api/auth/signout", "", f.owner); w.Code != 204 {
		t.Fatal(w.Code)
	}
	if w := f.request("GET", "/api/projects", "", f.owner); w.Code != 401 {
		t.Fatal("logout failed", w.Code)
	}
}

func TestFeatureSubmissionWinsOverDelayedValidationAndHistoryIsScoped(t *testing.T) {
	f := newAPIFixture(t, "select")
	started := make(chan struct{})
	release := make(chan struct{})
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		close(started)
		select {
		case <-release:
		case <-r.Context().Done():
			return nil, r.Context().Err()
		}
		return driveResponse(200, `{"name":"late.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
	})
	response := make(chan int, 1)
	go func() {
		response <- f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"late","liked":true}`, f.cookie).Code
	}()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("Drive validation not started")
	}
	body := fmt.Sprintf(`{"codeId":%q,"folderVersion":1}`, f.code.ID)
	w := f.request("POST", "/api/s/testslug/submit", body, f.cookie)
	close(release)
	if w.Code != 200 || <-response != 409 {
		t.Fatal("late save crossed finalization", w.Code, w.Body)
	}
	if _, err := f.db.Exec(t.Context(), `INSERT INTO project_events(project_id,kind,detail) VALUES($1::uuid,'project_updated','{"fileName":"OTHER_SECRET"}')`, f.project.ID); err != nil {
		t.Fatal(err)
	}
	w = f.request("GET", "/api/s/testslug/events", "", f.cookie)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "submitted") || strings.Contains(w.Body.String(), "OTHER_SECRET") {
		t.Fatal("guest history not scoped", w.Code, w.Body)
	}
	w = f.request("GET", "/api/account/notifications", "", f.owner)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"unread":true`) {
		t.Fatal("submission not notified", w.Code, w.Body)
	}
	w = f.request("PATCH", "/api/account/notifications", `{"read":true,"enabled":false}`, f.owner)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"enabled":false`) || strings.Contains(w.Body.String(), `"unread":true`) {
		t.Fatal("read/preference not saved", w.Code, w.Body)
	}
}

func TestFeatureSlidingSessionKeepsRevocableIdentity(t *testing.T) {
	f := newAPIFixture(t, "download")
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(f.owner)
	user := auth.UserFromRequest(req, f.server.Cfg.AuthSecret)
	now := time.Now()
	old := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": user.ID, "jti": user.SessionID, "iat": now.Add(-25 * time.Hour).Unix(), "exp": now.Add(time.Hour).Unix()})
	signed, err := old.SignedString(f.server.Cfg.AuthSecret)
	if err != nil {
		t.Fatal(err)
	}
	cookie := &http.Cookie{Name: auth.SessionCookieName, Value: signed}
	w := f.request("GET", "/api/me", "", cookie)
	var refreshed *http.Cookie
	for _, c := range w.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			refreshed = c
		}
	}
	if w.Code != 200 || refreshed == nil {
		t.Fatal("sliding refresh missing", w.Code, w.Header())
	}
	check := httptest.NewRequest("GET", "/", nil)
	check.AddCookie(refreshed)
	next := auth.UserFromRequest(check, f.server.Cfg.AuthSecret)
	if next == nil || next.SessionID != user.SessionID {
		t.Fatal("sliding refresh changed revocation identity")
	}
	var count int
	if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM owner_sessions`).Scan(&count); err != nil || count != 1 {
		t.Fatal("sliding refresh created session", count, err)
	}
	if w = f.request("DELETE", "/api/account/sessions/"+user.SessionID, "", f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w = f.request("GET", "/api/projects", "", refreshed); w.Code != 401 {
		t.Fatal("refreshed cookie escaped revocation", w.Code)
	}
}
