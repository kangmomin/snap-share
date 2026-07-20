package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// 기존 Next.js(lib/guest-session.ts, jose HS256)가 발급한 실제 토큰 fixture.
// secret="test-fixture-secret", projectId="proj-fixture-1234", codeId="code-fixture-5678",
// iat=1750000000, exp=4102444800 (2100-01-01).
// 이 테스트가 통과하면 배포 전환 후에도 기존 게스트 쿠키가 유효함이 보장된다.
const joseFixtureToken = "eyJhbGciOiJIUzI1NiJ9.eyJwcm9qZWN0SWQiOiJwcm9qLWZpeHR1cmUtMTIzNCIsImNvZGVJZCI6ImNvZGUtZml4dHVyZS01Njc4IiwiaWF0IjoxNzUwMDAwMDAwLCJleHAiOjQxMDI0NDQ4MDB9.2QsGtUs3Py9u71HqMG-C3p2w_4Hx5V2WBV2ffaQbefI"

var fixtureSecret = []byte("test-fixture-secret")

func requestWithGuestCookie(projectID, token string) *http.Request {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.AddCookie(&http.Cookie{Name: GuestCookieName(projectID), Value: token})
	return r
}

func TestGuestCodeIDAcceptsJoseToken(t *testing.T) {
	r := requestWithGuestCookie("proj-fixture-1234", joseFixtureToken)
	codeID, ok := GuestCodeID(r, fixtureSecret, "proj-fixture-1234")
	if !ok {
		t.Fatal("jose 발급 토큰이 거부됨 — 기존 게스트 쿠키 호환성 깨짐")
	}
	if codeID != "code-fixture-5678" {
		t.Errorf("codeID = %q, want code-fixture-5678", codeID)
	}
}

func TestGuestCodeIDRejectsProjectMismatch(t *testing.T) {
	r := requestWithGuestCookie("other-project", joseFixtureToken)
	if _, ok := GuestCodeID(r, fixtureSecret, "other-project"); ok {
		t.Error("projectId 불일치 토큰이 통과됨")
	}
}

func TestGuestCodeIDRejectsWrongSecret(t *testing.T) {
	r := requestWithGuestCookie("proj-fixture-1234", joseFixtureToken)
	if _, ok := GuestCodeID(r, []byte("wrong-secret"), "proj-fixture-1234"); ok {
		t.Error("잘못된 시크릿으로 서명 검증이 통과됨")
	}
}

func TestGuestTokenRoundTrip(t *testing.T) {
	secret := []byte("round-trip-secret")
	token, err := IssueGuestToken(secret, "p1", "c1")
	if err != nil {
		t.Fatal(err)
	}
	r := requestWithGuestCookie("p1", token)
	codeID, ok := GuestCodeID(r, secret, "p1")
	if !ok || codeID != "c1" {
		t.Errorf("round trip failed: codeID=%q ok=%v", codeID, ok)
	}
}

func TestSessionTokenRoundTrip(t *testing.T) {
	secret := []byte("session-secret")
	token, err := IssueSessionToken(secret, SessionUser{ID: "u1", Name: "n", Email: "e@x.com", Picture: "img"})
	if err != nil {
		t.Fatal(err)
	}
	u, ok := parseSessionToken(secret, token)
	if !ok {
		t.Fatal("valid session token rejected")
	}
	if u.ID != "u1" || u.Email != "e@x.com" {
		t.Errorf("unexpected session user: %+v", u)
	}
	if _, ok := parseSessionToken([]byte("wrong"), token); ok {
		t.Error("wrong secret accepted")
	}
}
