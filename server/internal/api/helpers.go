package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"
)

// decodeOptionalJSON 은 요청 본문을 v 로 디코드한다.
// 빈 본문(EOF)은 정상으로 보고 v 를 그대로 둔다 (기존 route 의 body 없음 허용 재현).
// 그 외 파싱/타입 오류는 error 반환 — 호출부가 400 을 낸다
// (오류를 삼키면 사용자가 의도한 필드가 조용히 무시된다).
func decodeOptionalJSON(r *http.Request, v any) error {
	return decodeJSON(r, v, true)
}

// All API bodies are one JSON object; optional endpoints additionally accept an empty body.
func decodeJSON(r *http.Request, v any, optional bool) error {
	decoder := json.NewDecoder(r.Body)
	var raw json.RawMessage
	err := decoder.Decode(&raw)
	if optional && errors.Is(err, io.EOF) {
		return nil
	}
	if err != nil {
		return err
	}
	if len(raw) == 0 || raw[0] != '{' {
		return errors.New("expected JSON object")
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		return errors.New("expected end of JSON body")
	}
	return json.Unmarshal(raw, v)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// writeError 는 {error: code} 형태의 에러 본문을 쓴다 (기존 NextResponse.json 재현).
func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}

func writeErrorMsg(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"error": code, "message": message})
}

// charLenBetween 은 문자(코드포인트) 수 기준 길이 검증이다 (varchar(n)/zod .max(n) 과 동일 기준).
func charLenBetween(s string, min, max int) bool {
	n := utf8.RuneCountInString(s)
	return n >= min && n <= max
}

func isUUID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		switch i {
		case 8, 13, 18, 23:
			if c != '-' {
				return false
			}
		default:
			isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
			if !isHex {
				return false
			}
		}
	}
	return true
}

// encodeRFC5987 은 JS encodeURIComponent 를 재현한다
// (Content-Disposition filename*=UTF-8” 값 인코딩 — 기존 헤더와 동일한 출력).
func encodeRFC5987(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for _, c := range []byte(s) {
		isUnreserved := (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
			strings.IndexByte("-_.!~*'()", c) >= 0
		if isUnreserved {
			b.WriteByte(c)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&0x0f])
		}
	}
	return b.String()
}
