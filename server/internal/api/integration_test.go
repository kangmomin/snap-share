package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"snapshare/server/internal/auth"
	"snapshare/server/internal/config"
	"snapshare/server/internal/store"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func fakeDrive(t *testing.T, f roundTripFunc) {
	t.Helper()
	old := http.DefaultTransport
	http.DefaultTransport = f
	t.Cleanup(func() { http.DefaultTransport = old })
}
func driveResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}
}

type apiFixture struct {
	server  *Server
	mux     *http.ServeMux
	db      *pgx.Conn
	project *store.Project
	code    *store.ShareCode
	cookie  *http.Cookie
	owner   *http.Cookie
}

func newAPIFixture(t *testing.T, purpose string) *apiFixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is required for isolated PostgreSQL integration tests")
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("snapshare_test_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE DATABASE "+pgx.Identifier{name}.Sanitize()+" TEMPLATE template0 ENCODING 'UTF8'"); err != nil {
		admin.Close(ctx)
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, err := admin.Exec(ctx, "DROP DATABASE "+pgx.Identifier{name}.Sanitize()+" WITH (FORCE)")
		if err != nil {
			t.Error(err)
		}
		admin.Close(ctx)
	})
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.Database = name
	db, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close(ctx) })
	poolCfg := cfg.ConnString()
	// ConnString retains the original database, so set the database in a parsed URL-free DSN.
	if strings.HasPrefix(poolCfg, "postgres://") || strings.HasPrefix(poolCfg, "postgresql://") {
		u, err := url.Parse(poolCfg)
		if err != nil {
			t.Fatal(err)
		}
		u.Path = "/" + name
		poolCfg = u.String()
	} else {
		poolCfg += " database=" + name
	}
	st, err := store.New(ctx, poolCfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(st.Close)
	if err = st.Migrate(ctx, os.DirFS("../..")); err != nil {
		t.Fatal(err)
	}
	if err = st.Migrate(ctx, os.DirFS("../..")); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, `INSERT INTO "user" (id) VALUES ('owner')`); err != nil {
		t.Fatal(err)
	}
	p, err := st.CreateProject(ctx, "owner", "Test", "folder123456", ""+purpose, "testslug")
	if err != nil {
		t.Fatal(err)
	}
	c, err := st.IssueCode(ctx, p.ID, "TEST-CODE", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	secret := []byte("integration-test-secret")
	token, err := auth.IssueGuestToken(secret, p.ID, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	sessionID, err := st.CreateSession(ctx, "owner", "Integration test")
	if err != nil {
		t.Fatal(err)
	}
	owner, err := auth.IssueSessionToken(secret, auth.SessionUser{ID: "owner", SessionID: sessionID})
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{Cfg: &config.Config{AuthSecret: secret, GoogleAPIKey: "FAKE_TEST_KEY"}, Store: st}
	mux := http.NewServeMux()
	s.Register(mux)
	return &apiFixture{s, mux, db, p, c, &http.Cookie{Name: auth.GuestCookieName(p.ID), Value: token}, &http.Cookie{Name: auth.SessionCookieName, Value: owner}}
}
func (f *apiFixture) request(method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	return w
}

func TestIntegrationGuestRevocationAndExpiration(t *testing.T) {
	for _, change := range []string{"revoked_at = now()", "expires_at = now() - interval '1 second'"} {
		t.Run(change, func(t *testing.T) {
			f := newAPIFixture(t, "select")
			fakeDrive(t, func(r *http.Request) (*http.Response, error) {
				return driveResponse(200, `{"images":[],"name":"x.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
			})
			before := f.request("GET", "/api/s/testslug", "", f.cookie)
			if !strings.Contains(before.Body.String(), `"hasAccess":true`) {
				t.Fatal(before.Body)
			}
			if _, err := f.db.Exec(context.Background(), "UPDATE share_codes SET "+change+" WHERE id=$1", f.code.ID); err != nil {
				t.Fatal(err)
			}
			meta := f.request("GET", "/api/s/testslug", "", f.cookie)
			if !strings.Contains(meta.Body.String(), `"hasAccess":false`) {
				t.Errorf("revoked meta: %s", meta.Body)
			}
			cleared := false
			for _, c := range meta.Result().Cookies() {
				if c.Name == f.cookie.Name && c.MaxAge < 0 {
					cleared = true
				}
			}
			if !cleared {
				t.Error("invalid guest cookie was not cleared")
			}
			for _, path := range []string{"files", "files/image/raw", "selections"} {
				w := f.request("GET", "/api/s/testslug/"+path, "", f.cookie)
				if w.Code != 401 {
					t.Errorf("%s: got %d", path, w.Code)
				}
			}
			owner := f.request("GET", "/api/s/testslug", "", f.owner)
			if !strings.Contains(owner.Body.String(), `"hasAccess":true`) {
				t.Fatal(owner.Body)
			}
		})
	}
}

func TestIntegrationSelectionPatchesAndAccess(t *testing.T) {
	f := newAPIFixture(t, "select")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		return driveResponse(200, `{"name":"authoritative.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
	})
	if w := f.request("GET", "/api/s/testslug/files/image/raw", "", f.cookie); w.Code != 403 {
		t.Errorf("select raw status=%d", w.Code)
	}
	for _, body := range []string{`{"driveFileId":"image","fileName":"forged.jpg","rating":5}`, `{"driveFileId":"image","liked":true}`} {
		w := f.request("POST", "/api/s/testslug/selections", body, f.cookie)
		if w.Code != 200 {
			t.Fatalf("patch %s: %d %s", body, w.Code, w.Body)
		}
	}
	var liked bool
	var rating *int
	var name string
	if err := f.db.QueryRow(context.Background(), `SELECT liked,rating,file_name FROM selections`).Scan(&liked, &rating, &name); err != nil {
		t.Fatal(err)
	}
	if !liked || rating == nil || *rating != 5 || name != "authoritative.jpg" {
		t.Fatalf("lost patch: %v %v %s", liked, rating, name)
	}
	w := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"image","liked":false,"rating":null}`, f.cookie)
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	result := f.request("GET", "/api/projects/"+f.project.ID+"/selections", "", f.owner)
	if !strings.Contains(result.Body.String(), `"rows":[]`) {
		t.Errorf("neutral selection counted: %s", result.Body)
	}
	mismatch := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"image","liked":true,"codeId":"00000000-0000-0000-0000-000000000000"}`, f.cookie)
	if mismatch.Code != 409 {
		t.Errorf("identity mismatch accepted: %d", mismatch.Code)
	}
}

func TestIntegrationVerifyLimitsTokenLifetime(t *testing.T) {
	f := newAPIFixture(t, "download")
	expiry := time.Now().Add(5 * time.Minute).Truncate(time.Second)
	if _, err := f.db.Exec(context.Background(), `UPDATE share_codes SET expires_at=$1 WHERE id=$2`, expiry, f.code.ID); err != nil {
		t.Fatal(err)
	}
	w := f.request("POST", "/api/s/testslug/verify", `{"code":"  TEST-CODE  "}`, nil)
	if w.Code != 200 {
		t.Fatalf("verify: %d %s", w.Code, w.Body)
	}
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].MaxAge > 300 {
		t.Fatalf("cookie lifetime: %+v", cookies)
	}
	var body map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["codeId"] != f.code.ID {
		t.Errorf("missing verified identity: %v", body)
	}
}

func TestIntegrationRequestValidationAndResourceKey(t *testing.T) {
	f := newAPIFixture(t, "select")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("q") != "" {
			if r.Header.Get("X-Goog-Drive-Resource-Keys") != "folder987654/linkkey" {
				t.Errorf("missing key at verification: %s", r.Header.Get("X-Goog-Drive-Resource-Keys"))
			}
			return driveResponse(200, `{"files":[]}`), nil
		}
		if strings.HasSuffix(r.URL.Path, "/folder987654") {
			return driveResponse(200, `{"name":"Folder","mimeType":"application/vnd.google-apps.folder"}`), nil
		}
		return driveResponse(200, `{"name":"outside.jpg","mimeType":"image/jpeg","parents":["outside"]}`), nil
	})
	for _, body := range []string{`null`, `{}garbage`, `{"expiresAt":"2000-01-01T00:00:00Z"}`} {
		w := f.request("POST", "/api/projects/"+f.project.ID+"/codes", body, f.owner)
		if w.Code != 400 {
			t.Errorf("body %s accepted: %d", body, w.Code)
		}
	}
	for _, method := range []string{"POST", "PATCH"} {
		path := "/api/projects"
		if method == "PATCH" {
			path += "/" + f.project.ID
		}
		w := f.request(method, path, `{"title":"   ","folderUrl":"folder987654"}`, f.owner)
		if w.Code != 400 {
			t.Errorf("whitespace title accepted: %d", w.Code)
		}
	}
	w := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"outside","fileName":"x.jpg","liked":true,"rating":3}`, f.cookie)
	if w.Code != 404 {
		t.Errorf("foreign image accepted: %d %s", w.Code, w.Body)
	}
	w = f.request("PATCH", "/api/projects/"+f.project.ID, `{"title":"  New title  ","folderPolicy":"keep","folderUrl":"https://drive.google.com/drive/folders/folder987654?resourcekey=linkkey"}`, f.owner)
	if w.Code != 200 {
		t.Fatalf("resource key update: %d %s", w.Code, w.Body)
	}
	p, err := f.server.Store.GetProject(context.Background(), f.project.ID, "owner")
	if err != nil {
		t.Fatal(err)
	}
	if p.Title != "New title" || p.ResourceKey != "linkkey" {
		t.Fatalf("bad normalized project: %+v", p)
	}
	if w.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal("missing no-store")
	}
}

func TestIntegrationGuestDatabaseErrorDoesNotClearCookie(t *testing.T) {
	f := newAPIFixture(t, "select")
	f.server.Store.Close()
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/", nil)
	r.AddCookie(f.cookie)
	_, ok := f.server.activeGuest(w, r, f.project.ID)
	if ok || w.Code != 500 {
		t.Fatalf("DB failure accepted: %v %d", ok, w.Code)
	}
	if len(w.Result().Cookies()) != 0 {
		t.Fatal("DB failure cleared guest cookie")
	}
}
