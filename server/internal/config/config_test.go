package config

import (
	"os"
	"testing"
)

// TestLoadSecureCookies 는 SecureCookies 가 PUBLIC_BASE_URL(https) 또는
// NODE_ENV=production 중 하나만 만족해도 true 가 되는지 확인한다
// (TLS 종단 프록시 뒤에서 PUBLIC_BASE_URL 이 http 로 폴백되는 프로덕션 배포 케이스).
func TestLoadSecureCookies(t *testing.T) {
	os.Setenv("DATABASE_URL", "postgres://user:pass@host/db")
	os.Setenv("NEXTAUTH_SECRET", "test-secret")
	defer os.Unsetenv("DATABASE_URL")
	defer os.Unsetenv("NEXTAUTH_SECRET")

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
