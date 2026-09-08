package api

import (
	"bytes"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"snapshare/server/internal/config"
	"snapshare/server/internal/drive"
	"snapshare/server/internal/store"
)

func TestProjectImageScopeAndHead(t *testing.T) {
	cases := []struct {
		name, meta, list string
		status           int
	}{
		{"visible parent", `{"mimeType":"image/jpeg","parents":["folder"]}`, "", 200},
		{"missing parents last page without thumbnail", `{"mimeType":"image/jpeg"}`, `{"files":[{"id":"image","name":"last.jpg","mimeType":"image/jpeg"}]}`, 200},
		{"outside folder", `{"mimeType":"image/jpeg","parents":["other"]}`, "", 404},
		{"unknown parent not in listing", `{"mimeType":"image/jpeg"}`, `{"files":[]}`, 404},
		{"pdf supported", `{"mimeType":"application/pdf","parents":["folder"]}`, "", 200},
		{"unsupported", `{"mimeType":"application/zip","parents":["folder"]}`, "", 404},
		{"trashed", `{"mimeType":"image/jpeg","parents":["folder"],"trashed":true}`, "", 404},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			media, lists := 0, 0
			fakeDrive(t, func(r *http.Request) (*http.Response, error) {
				if r.URL.Query().Get("alt") == "media" {
					media++
					return driveResponse(200, "bytes"), nil
				}
				if strings.HasSuffix(r.URL.Path, "/image") {
					return driveResponse(200, tc.meta), nil
				}
				lists++
				if lists == 1 {
					return driveResponse(200, `{"files":[],"nextPageToken":"last"}`), nil
				}
				return driveResponse(200, tc.list), nil
			})
			s := &Server{Cfg: &config.Config{GoogleAPIKey: "fake"}}
			w := httptest.NewRecorder()
			r := httptest.NewRequest("HEAD", "/", nil)
			s.serveFileRaw(w, r, &store.Project{FolderID: "folder", ShareMode: "public"}, "image", "test")
			if w.Code != tc.status {
				t.Errorf("got %d: %s", w.Code, w.Body)
			}
			if media != 0 {
				t.Errorf("HEAD fetched media %d times", media)
			}
			if tc.list != "" && lists != 2 {
				t.Errorf("did not search last page: %d", lists)
			}
		})
	}
}
func TestDriveErrorDoesNotLogSecrets(t *testing.T) {
	var buf bytes.Buffer
	old := log.Writer()
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(old) })
	err := &url.Error{Op: "Get", URL: "https://google.invalid?key=FAKE_SECRET", Err: errors.New("FAKE_SECRET")}
	w := httptest.NewRecorder()
	writeDriveError(w, "test", err)
	if strings.Contains(buf.String()+w.Body.String(), "FAKE_SECRET") {
		t.Fatalf("secret leaked: %s", buf.String())
	}
}
func TestRawRangeErrorPreservesHeaders(t *testing.T) {
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("alt") == "media" {
			resp := driveResponse(416, `{}`)
			resp.Header.Set("Content-Range", "bytes */123")
			return resp, nil
		}
		return driveResponse(200, `{"mimeType":"image/jpeg","parents":["folder"]}`), nil
	})
	s := &Server{Cfg: &config.Config{GoogleAPIKey: "fake"}}
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("Range", "bytes=999-")
	w := httptest.NewRecorder()
	s.serveFileRaw(w, r, &store.Project{FolderID: "folder", ShareMode: "public"}, "image", "test")
	if w.Code != 416 || w.Header().Get("Content-Range") != "bytes */123" {
		t.Fatalf("%d %v", w.Code, w.Header())
	}
}
func TestResourceKeyFallback(t *testing.T) {
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		keys := r.Header.Get("X-Goog-Drive-Resource-Keys")
		if !strings.Contains(keys, "folder/folderkey") {
			t.Errorf("missing folder key: %s", keys)
		}
		if strings.HasSuffix(r.URL.Path, "/image") {
			if !strings.Contains(keys, "image/filekey") {
				return driveResponse(404, `{}`), nil
			}
			return driveResponse(200, `{"mimeType":"image/jpeg","parents":["folder"]}`), nil
		}
		return driveResponse(200, `{"files":[{"id":"image","name":"x.jpg","mimeType":"image/jpeg","resourceKey":"filekey"}]}`), nil
	})
	s := &Server{}
	meta, err := s.projectImage(httptest.NewRequest("GET", "/", nil), &store.Project{FolderID: "folder", ResourceKey: "folderkey"}, "fake", "image")
	if err != nil {
		t.Fatal(err)
	}
	if meta.ResourceKey != "filekey" {
		t.Fatalf("missing media key: %+v", meta)
	}
}
func TestStrictJSON(t *testing.T) {
	for _, body := range []string{"null", "[]", "{}garbage", `{}{"expiresAt":"bad"}`} {
		t.Run(body, func(t *testing.T) {
			var value map[string]any
			if err := decodeOptionalJSON(httptest.NewRequest("POST", "/", strings.NewReader(body)), &value); err == nil {
				t.Error("invalid body accepted")
			}
		})
	}
}
func TestMissingThumbnailIsListed(t *testing.T) {
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		return driveResponse(200, `{"files":[{"id":"image","name":"x.jpg","mimeType":"image/jpeg"}]}`), nil
	})
	result, err := drive.ListImages(t.Context(), "fake", "folder", 10, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Images) != 1 || result.Images[0].ThumbnailURL != "" {
		t.Fatalf("missing image: %+v", result)
	}
}
