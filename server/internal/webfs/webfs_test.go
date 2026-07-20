package webfs

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// newFixture 는 next build (output: "export") 산출물 구조를 재현한다.
func newFixture(t *testing.T) *Handler {
	t.Helper()
	root := t.TempDir()
	files := []string{
		"index.html",
		"404.html",
		"dashboard.html",
		"dashboard.txt",
		"projects/new.html",
		"projects/new.txt",
		"projects/__shell.html",
		"projects/__shell.txt",
		"projects/__shell/__next._tree.txt",
		"projects/__shell/__next.projects/$d$projectId/__PAGE__.txt",
		"projects/__shell/selections.html",
		"projects/__shell/selections.txt",
		"projects/__shell/selections/__next.projects/$d$projectId/selections/__PAGE__.txt",
		"s/__shell.html",
		"s/__shell.txt",
		"s/__shell/__next._tree.txt",
		"s/__shell/__next.s/$d$slug/__PAGE__.txt",
		"_next/static/chunks/app-abc123.js",
		"logo.svg",
	}
	for _, f := range files {
		path := filepath.Join(root, filepath.FromSlash(f))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("content:"+f), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return New(root, nil)
}

func get(t *testing.T, h *Handler, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestServeRules(t *testing.T) {
	h := newFixture(t)

	cases := []struct {
		path       string
		wantStatus int
		wantFile   string // 응답 본문의 content: 마커 (빈 문자열이면 검사 안 함)
	}{
		{"/", 200, "index.html"},
		{"/dashboard", 200, "dashboard.html"},
		{"/dashboard.txt", 200, "dashboard.txt"},
		{"/projects/new", 200, "projects/new.html"},
		{"/logo.svg", 200, "logo.svg"},
		// 동적 라우트 → __shell rewrite
		{"/s/abcdef123456", 200, "s/__shell.html"},
		{"/s/abcdef123456.txt", 200, "s/__shell.txt"},
		{"/s/abcdef123456/__next._tree.txt", 200, "s/__shell/__next._tree.txt"},
		{"/s/abcdef123456/__next.s/$d$slug/__PAGE__.txt", 200, "s/__shell/__next.s/$d$slug/__PAGE__.txt"},
		{"/projects/0a1b2c3d-1111-2222-3333-444444444444", 200, "projects/__shell.html"},
		{"/projects/0a1b2c3d-1111-2222-3333-444444444444.txt", 200, "projects/__shell.txt"},
		{"/projects/0a1b2c3d-1111-2222-3333-444444444444/selections", 200, "projects/__shell/selections.html"},
		{"/projects/0a1b2c3d-1111-2222-3333-444444444444/selections/__next.projects/$d$projectId/selections/__PAGE__.txt", 200, "projects/__shell/selections/__next.projects/$d$projectId/selections/__PAGE__.txt"},
		// 404
		{"/nonexistent", 404, "404.html"},
	}

	for _, tc := range cases {
		t.Run(tc.path, func(t *testing.T) {
			w := get(t, h, http.MethodGet, tc.path)
			if w.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", w.Code, tc.wantStatus)
			}
			if tc.wantFile != "" && w.Body.String() != "content:"+tc.wantFile {
				t.Errorf("body = %q, want file %q", w.Body.String(), tc.wantFile)
			}
		})
	}
}

// slugExists 훅이 있으면 미존재 slug 페이지는 셸 대신 404 를 받는다 (기존 SSR notFound 유지).
func TestSlugExistenceCheck(t *testing.T) {
	h := newFixture(t)
	h.slugExists = func(_ context.Context, slug string) (bool, error) {
		return slug == "realslug12ab", nil
	}

	w := get(t, h, http.MethodGet, "/s/realslug12ab")
	if w.Code != http.StatusOK || w.Body.String() != "content:s/__shell.html" {
		t.Errorf("existing slug: status=%d body=%q", w.Code, w.Body.String())
	}

	w = get(t, h, http.MethodGet, "/s/missingslug1")
	if w.Code != http.StatusNotFound {
		t.Errorf("missing slug: status=%d, want 404", w.Code)
	}
}

func TestFolderLegacyRedirect(t *testing.T) {
	h := newFixture(t)
	w := get(t, h, http.MethodGet, "/folder/some-legacy-id")
	if w.Code != http.StatusFound {
		t.Fatalf("status = %d, want 302", w.Code)
	}
	if loc := w.Header().Get("Location"); loc != "/dashboard" {
		t.Errorf("Location = %q, want /dashboard", loc)
	}
}

func TestCacheHeaders(t *testing.T) {
	h := newFixture(t)

	w := get(t, h, http.MethodGet, "/_next/static/chunks/app-abc123.js")
	if cc := w.Header().Get("Cache-Control"); cc != "public, max-age=31536000, immutable" {
		t.Errorf("static chunk Cache-Control = %q", cc)
	}

	// HTML 셸은 재배포 시 stale 참조를 막기 위해 no-cache (재검증 강제)
	for _, path := range []string{"/dashboard", "/s/abcdef123456", "/nonexistent"} {
		w := get(t, h, http.MethodGet, path)
		if cc := w.Header().Get("Cache-Control"); cc != "no-cache" {
			t.Errorf("%s Cache-Control = %q, want no-cache", path, cc)
		}
	}
}

func TestHeadProbe(t *testing.T) {
	h := newFixture(t)
	w := get(t, h, http.MethodHead, "/projects/0a1b2c3d-1111-2222-3333-444444444444")
	if w.Code != http.StatusOK {
		t.Errorf("HEAD status = %d, want 200", w.Code)
	}
}

func TestPathTraversalBlocked(t *testing.T) {
	h := newFixture(t)
	// path.Clean 으로 정규화되어 루트 밖 파일에 접근할 수 없어야 한다
	w := get(t, h, http.MethodGet, "/../../etc/passwd")
	if w.Code == http.StatusOK && w.Body.String() != "content:404.html" {
		t.Errorf("traversal request served unexpected content (status %d)", w.Code)
	}
}
