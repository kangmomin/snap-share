package api

import (
	"context"
	"crypto/rand"
	"fmt"
	"math/big"
	"net/url"
	"regexp"
	"strings"
)

// ─── 폴더 ID 파싱 (lib/folderId.ts 이식) ─────────────────────────────────────

var (
	foldersPathRe = regexp.MustCompile(`/folders/([a-zA-Z0-9_-]{10,})`)
	rawFolderIDRe = regexp.MustCompile(`^[a-zA-Z0-9_-]{10,}$`)
)

// extractFolderID 는 Google Drive 폴더 URL 또는 raw ID 에서 폴더 ID 를 추출한다.
// 지원 형식: /drive/folders/<ID>, /drive/u/0/folders/<ID>, ?id=<ID>, raw ID.
func extractFolderID(input string) string {
	trimmed := strings.TrimSpace(input)

	if m := foldersPathRe.FindStringSubmatch(trimmed); m != nil {
		return m[1]
	}

	// ?id=<ID> 쿼리 파라미터 — JS new URL() 은 절대 URL 만 허용하므로 scheme 존재를 요구
	if u, err := url.Parse(trimmed); err == nil && u.Scheme != "" && u.Host != "" {
		if id := u.Query().Get("id"); id != "" && rawFolderIDRe.MatchString(id) {
			return id
		}
	}

	if rawFolderIDRe.MatchString(trimmed) {
		return trimmed
	}
	return ""
}

// ─── 고유 ID 생성 (lib/unique-id.ts 이식) ────────────────────────────────────

const idAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789"

func randomID(length int) (string, error) {
	out := make([]byte, length)
	max := big.NewInt(int64(len(idAlphabet)))
	for i := range out {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		out[i] = idAlphabet[n.Int64()]
	}
	return string(out), nil
}

// generateUniqueID 는 exists 검사를 통과할 때까지 최대 maxRetries 회 후보를 생성한다.
func generateUniqueID(ctx context.Context, length int, exists func(context.Context, string) (bool, error), label string) (string, error) {
	const maxRetries = 5
	for i := 0; i < maxRetries; i++ {
		candidate, err := randomID(length)
		if err != nil {
			return "", err
		}
		taken, err := exists(ctx, candidate)
		if err != nil {
			return "", err
		}
		if !taken {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("%s 생성 실패: %d회 충돌", label, maxRetries)
}

// newUUID 는 crypto/rand 기반 UUID v4 를 생성한다 (user.id 용 — 기존 crypto.randomUUID 재현).
func newUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

func extractResourceKey(input string) string {
	u, err := url.Parse(strings.TrimSpace(input))
	if err != nil {
		return ""
	}
	key := u.Query().Get("resourcekey")
	if len(key) > 256 || !fileIDRe.MatchString(key) {
		return ""
	}
	return key
}
