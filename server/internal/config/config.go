package config

import (
	"bufio"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Config 는 서버 기동에 필요한 모든 환경변수를 담는다.
// 기존 Next.js 배포와 동일한 변수명을 사용한다 (NEXTAUTH_SECRET 등).
type Config struct {
	Port               string
	DatabaseURL        string
	GoogleClientID     string
	GoogleClientSecret string
	// AuthSecret 은 소유자 세션 JWT 와 게스트 JWT(HS256) 서명에 쓰인다.
	// 기존 게스트 쿠키와의 호환을 위해 NEXTAUTH_SECRET 값을 그대로 사용한다.
	AuthSecret   []byte
	GoogleAPIKey string
	// PublicBaseURL 은 OAuth 콜백 URL 구성에 쓰인다 (trailing slash 없음).
	PublicBaseURL string
	StaticDir     string
	// SecureCookies 는 PublicBaseURL 이 https 일 때 true.
	SecureCookies bool
}

// loadEnvFile 은 로컬 개발용 .env 파일을 읽어 미설정 변수만 채운다
// (기존 Next.js 가 .env.local 을 자동 로드하던 것과의 개발 경험 유지).
// 배포 환경(Railway)에서는 파일이 없으므로 no-op.
func loadEnvFile(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		// Windows 편집기가 붙이는 UTF-8 BOM(U+FEFF) 제거 — 안 하면 첫 키 이름이 오염된다
		line := strings.TrimPrefix(scanner.Text(), string(rune(0xFEFF)))
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, found := strings.Cut(line, "=")
		if !found {
			continue
		}
		key = strings.TrimSpace(key)
		value = strings.TrimSpace(value)
		// 감싼 따옴표 한 쌍만 제거 — Trim 은 값 끝의 실제 따옴표 문자까지 깎아낸다
		if len(value) >= 2 {
			first, last := value[0], value[len(value)-1]
			if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
				value = value[1 : len(value)-1]
			}
		}
		if key == "" || os.Getenv(key) != "" {
			continue
		}
		os.Setenv(key, value)
	}
}

func Load() (*Config, error) {
	// 리포 루트 또는 server/ 어디서 실행해도 동작하도록 양쪽을 시도
	loadEnvFile(".env.local")
	loadEnvFile("../.env.local")

	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		return nil, fmt.Errorf("DATABASE_URL is not set")
	}

	secret := os.Getenv("NEXTAUTH_SECRET")
	if secret == "" {
		return nil, fmt.Errorf("NEXTAUTH_SECRET is not set")
	}

	base := os.Getenv("PUBLIC_BASE_URL")
	if base == "" {
		base = os.Getenv("NEXTAUTH_URL")
	}
	if base == "" {
		base = "http://localhost:" + port
	}
	base = strings.TrimRight(base, "/")

	staticDir := os.Getenv("STATIC_DIR")
	if staticDir == "" {
		staticDir = "./out"
		// server/ 디렉토리에서 go run . 으로 실행한 경우 리포 루트의 out/ 을 사용
		if _, err := os.Stat(staticDir); os.IsNotExist(err) {
			if _, err := os.Stat("../out"); err == nil {
				staticDir = "../out"
			}
		}
	}

	secure := strings.HasPrefix(base, "https://") || os.Getenv("NODE_ENV") == "production"

	cfg := &Config{
		Port:               port,
		DatabaseURL:        dbURL,
		GoogleClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		GoogleClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		AuthSecret:         []byte(secret),
		GoogleAPIKey:       os.Getenv("GOOGLE_API_KEY"),
		PublicBaseURL:      base,
		StaticDir:          staticDir,
		SecureCookies:      secure,
	}
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

func (c *Config) Validate() error {
	for _, entry := range []struct{ name, value string }{{"GOOGLE_CLIENT_ID", c.GoogleClientID}, {"GOOGLE_CLIENT_SECRET", c.GoogleClientSecret}, {"GOOGLE_API_KEY", c.GoogleAPIKey}} {
		if strings.TrimSpace(entry.value) == "" {
			return fmt.Errorf("%s is not set", entry.name)
		}
	}
	port, err := strconv.Atoi(c.Port)
	if err != nil || port < 1 || port > 65535 {
		return fmt.Errorf("PORT must be between 1 and 65535")
	}
	u, err := url.Parse(c.PublicBaseURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return fmt.Errorf("PUBLIC_BASE_URL must be an http(s) origin without credentials, path, query or fragment")
	}
	for _, file := range []string{"index.html", "s/__shell.html", "projects/__shell.html", "projects/__shell/selections.html"} {
		info, err := os.Stat(filepath.Join(c.StaticDir, file))
		if err != nil || info.IsDir() {
			return fmt.Errorf("STATIC_DIR is missing %s; run npm run build", file)
		}
	}
	return nil
}
