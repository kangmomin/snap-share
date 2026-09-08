package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestLoadSecureCookies 는 SecureCookies 가 PUBLIC_BASE_URL(https) 또는
// NODE_ENV=production 중 하나만 만족해도 true 가 되는지 확인한다
// (TLS 종단 프록시 뒤에서 PUBLIC_BASE_URL 이 http 로 폴백되는 프로덕션 배포 케이스).
func TestLoadSecureCookies(t *testing.T) {
	testConfigEnv(t)

	cases := []struct {
		name          string
		nodeEnv       string
		publicBaseURL string
		want          bool
	}{
		{"NODE_ENV=production + http base 는 secure", "production", "http://localhost:3000", true},
		{"NODE_ENV 미설정 + http base 는 not secure", "", "http://localhost:3000", false},
		{"https base 는 NODE_ENV 없어도 secure", "", "https://example.com", true},
		{"NODE_ENV=development + http base 는 not secure", "development", "http://localhost:3000", false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.nodeEnv == "" {
				os.Unsetenv("NODE_ENV")
			} else {
				os.Setenv("NODE_ENV", tc.nodeEnv)
			}
			os.Setenv("PUBLIC_BASE_URL", tc.publicBaseURL)
			defer os.Unsetenv("NODE_ENV")
			defer os.Unsetenv("PUBLIC_BASE_URL")

			cfg, err := Load()
			if err != nil {
				t.Fatalf("Load() error = %v", err)
			}
			if cfg.SecureCookies != tc.want {
				t.Errorf("SecureCookies = %v, want %v", cfg.SecureCookies, tc.want)
			}
		})
	}
}

func testConfigEnv(t *testing.T) {
	t.Helper()
	t.Chdir(t.TempDir())
	for key, value := range map[string]string{"DATABASE_URL": "postgres://user:pass@host/db", "NEXTAUTH_SECRET": "test-secret", "GOOGLE_CLIENT_ID": "fake-client", "GOOGLE_CLIENT_SECRET": "fake-secret", "GOOGLE_API_KEY": "fake-key", "PUBLIC_BASE_URL": "http://localhost:3000", "NEXTAUTH_URL": "", "PORT": "3000"} {
		t.Setenv(key, value)
	}
	dir := t.TempDir()
	t.Setenv("STATIC_DIR", dir)
	for _, file := range []string{"index.html", "s/__shell.html", "projects/__shell.html", "projects/__shell/selections.html"} {
		path := filepath.Join(dir, file)
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("test"), 0644); err != nil {
			t.Fatal(err)
		}
	}
}
func TestInvalidConfigFailsBeforeServing(t *testing.T) {
	for _, tc := range []struct{ key, value, part string }{
		{"GOOGLE_API_KEY", "", "GOOGLE_API_KEY"}, {"GOOGLE_CLIENT_ID", "", "GOOGLE_CLIENT_ID"}, {"GOOGLE_CLIENT_SECRET", "", "GOOGLE_CLIENT_SECRET"},
		{"PORT", "99999", "PORT"}, {"PUBLIC_BASE_URL", "https://example.test/path", "PUBLIC_BASE_URL"}, {"PUBLIC_BASE_URL", "https://private-secret@example.test", "PUBLIC_BASE_URL"}, {"STATIC_DIR", "/missing-test-static-dir", "STATIC_DIR"},
	} {
		t.Run(tc.key+tc.value, func(t *testing.T) {
			testConfigEnv(t)
			t.Setenv(tc.key, tc.value)
			_, err := Load()
			if err == nil || !strings.Contains(err.Error(), tc.part) {
				t.Fatalf("expected %s config error: %v", tc.part, err)
			}
			if strings.Contains(err.Error(), "private-secret") {
				t.Fatal("credential leaked")
			}
		})
	}
}
