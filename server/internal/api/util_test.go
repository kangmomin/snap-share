package api

import "testing"

// __tests__/folderId.test.ts 의 케이스를 그대로 이관했다.
func TestExtractFolderID(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"폴더 URL /drive/folders/<ID>", "https://drive.google.com/drive/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"계정 경로 포함 /drive/u/0/folders/<ID>", "https://drive.google.com/drive/u/0/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"?id= 쿼리 파라미터", "https://drive.google.com/open?id=1A2B3C4D5E6F7G8H9I0J1K2L3M4N", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"folderview?id= 쿼리 파라미터", "https://drive.google.com/folderview?id=1A2B3C4D5E6F7G8H9I0J1K2L3M4N", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"raw ID 문자열", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"언더스코어·하이픈 raw ID", "1ABC_DEF-GHI_JKL_MNO", "1ABC_DEF-GHI_JKL_MNO"},
		{"앞뒤 공백 무시", "  https://drive.google.com/drive/folders/1A2B3C4D5E6F7G8H9I0J1K2L3M4N  ", "1A2B3C4D5E6F7G8H9I0J1K2L3M4N"},
		{"빈 문자열", "", ""},
		{"짧은 문자열", "short", ""},
		{"Drive 가 아닌 URL", "https://example.com/folders/short", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := extractFolderID(tc.input); got != tc.want {
				t.Errorf("extractFolderID(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

func TestGenerateUniqueIDLengthAndAlphabet(t *testing.T) {
	id, err := randomID(12)
	if err != nil {
		t.Fatal(err)
	}
	if len(id) != 12 {
		t.Errorf("length = %d, want 12", len(id))
	}
	for _, c := range id {
		isValid := (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
		if !isValid {
			t.Errorf("unexpected character %q in %q", c, id)
		}
	}
}

func TestIsUUID(t *testing.T) {
	if !isUUID("a1b2c3d4-e5f6-7890-abcd-ef0123456789") {
		t.Error("valid uuid rejected")
	}
	for _, bad := range []string{"", "not-a-uuid", "a1b2c3d4e5f67890abcdef0123456789", "a1b2c3d4-e5f6-7890-abcd-ef012345678g"} {
		if isUUID(bad) {
			t.Errorf("invalid uuid accepted: %q", bad)
		}
	}
}

// 기대값은 JS encodeURIComponent 출력 (기존 라우트의 filename*= 인코딩과 동일해야 함).
func TestEncodeRFC5987(t *testing.T) {
	cases := map[string]string{
		"사진 001 (1).jpg":  "%EC%82%AC%EC%A7%84%20001%20(1).jpg",
		"simple.png":      "simple.png",
		"a b+c&d%e#f.jpg": "a%20b%2Bc%26d%25e%23f.jpg",
		"quote'star*.gif": "quote'star*.gif",
	}
	for input, want := range cases {
		if got := encodeRFC5987(input); got != want {
			t.Errorf("encodeRFC5987(%q) = %q, want %q", input, got, want)
		}
	}
}
