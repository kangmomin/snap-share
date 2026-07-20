package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSafeRedirect(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"정상 경로 보존", "/dashboard", "/dashboard"},
		{"쿼리 포함 경로 보존", "/s/abc?code=x", "/s/abc?code=x"},
		{"프로토콜 상대 URL 차단", "//evil.com", "/dashboard"},
		{"백슬래시 포함 차단", "/\\evil.com", "/dashboard"},
		{"절대 URL 차단", "https://evil.com", "/dashboard"},
		{"빈 문자열", "", "/dashboard"},
		{"슬래시로 시작하지 않는 상대 경로", "relative/path", "/dashboard"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := safeRedirect(tc.input); got != tc.want {
				t.Errorf("safeRedirect(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

func TestDecodeOptionalJSON(t *testing.T) {
	t.Run("빈 body는 에러 없이 zero 값 유지", func(t *testing.T) {
		var target struct {
			Memo string `json:"memo"`
		}
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(""))
		if err := decodeOptionalJSON(req, &target); err != nil {
			t.Fatalf("err = %v, want nil", err)
		}
		if target.Memo != "" {
			t.Errorf("Memo = %q, want zero value", target.Memo)
		}
	})

	t.Run("유효한 객체는 필드가 디코드됨", func(t *testing.T) {
		var target struct {
			Memo string `json:"memo"`
		}
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"memo":"x"}`))
		if err := decodeOptionalJSON(req, &target); err != nil {
			t.Fatalf("err = %v, want nil", err)
		}
		if target.Memo != "x" {
			t.Errorf("Memo = %q, want %q", target.Memo, "x")
		}
	})

	t.Run("배열을 struct로 디코드하면 타입 불일치 에러", func(t *testing.T) {
		var target struct {
			Memo string `json:"memo"`
		}
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`[1,2]`))
		if err := decodeOptionalJSON(req, &target); err == nil {
			t.Error("err = nil, want non-nil")
		}
	})

	t.Run("문자열을 map으로 디코드하면 타입 불일치 에러", func(t *testing.T) {
		var target map[string]json.RawMessage
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`"hello"`))
		if err := decodeOptionalJSON(req, &target); err == nil {
			t.Error("err = nil, want non-nil")
		}
	})
}

func TestPageParams(t *testing.T) {
	cases := []struct {
		name         string
		rawQuery     string
		wantPageSize int
	}{
		{"pageSize 미지정시 기본값 50", "", 50},
		{"pageSize=10", "pageSize=10", 10},
		{"pageSize=100000 은 1000으로 clamp", "pageSize=100000", 1000},
		{"pageSize=0 은 기본값 50", "pageSize=0", 50},
		{"음수 pageSize 는 기본값 50", "pageSize=-5", 50},
		{"비숫자 pageSize 는 기본값 50", "pageSize=abc", 50},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/?"+tc.rawQuery, nil)
			gotPageSize, _ := pageParams(req)
			if gotPageSize != tc.wantPageSize {
				t.Errorf("pageParams(%q) pageSize = %d, want %d", tc.rawQuery, gotPageSize, tc.wantPageSize)
			}
		})
	}
}

func TestCharLenBetween(t *testing.T) {
	cases := []struct {
		name     string
		s        string
		min, max int
		want     bool
	}{
		{"영문 3자, 범위 1~5", "abc", 1, 5, true},
		{"한글 3자(9바이트)는 문자 수 기준으로 3, 범위 1~3", "가나다", 1, 3, true},
		{"빈 문자열은 최소 길이 미만", "", 1, 5, false},
		{"한글 200자, 범위 1~512", strings.Repeat("가", 200), 1, 512, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := charLenBetween(tc.s, tc.min, tc.max); got != tc.want {
				t.Errorf("charLenBetween(%q, %d, %d) = %v, want %v", tc.s, tc.min, tc.max, got, tc.want)
			}
		})
	}
}
