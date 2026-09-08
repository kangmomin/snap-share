package drive

import "testing"

func TestResizeThumbnail(t *testing.T) {
	cases := []struct {
		name string
		link string
		size int
		want string
	}{
		{"기본 =s220 교체", "https://lh3.googleusercontent.com/abc=s220", 400, "https://lh3.googleusercontent.com/abc=s400"},
		{"쿼리 파라미터 보존", "https://lh3.googleusercontent.com/abc=s220?authuser=0", 1600, "https://lh3.googleusercontent.com/abc=s1600?authuser=0"},
		{"빈 링크", "", 400, ""},
		{"사이즈 접미사 없음 — 원본 유지", "https://lh3.googleusercontent.com/abc", 400, "https://lh3.googleusercontent.com/abc"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ResizeThumbnail(tc.link, tc.size); got != tc.want {
				t.Errorf("ResizeThumbnail(%q, %d) = %q, want %q", tc.link, tc.size, got, tc.want)
			}
		})
	}
}

func TestMapError(t *testing.T) {
	cases := []struct {
		err        error
		wantStatus int
		wantCode   string
	}{
		{&StatusError{Code: 403}, 403, "FORBIDDEN"},
		{&StatusError{Code: 404}, 404, "NOT_FOUND"},
		{&StatusError{Code: 401}, 502, "UPSTREAM_AUTH"},
		{&StatusError{Code: 429}, 429, "RATE_LIMITED"},
		{&StatusError{Code: 403, Reason: "userRateLimitExceeded"}, 429, "RATE_LIMITED"},
		{&StatusError{Code: 416}, 416, "INVALID_RANGE"},
		{&StatusError{Code: 503}, 503, "UPSTREAM_UNAVAILABLE"},
	}
	for _, tc := range cases {
		status, code, msg := MapError(tc.err)
		if status != tc.wantStatus || code != tc.wantCode {
			t.Errorf("MapError(%v) = (%d, %s), want (%d, %s)", tc.err, status, code, tc.wantStatus, tc.wantCode)
		}
		if msg == "" {
			t.Error("message must not be empty")
		}
	}
}
