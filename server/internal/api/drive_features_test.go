package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"golang.org/x/oauth2"
	"snapshare/server/internal/auth"
)

func TestFeaturePrivateNestedFolderBoundary(t *testing.T) {
	f := newAPIFixture(t, "download")
	token := (&oauth2.Token{AccessToken: "PRIVATE_TEST_ACCESS", RefreshToken: "PRIVATE_TEST_REFRESH", Expiry: time.Now().Add(time.Hour)}).WithExtra(map[string]any{"scope": driveReadScope})
	if err := f.server.saveDriveConsent(t.Context(), "owner", token); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(t.Context(), `UPDATE projects SET share_mode='private'`); err != nil {
		t.Fatal(err)
	}
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "Bearer PRIVATE_TEST_ACCESS" || r.URL.Query().Get("key") != "" {
			t.Errorf("private credential transport: %s", r.URL.Path)
		}
		switch {
		case r.URL.Query().Get("alt") == "media":
			return driveResponse(200, "private bytes"), nil
		case strings.HasSuffix(r.URL.Path, "/child"):
			return driveResponse(200, `{"name":"Session","mimeType":"application/vnd.google-apps.folder","parents":["folder123456"]}`), nil
		case strings.HasSuffix(r.URL.Path, "/foreign"):
			return driveResponse(200, `{"name":"Outside","mimeType":"application/vnd.google-apps.folder","parents":["outside-root"]}`), nil
		case strings.HasSuffix(r.URL.Path, "/image"):
			return driveResponse(200, `{"name":"image.jpg","mimeType":"image/jpeg","parents":["child"]}`), nil
		case strings.HasSuffix(r.URL.Path, "/root-image"):
			return driveResponse(200, `{"name":"root.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
		default:
			return driveResponse(200, `{"files":[{"id":"root-image","name":"root.jpg","mimeType":"image/jpeg","thumbnailLink":"https://lh3.googleusercontent.com/photo=s220","size":"50"},{"id":"child","name":"Session","mimeType":"application/vnd.google-apps.folder"}]}`), nil
		}
	})
	// 하위 폴더는 목록에 나오지 않는다.
	w := f.request("GET", "/api/s/testslug/files", "", f.cookie)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "/thumbnail?") || strings.Contains(w.Body.String(), "Session") || !strings.Contains(w.Body.String(), `"folders":[]`) {
		t.Fatal(w.Code, w.Body)
	}
	if strings.Contains(w.Body.String(), "PRIVATE_TEST_ACCESS") || strings.Contains(w.Body.String(), "googleusercontent") {
		t.Fatal("private credential/link leaked", w.Body)
	}
	// 경로로 하위 폴더를 직접 열 수도 없다 (소유자 포함).
	for _, path := range []string{"/files?path=child", "/files/image/raw?path=child", "/files/image/thumbnail?path=child", "/files?path=foreign", "/files/image/raw?path=foreign", "/files/image/raw", "/files?path=child/child"} {
		w := f.request("GET", "/api/s/testslug"+path, "", f.cookie)
		if w.Code != 404 && w.Code != 400 {
			t.Fatal("root escape", path, w.Code, w.Body)
		}
	}
	if w := f.request("GET", "/api/projects/"+f.project.ID+"/files?path=child", "", f.owner); w.Code != 404 {
		t.Fatal("owner opened a subfolder", w.Code)
	}
	if w := f.request("GET", "/api/s/testslug/files/root-image/raw", "", f.cookie); w.Code != 200 || w.Body.String() != "private bytes" {
		t.Fatal(w.Code, w.Body)
	}
	row, err := f.server.Store.DriveCredential(t.Context(), "owner")
	if err != nil || strings.Contains(row.EncryptedToken, "PRIVATE_TEST") {
		t.Fatal("unencrypted credential", err)
	}
	if w := f.request("DELETE", "/api/account/drive", "", f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", "/api/s/testslug/files", "", f.cookie); w.Code != 409 {
		t.Fatal("disconnect did not stop access", w.Code)
	}
}
func TestFeatureDisconnectCannotBeUndoneByTokenRefresh(t *testing.T) {
	f := newAPIFixture(t, "download")
	token := (&oauth2.Token{AccessToken: "expired", RefreshToken: "refresh", Expiry: time.Now().Add(-time.Hour)}).WithExtra(map[string]any{"scope": driveReadScope})
	if err := f.server.saveDriveConsent(t.Context(), "owner", token); err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{})
	release := make(chan struct{})
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		close(started)
		select {
		case <-release:
		case <-r.Context().Done():
			return nil, r.Context().Err()
		}
		resp := driveResponse(200, `{"access_token":"new-access","expires_in":3600,"token_type":"Bearer"}`)
		resp.Header.Set("Content-Type", "application/json")
		return resp, nil
	})
	result := make(chan error, 1)
	go func() { _, err := f.server.privateDriveAccess(t.Context(), "owner"); result <- err }()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("refresh did not begin")
	}
	if err := f.server.Store.DisconnectDrive(t.Context(), "owner"); err != nil {
		t.Fatal(err)
	}
	close(release)
	if err := <-result; err == nil {
		t.Fatal("disconnected refresh accepted")
	}
	c, err := f.server.Store.DriveCredential(t.Context(), "owner")
	if err != nil || c != nil {
		t.Fatal("refresh resurrected credential", err)
	}
}
func TestFeatureDelayedSelectionCannotCrossFolderReset(t *testing.T) {
	f := newAPIFixture(t, "select")
	started := make(chan struct{})
	release := make(chan struct{})
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, "/photo") {
			close(started)
			select {
			case <-release:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
			return driveResponse(200, `{"name":"old.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
		}
		if r.URL.Query().Get("q") != "" {
			return driveResponse(200, `{"files":[]}`), nil
		}
		return driveResponse(200, `{"name":"New folder","mimeType":"application/vnd.google-apps.folder"}`), nil
	})
	result := make(chan int, 1)
	go func() {
		result <- f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"photo","liked":true}`, f.cookie).Code
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("validation did not begin")
	}
	w := f.request("PATCH", "/api/projects/"+f.project.ID, `{"folderUrl":"newfolder123456","folderPolicy":"keep"}`, f.owner)
	close(release)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if status := <-result; status != 409 {
		t.Fatal("stale folder write accepted", status)
	}
}
func TestFeatureSealedTokensAreBoundToPurpose(t *testing.T) {
	sealed, err := auth.Seal([]byte("test-secret"), "drive:owner", []byte(`{"access_token":"secret"}`))
	if err != nil {
		t.Fatal(err)
	}
	plain, err := auth.Unseal([]byte("test-secret"), "drive:owner", sealed)
	if err != nil || !json.Valid(plain) {
		t.Fatal(err)
	}
	for _, purpose := range []string{"drive:another", "oauth-state"} {
		if _, err := auth.Unseal([]byte("test-secret"), purpose, sealed); err == nil {
			t.Fatal("cross-purpose token accepted")
		}
	}
	if _, err := auth.Unseal([]byte("other-secret"), "drive:owner", sealed); err == nil {
		t.Fatal("wrong encryption key accepted")
	}
}
