package auth

import (
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// 게스트 세션은 기존 Next.js 구현(lib/guest-session.ts, jose HS256)과
// 쿠키명·claim 구조·시크릿이 동일해 기존 발급 쿠키가 그대로 유효하다.

const guestCookiePrefix = "snapshare_guest_"

const GuestTokenTTLSeconds = 60 * 60 * 24 // 24시간

func GuestCookieName(projectID string) string {
	return guestCookiePrefix + projectID
}

func IssueGuestToken(secret []byte, projectID, codeID string, expiresAt ...*time.Time) (string, error) {
	now := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"projectId": projectID,
		"codeId":    codeID,
		"iat":       now.Unix(),
		"exp":       GuestExpiry(expiresAt...).Unix(),
	})
	return token.SignedString(secret)
}

// GuestCodeID 는 요청 쿠키의 게스트 JWT 를 검증한다.
// 유효하면 codeId 반환, 없거나 만료/변조/projectId 불일치 시 ok=false.
func GuestCodeID(r *http.Request, secret []byte, projectID string) (string, bool) {
	cookie, err := r.Cookie(GuestCookieName(projectID))
	if err != nil {
		return "", false
	}

	token, err := jwt.Parse(cookie.Value, func(t *jwt.Token) (any, error) {
		return secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	if err != nil || !token.Valid {
		return "", false
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return "", false
	}
	if pid, _ := claims["projectId"].(string); pid != projectID {
		return "", false
	}
	codeID, _ := claims["codeId"].(string)
	if codeID == "" {
		return "", false
	}
	return codeID, true
}

func SetGuestCookie(w http.ResponseWriter, projectID, token string, secure bool, expiresAt ...*time.Time) {
	http.SetCookie(w, &http.Cookie{
		Name:     GuestCookieName(projectID),
		Value:    token,
		MaxAge:   max(1, int(time.Until(GuestExpiry(expiresAt...)).Seconds())),
		Expires:  GuestExpiry(expiresAt...),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
		Path:     "/",
	})
}

// GuestExpiry caps a guest session at the sharing code's expiration.
func GuestExpiry(expiresAt ...*time.Time) time.Time {
	expiry := time.Now().Add(GuestTokenTTLSeconds * time.Second)
	if len(expiresAt) > 0 && expiresAt[0] != nil && expiresAt[0].Before(expiry) {
		expiry = *expiresAt[0]
	}
	return expiry
}
func ClearGuestCookie(w http.ResponseWriter, projectID string, secure bool) {
	http.SetCookie(w, &http.Cookie{Name: GuestCookieName(projectID), Value: "", MaxAge: -1, HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode, Path: "/"})
}
