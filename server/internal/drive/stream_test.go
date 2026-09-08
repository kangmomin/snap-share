package drive

import (
	"context"
	"io"
	"net/http"
	"testing"
	"time"
)

type testTransport func(*http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type contextBody struct{ ctx context.Context }

func (b contextBody) Read([]byte) (int, error) { <-b.ctx.Done(); return 0, b.ctx.Err() }
func (b contextBody) Close() error             { return nil }

func TestStreamStallCancelsHeadersAndBody(t *testing.T) {
	for _, phase := range []string{"headers", "body"} {
		t.Run(phase, func(t *testing.T) {
			old := streamClient
			defer func() { streamClient = old }()
			streamClient = &http.Client{Transport: testTransport(func(r *http.Request) (*http.Response, error) {
				if phase == "headers" {
					<-r.Context().Done()
					return nil, r.Context().Err()
				}
				return &http.Response{StatusCode: 200, Header: make(http.Header), Body: contextBody{r.Context()}}, nil
			})}
			started := time.Now()
			resp, err := openFileStream(t.Context(), "fake", "image", "", 20*time.Millisecond)
			if phase == "headers" {
				if err == nil {
					t.Fatal("stalled headers did not cancel")
				}
			} else {
				if err != nil {
					t.Fatal(err)
				}
				defer resp.Body.Close()
				if _, err = io.ReadAll(resp.Body); err == nil {
					t.Fatal("stalled body did not cancel")
				}
			}
			if time.Since(started) > time.Second {
				t.Fatal("stall timeout was ignored")
			}
		})
	}
}
