package auth

import (
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// 소유자 세션은 자체 HS256 JWT 쿠키다. 구 next-auth 의 JWE 세션 쿠키
// (authjs.session-token)는 읽지 않는다 — 전환 배포 시 소유자가 1회 재로그인하는
// 것은 계획 단계에서 승인된 트레이드오프다 (게스트 쿠키는 바이트 호환 유지, guest.go).
const SessionCookieName = "snapshare_session"

const sessionTTL = 30 * 24 * time.Hour

// SessionUser 는 세션 JWT 에 담기는 소유자 정보다.
type SessionUser struct {
	ID        string
	Name      string
	Email     string
	Picture   string
	SessionID string
	// IssuedAt 은 파싱된 토큰의 발급 시각 — 슬라이딩 갱신 판단용 (발급 시엔 무시됨)
	IssuedAt time.Time
}

func IssueSessionToken(secret []byte, u SessionUser) (string, error) {
	now := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub":     u.ID,
		"name":    u.Name,
		"email":   u.Email,
		"picture": u.Picture,
		"jti":     u.SessionID,
		"iat":     now.Unix(),
		"exp":     now.Add(sessionTTL).Unix(),
	})
	return token.SignedString(secret)
}

func parseSessionToken(secret []byte, tokenString string) (*SessionUser, bool) {
	token, err := jwt.Parse(tokenString, func(t *jwt.Token) (any, error) {
		return secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	if err != nil || !token.Valid {
		return nil, false
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return nil, false
	}
	sub, _ := claims["sub"].(string)
	if sub == "" {
		return nil, false
	}
	name, _ := claims["name"].(string)
	email, _ := claims["email"].(string)
	picture, _ := claims["picture"].(string)
	sessionID, _ := claims["jti"].(string)
	var issuedAt time.Time
	if iat, err := claims.GetIssuedAt(); err == nil && iat != nil {
		issuedAt = iat.Time
	}
	return &SessionUser{ID: sub, Name: name, Email: email, Picture: picture, SessionID: sessionID, IssuedAt: issuedAt}, true
}

// UserFromRequest 는 세션 쿠키를 검증해 소유자를 반환한다. 미인증이면 nil.
func UserFromRequest(r *http.Request, secret []byte) *SessionUser {
	cookie, err := r.Cookie(SessionCookieName)
	if err != nil {
		return nil
	}
	u, ok := parseSessionToken(secret, cookie.Value)
	if !ok {
		return nil
	}
	return u
}

func SetSessionCookie(w http.ResponseWriter, token string, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		MaxAge:   int(sessionTTL.Seconds()),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
		Path:     "/",
	})
}

func ClearSessionCookie(w http.ResponseWriter, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
		Path:     "/",
	})
}
