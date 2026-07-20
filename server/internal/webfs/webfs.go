package webfs

import (
	"context"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// Handler 는 Next.js static export 산출물(out/)을 서빙한다.
//
// 우선순위:
//  1. 정확한 파일 매치 (_next/static/*, public 에셋, 정적 라우트의 .txt 등)
//  2. <path>.html (trailingSlash: false 산출물 형태)
//  3. 동적 라우트 → placeholder 셸(__shell) rewrite
//  4. /folder/* → 302 /dashboard (레거시 경로)
//  5. 404.html (status 404)
//
// HEAD 는 http.ServeFile 이 자동 처리한다 (Link 프리페치 HEAD 프로브 대응).
type Handler struct {
	root string
	// slugExists 는 /s/<slug> HTML 요청 시 프로젝트 존재를 확인한다 (nil 이면 생략).
	// 삭제된/오타 공유 링크가 200 셸 대신 404 를 반환하도록 한다
	// (기존 SSR 의 notFound() 동작 유지 — 링크 검증기/봇 대응).
	slugExists func(ctx context.Context, slug string) (bool, error)
}

func New(staticDir string, slugExists func(ctx context.Context, slug string) (bool, error)) *Handler {
	return &Handler{root: staticDir, slugExists: slugExists}
}

var slugPageRe = regexp.MustCompile(`^/s/([^/.]+)$`)

// 동적 라우트 rewrite 규칙. 세그먼트 프리페치 파일명(__next.*.txt)은
// param 값과 무관하게 동일하므로 파일명 부분을 그대로 통과시킨다.
var rewrites = []struct {
	re     *regexp.Regexp
	target string // $1 은 첫 캡처 그룹
}{
	{regexp.MustCompile(`^/s/[^/.]+$`), "s/__shell.html"},
	{regexp.MustCompile(`^/s/[^/.]+\.txt$`), "s/__shell.txt"},
	{regexp.MustCompile(`^/s/[^/]+/(__next\..*\.txt)$`), "s/__shell/$1"},
	{regexp.MustCompile(`^/projects/[^/.]+/selections$`), "projects/__shell/selections.html"},
	{regexp.MustCompile(`^/projects/[^/.]+/selections\.txt$`), "projects/__shell/selections.txt"},
	{regexp.MustCompile(`^/projects/[^/]+/selections/(__next\..*\.txt)$`), "projects/__shell/selections/$1"},
	{regexp.MustCompile(`^/projects/[^/.]+$`), "projects/__shell.html"},
	{regexp.MustCompile(`^/projects/[^/.]+\.txt$`), "projects/__shell.txt"},
	{regexp.MustCompile(`^/projects/[^/]+/(__next\..*\.txt)$`), "projects/__shell/$1"},
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	// 경로 정규화 — 디렉토리 탈출 차단
	p := path.Clean("/" + r.URL.Path)

	if p == "/" {
		h.serveFile(w, r, "index.html", false)
		return
	}
	if p == "/folder" || strings.HasPrefix(p, "/folder/") {
		http.Redirect(w, r, "/dashboard", http.StatusFound)
		return
	}

	// 1. 정확한 파일
	rel := strings.TrimPrefix(p, "/")
	if h.fileExists(rel) {
		h.serveFile(w, r, rel, strings.HasPrefix(p, "/_next/static/"))
		return
	}

	// 2. <path>.html
	if h.fileExists(rel + ".html") {
		h.serveFile(w, r, rel+".html", false)
		return
	}

	// 3. /s/<slug> 페이지는 셸을 주기 전에 프로젝트 존재를 확인 (미존재 → 404)
	if m := slugPageRe.FindStringSubmatch(p); m != nil && h.slugExists != nil {
		exists, err := h.slugExists(r.Context(), m[1])
		if err == nil && !exists {
			h.serveNotFound(w)
			return
		}
		// 조회 실패 시엔 셸을 서빙 (클라이언트가 API 에러를 표시)
	}

	// 4. 동적 라우트 rewrite
	for _, rw := range rewrites {
		if m := rw.re.FindStringSubmatch(p); m != nil {
			target := rw.target
			if len(m) > 1 {
				target = strings.Replace(target, "$1", m[1], 1)
			}
			if h.fileExists(target) {
				h.serveFile(w, r, target, false)
				return
			}
		}
	}

	// 5. 404
	h.serveNotFound(w)
}

func (h *Handler) fileExists(rel string) bool {
	info, err := os.Stat(filepath.Join(h.root, filepath.FromSlash(rel)))
	return err == nil && !info.IsDir()
}

func (h *Handler) serveFile(w http.ResponseWriter, r *http.Request, rel string, immutable bool) {
	if immutable {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		// HTML 셸과 RSC .txt 는 재배포 시 참조하는 해시 청크가 바뀌므로
		// 휴리스틱 캐싱을 막고 매번 재검증시킨다 (ServeFile 의 304 처리로 충분히 저렴).
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFile(w, r, filepath.Join(h.root, filepath.FromSlash(rel)))
}

func (h *Handler) serveNotFound(w http.ResponseWriter) {
	body, err := os.ReadFile(filepath.Join(h.root, "404.html"))
	if err != nil {
		http.Error(w, "Not Found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusNotFound)
	w.Write(body)
}
