package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestIndependentProjectPermissions(t *testing.T) {
	f := newAPIFixture(t, "select")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("alt") == "media" {
			return driveResponse(200, "image bytes"), nil
		}
		return driveResponse(200, `{"name":"photo.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
	})
	base := "/api/projects/" + f.project.ID
	for _, permissions := range []struct{ selectFiles, download bool }{{true, true}, {false, true}, {true, false}} {
		body := fmt.Sprintf(`{"allowSelection":%t,"allowDownload":%t}`, permissions.selectFiles, permissions.download)
		w := f.request("PATCH", base, body, f.owner)
		var p map[string]any
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &p) != nil || p["allowSelection"] != permissions.selectFiles || p["allowDownload"] != permissions.download {
			t.Fatalf("independent permissions %s: %d %s", body, w.Code, w.Body)
		}
		w = f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"photo","liked":true}`, f.cookie)
		if (w.Code == 200) != permissions.selectFiles {
			t.Fatalf("selection permission %v: %d %s", permissions, w.Code, w.Body)
		}
		w = f.request("GET", "/api/s/testslug/files/photo/raw", "", f.cookie)
		if (w.Code == 200) != permissions.download {
			t.Fatalf("download permission %v: %d %s", permissions, w.Code, w.Body)
		}
	}
	if w := f.request("PATCH", base, `{"allowSelection":false,"allowDownload":false}`, f.owner); w.Code != 400 {
		t.Fatalf("project without a permission accepted: %d %s", w.Code, w.Body)
	}
	if w := f.request("GET", base+"/selections", "", f.owner); w.Code != 200 || !containsJSONSelection(w.Body.Bytes(), "photo") {
		t.Fatalf("permission transition lost saved evaluations: %d %s", w.Code, w.Body)
	}
}

func containsJSONSelection(body []byte, id string) bool {
	var result struct {
		Rows []struct {
			DriveFileID string `json:"driveFileId"`
		} `json:"rows"`
	}
	if json.Unmarshal(body, &result) != nil {
		return false
	}
	for _, row := range result.Rows {
		if row.DriveFileID == id {
			return true
		}
	}
	return false
}

func TestCodePermissionsCannotExceedProjectPermissions(t *testing.T) {
	f := newAPIFixture(t, "select")
	base := "/api/projects/" + f.project.ID
	code := base + "/codes/" + f.code.ID
	if w := f.request("PATCH", code, `{"allowSelection":false,"allowDownload":true}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	w := f.request("GET", "/api/s/testslug", "", f.cookie)
	var meta struct {
		Guest struct {
			AllowSelection bool `json:"allowSelection"`
			AllowDownload  bool `json:"allowDownload"`
		} `json:"guest"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &meta) != nil || meta.Guest.AllowSelection || meta.Guest.AllowDownload {
		t.Fatal("code exceeded project cap", w.Code, w.Body)
	}
	if w := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"photo","liked":true}`, f.cookie); w.Code != 403 {
		t.Fatal("selection-disabled code accepted", w.Code, w.Body)
	}
	if w := f.request("PATCH", base, `{"allowDownload":true}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	w = f.request("GET", "/api/s/testslug", "", f.cookie)
	if json.Unmarshal(w.Body.Bytes(), &meta) != nil || meta.Guest.AllowSelection || !meta.Guest.AllowDownload {
		t.Fatal("independent code policy not restored", w.Code, w.Body)
	}
}

func TestPermissionMigrationPreservesCodeAccess(t *testing.T) {
	f := newAPIFixture(t, "download")
	if _, err := f.db.Exec(t.Context(), `DROP SCHEMA public CASCADE; CREATE SCHEMA public`); err != nil {
		t.Fatal(err)
	}
	before := migrationFiles(t)
	for name := range before {
		if name >= "migrations/0004" {
			delete(before, name)
		}
	}
	if err := f.server.Store.Migrate(t.Context(), before); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(t.Context(), `INSERT INTO "user"(id) VALUES('owner');
INSERT INTO projects(user_id,title,folder_id,slug,purpose) VALUES
 ('owner','select-exception','folder','select-exception','select'),
 ('owner','select-normal','folder','select-normal','select'),
 ('owner','download','folder','download','download');
INSERT INTO share_codes(project_id,code,allow_download)
 SELECT p.id,p.slug||'-'||flags.label,flags.allowed FROM projects p
 CROSS JOIN (VALUES ('default',NULL::boolean),('denied',false)) flags(label,allowed);
INSERT INTO share_codes(project_id,code,allow_download,expires_at)
 SELECT id,'expired-exception',true,now()-interval '1 day' FROM projects WHERE slug='select-exception'`); err != nil {
		t.Fatal(err)
	}
	read := func(expression string) map[string]bool {
		t.Helper()
		rows, err := f.db.Query(t.Context(), `SELECT c.code,`+expression+` FROM share_codes c JOIN projects p ON p.id=c.project_id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		values := map[string]bool{}
		for rows.Next() {
			var code string
			var allowed bool
			if err := rows.Scan(&code, &allowed); err != nil {
				t.Fatal(err)
			}
			values[code] = allowed
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return values
	}
	want := read(`coalesce(c.allow_download,p.purpose='download')`)
	if err := f.server.Store.Migrate(t.Context(), migrationFiles(t)); err != nil {
		t.Fatal(err)
	}
	got := read(`p.allow_download AND coalesce(c.allow_download,true)`)
	for code, allowed := range want {
		if got[code] != allowed {
			t.Fatalf("migration changed %s: %t -> %t", code, allowed, got[code])
		}
	}
	for _, slug := range []string{"select-exception", "select-normal", "download"} {
		p, err := f.server.Store.GetProjectBySlug(t.Context(), slug)
		if err != nil || p == nil || p.AllowSelection != strings.HasPrefix(slug, "select") || p.AllowDownload != (slug != "select-normal") {
			t.Fatalf("migration project %s: %+v %v", slug, p, err)
		}
	}
}

func TestSelectionWaitingOnDriveRechecksIndependentPermission(t *testing.T) {
	for _, scope := range []string{"project", "code"} {
		t.Run(scope, func(t *testing.T) {
			f := newAPIFixture(t, "select")
			entered, release := make(chan struct{}), make(chan struct{})
			var once sync.Once
			unblock := func() { once.Do(func() { close(release) }) }
			t.Cleanup(unblock)
			fakeDrive(t, func(r *http.Request) (*http.Response, error) {
				close(entered)
				select {
				case <-release:
				case <-r.Context().Done():
					return nil, r.Context().Err()
				}
				return driveResponse(200, `{"name":"photo.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
			})
			result := make(chan *httptest.ResponseRecorder, 1)
			go func() {
				result <- f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"photo","liked":true}`, f.cookie)
			}()
			select {
			case <-entered:
			case <-time.After(3 * time.Second):
				t.Fatal("selection validation did not start")
			}
			path := "/api/projects/" + f.project.ID
			patch := `{"allowSelection":false,"allowDownload":true}`
			if scope == "code" {
				path += "/codes/" + f.code.ID
				patch = `{"allowSelection":false}`
			}
			if w := f.request("PATCH", path, patch, f.owner); w.Code != 200 {
				t.Fatal(w.Code, w.Body)
			}
			unblock()
			select {
			case w := <-result:
				if w.Code != 409 || !strings.Contains(w.Body.String(), "SELECTIONS_LOCKED") {
					t.Fatal("stale selection authorized", w.Code, w.Body)
				}
			case <-time.After(3 * time.Second):
				t.Fatal("selection request did not finish")
			}
			var count int
			if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM selections`).Scan(&count); err != nil || count != 0 {
				t.Fatal("stale evaluation saved", count, err)
			}
		})
	}
}

func TestCreateProjectWithIndependentPermissions(t *testing.T) {
	f := newAPIFixture(t, "download")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("q") != "" {
			return driveResponse(200, `{"files":[]}`), nil
		}
		return driveResponse(200, `{"id":"folder123456","name":"folder","mimeType":"application/vnd.google-apps.folder"}`), nil
	})
	for _, permissions := range []struct{ selection, download bool }{{true, true}, {true, false}, {false, true}, {false, false}} {
		body := fmt.Sprintf(`{"title":"Independent","folderUrl":"folder123456","allowSelection":%t,"allowDownload":%t}`, permissions.selection, permissions.download)
		w := f.request("POST", "/api/projects", body, f.owner)
		if !permissions.selection && !permissions.download {
			if w.Code != 400 {
				t.Fatal(w.Code, w.Body)
			}
			continue
		}
		var created struct {
			AllowSelection bool `json:"allowSelection"`
			AllowDownload  bool `json:"allowDownload"`
		}
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &created) != nil || created.AllowSelection != permissions.selection || created.AllowDownload != permissions.download {
			t.Fatal(w.Code, w.Body)
		}
	}
}
