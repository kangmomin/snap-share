package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"snapshare/server/internal/store"
	"strings"
	"sync"
	"testing"

	"snapshare/server/internal/auth"
)

func fixtureSession(t *testing.T, f *apiFixture, id string) *http.Cookie {
	t.Helper()
	sid, err := f.server.Store.CreateSession(t.Context(), id, "Test browser")
	if err != nil {
		t.Fatal(err)
	}
	token, err := auth.IssueSessionToken(f.server.Cfg.AuthSecret, auth.SessionUser{ID: id, SessionID: sid})
	if err != nil {
		t.Fatal(err)
	}
	return &http.Cookie{Name: auth.SessionCookieName, Value: token}
}
func TestFeatureRevocableSessions(t *testing.T) {
	f := newAPIFixture(t, "select")
	second := fixtureSession(t, f, "owner")
	if w := f.request("GET", "/api/account/sessions", "", f.owner); w.Code != 200 || !strings.Contains(w.Body.String(), `"current":true`) {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("POST", "/api/auth/signout", "", f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", "/api/projects", "", f.owner); w.Code != 401 {
		t.Fatal("revoked JWT still works", w.Code)
	}
	if w := f.request("GET", "/api/projects", "", second); w.Code != 200 {
		t.Fatal("unrelated device revoked", w.Code)
	}
	if w := f.request("DELETE", "/api/account/sessions/all", "", second); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", "/api/projects", "", second); w.Code != 401 {
		t.Fatal("global revoke failed", w.Code)
	}
	legacy, _ := auth.IssueSessionToken(f.server.Cfg.AuthSecret, auth.SessionUser{ID: "owner"})
	if w := f.request("GET", "/api/projects", "", &http.Cookie{Name: auth.SessionCookieName, Value: legacy}); w.Code != 401 {
		t.Fatal("untracked legacy token accepted", w.Code)
	}
}
func TestFeatureViewerAndEditorPermissions(t *testing.T) {
	f := newAPIFixture(t, "select")
	_, err := f.db.Exec(t.Context(), `INSERT INTO "user"(id,email,"emailVerified") VALUES('viewer','viewer@example.test',now()),('unverified','unverified@example.test',NULL)`)
	if err != nil {
		t.Fatal(err)
	}
	base := "/api/projects/" + f.project.ID
	if w := f.request("POST", base+"/members", `{"email":"unverified@example.test","role":"viewer"}`, f.owner); w.Code != 409 {
		t.Fatal("unverified member accepted", w.Code, w.Body)
	}
	if w := f.request("POST", base+"/members", `{"email":"viewer@example.test","role":"viewer"}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	viewer := fixtureSession(t, f, "viewer")
	_, err = f.db.Exec(t.Context(), `INSERT INTO selections(project_id,code_id,drive_file_id,file_name,liked) VALUES($1::uuid,$2::uuid,'photo','a.jpg',true)`, f.project.ID, f.code.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{base, base + "/selections"} {
		w := f.request("GET", path, "", viewer)
		if w.Code != 200 || strings.Contains(w.Body.String(), f.code.Code) {
			t.Fatal("viewer secret/read policy", path, w.Code, w.Body)
		}
	}
	for _, path := range []string{base + "/codes", base + "/files/photo/raw", base + "/members", base + "/events"} {
		if w := f.request("GET", path, "", viewer); w.Code != 403 {
			t.Fatal("viewer elevated access", path, w.Code)
		}
	}
	if w := f.request("PATCH", base, `{"title":"changed"}`, viewer); w.Code != 403 {
		t.Fatal(w.Code)
	}
	if w := f.request("POST", base+"/members", `{"email":"viewer@example.test","role":"editor"}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w := f.request("PATCH", base, `{"folderUrl":"anotherfolder123","folderPolicy":"keep"}`, viewer); w.Code != 403 {
		t.Fatal("editor changed owner root", w.Code)
	}
	if w := f.request("PATCH", base, `{"title":"Editor title"}`, viewer); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
}
func TestFeatureAdmissionLimitIsAtomic(t *testing.T) {
	f := newAPIFixture(t, "select")
	if _, err := f.db.Exec(t.Context(), `UPDATE share_codes SET max_uses=1 WHERE id=$1::uuid`, f.code.ID); err != nil {
		t.Fatal(err)
	}
	results := make(chan int, 2)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- f.request("POST", "/api/s/testslug/verify", `{"code":"TEST-CODE"}`, nil).Code
		}()
	}
	wg.Wait()
	close(results)
	ok, denied := 0, 0
	for status := range results {
		if status == 200 {
			ok++
		} else if status == 401 {
			denied++
		}
	}
	if ok != 1 || denied != 1 {
		t.Fatalf("admissions ok=%d denied=%d", ok, denied)
	}
	if w := f.request("POST", "/api/s/testslug/verify", `{"code":"TEST-CODE"}`, f.cookie); w.Code != 200 {
		t.Fatal("same session consumed another admission", w.Code, w.Body)
	}
	var count int
	if err := f.db.QueryRow(t.Context(), `SELECT use_count FROM share_codes WHERE id=$1::uuid`, f.code.ID).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}
func TestFeatureSelectionLimitAndSubmit(t *testing.T) {
	f := newAPIFixture(t, "select")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		return driveResponse(200, `{"name":"photo.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
	})
	if _, err := f.db.Exec(t.Context(), `UPDATE share_codes SET max_selections=1 WHERE id=$1::uuid`, f.code.ID); err != nil {
		t.Fatal(err)
	}
	results := make(chan int, 2)
	var wg sync.WaitGroup
	for _, id := range []string{"first", "second"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- f.request("POST", "/api/s/testslug/selections", fmt.Sprintf(`{"driveFileId":%q,"liked":true}`, id), f.cookie).Code
		}()
	}
	wg.Wait()
	close(results)
	ok, denied := 0, 0
	for status := range results {
		if status == 200 {
			ok++
		} else if status == 409 {
			denied++
		}
	}
	if ok != 1 || denied != 1 {
		t.Fatalf("selection limit %d %d", ok, denied)
	}
	body := fmt.Sprintf(`{"codeId":%q,"folderVersion":1}`, f.code.ID)
	for range 2 {
		if w := f.request("POST", "/api/s/testslug/submit", body, f.cookie); w.Code != 200 {
			t.Fatal(w.Code, w.Body)
		}
	}
	if w := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"first","liked":false}`, f.cookie); w.Code != 409 {
		t.Fatal("submitted code writable", w.Code, w.Body)
	}
	var events int
	if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM project_events WHERE kind='submitted'`).Scan(&events); err != nil || events != 1 {
		t.Fatal("duplicate submission event", events, err)
	}
	if w := f.request("POST", "/api/projects/"+f.project.ID+"/codes/"+f.code.ID+"/reopen", "{}", f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("POST", "/api/s/testslug/selections", `{"driveFileId":"first","liked":false}`, f.cookie); w.Code != 200 {
		t.Fatal("reopen failed", w.Code, w.Body)
	}
	if _, err := f.db.Exec(t.Context(), `UPDATE projects SET selection_deadline=now()-interval '1 second'`); err != nil {
		t.Fatal(err)
	}
	if w := f.request("POST", "/api/s/testslug/submit", body, f.cookie); w.Code != 409 {
		t.Fatal("deadline ignored", w.Code)
	}
}
func TestFeatureTrashRestoreAndAccountDeletion(t *testing.T) {
	f := newAPIFixture(t, "select")
	base := "/api/projects/" + f.project.ID
	if w := f.request("DELETE", base, "", f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("PATCH", base, `{"lifecycle":"active","sharingPaused":false}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", "/api/s/testslug/selections", "", f.cookie); w.Code != 401 {
		t.Fatal("restore revived old code", w.Code, w.Body)
	}
	if w := f.request("GET", "/api/account/export", "", f.owner); w.Code != 200 || strings.Contains(w.Body.String(), f.code.Code) {
		t.Fatal("account export", w.Code, w.Body)
	}
	if w := f.request("DELETE", "/api/account", `{"confirmation":"no"}`, f.owner); w.Code != 400 {
		t.Fatal(w.Code)
	}
	if w := f.request("DELETE", "/api/account", `{"confirmation":"DELETE"}`, f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	var count int
	if err := f.db.QueryRow(context.Background(), `SELECT count(*) FROM projects`).Scan(&count); err != nil || count != 0 {
		t.Fatal("account cascade", count, err)
	}
	if w := f.request("GET", "/api/projects", "", f.owner); w.Code != 401 {
		t.Fatal("deleted account session active", w.Code)
	}
}

func TestFeatureBatchPoliciesAndFolderReset(t *testing.T) {
	f := newAPIFixture(t, "select")
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("q") != "" {
			return driveResponse(200, `{"files":[]}`), nil
		}
		return driveResponse(200, `{"name":"Folder","mimeType":"application/vnd.google-apps.folder"}`), nil
	})
	base := "/api/projects/" + f.project.ID
	w := f.request("POST", base+"/codes/batch", `{"recipients":["Alice","Bob"],"allowDownload":true,"maxUses":2,"maxSelections":3}`, f.owner)
	var batch []store.ShareCode
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &batch) != nil || len(batch) != 2 || batch[0].AllowDownload == nil || !*batch[0].AllowDownload {
		t.Fatal(w.Code, w.Body)
	}
	w = f.request("POST", base+"/codes/revoke", fmt.Sprintf(`{"codeIds":[%q,"ffffffff-ffff-4fff-8fff-ffffffffffff"]}`, batch[0].ID), f.owner)
	if w.Code != 409 {
		t.Fatal("invalid batch did not fail", w.Code)
	}
	active, err := f.server.Store.ActiveGuestCode(t.Context(), f.project.ID, batch[0].ID)
	if err != nil || active == nil {
		t.Fatal("partial revoke committed", err)
	}
	if _, err := f.db.Exec(t.Context(), `INSERT INTO selections(project_id,code_id,drive_file_id,file_name,liked) VALUES($1::uuid,$2::uuid,'one','old.jpg',true),($1::uuid,$2::uuid,'two','old2.jpg',true)`, f.project.ID, f.code.ID); err != nil {
		t.Fatal(err)
	}
	w = f.request("PATCH", base+"/codes/"+f.code.ID, `{"maxSelections":1}`, f.owner)
	if w.Code != 409 {
		t.Fatal("policy below current usage accepted", w.Code, w.Body)
	}
	w = f.request("PATCH", base, `{"folderUrl":"newfolder1234"}`, f.owner)
	if w.Code != 409 {
		t.Fatal("implicit folder replacement", w.Code, w.Body)
	}
	w = f.request("PATCH", base, `{"folderUrl":"newfolder1234","folderPolicy":"reset"}`, f.owner)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	var count int
	if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM selections`).Scan(&count); err != nil || count != 0 {
		t.Fatal("reset retained evaluations", count, err)
	}
	if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM share_codes WHERE revoked_at IS NULL`).Scan(&count); err != nil || count != 0 {
		t.Fatal("reset retained codes", count, err)
	}
	w = f.request("POST", base+"/duplicate", "{}", f.owner)
	var copy store.Project
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &copy) != nil || copy.ID == f.project.ID || copy.FolderID != "newfolder1234" || copy.Purpose != "select" {
		t.Fatal("duplicate config", w.Code, w.Body)
	}
	if err := f.db.QueryRow(t.Context(), `SELECT count(*) FROM share_codes WHERE project_id=$1::uuid`, copy.ID).Scan(&count); err != nil || count != 0 {
		t.Fatal("duplicate copied codes", count, err)
	}
	if w = f.request("PUT", base+"/favorite", `{"favorite":true}`, f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	w = f.request("GET", "/api/projects", "", f.owner)
	if !strings.Contains(w.Body.String(), `"favorite":true`) {
		t.Fatal("favorite not listed", w.Body)
	}
	w = f.request("PATCH", base, `{"sharingPaused":true}`, f.owner)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if w = f.request("GET", "/api/s/testslug/files", "", f.cookie); w.Code != 403 {
		t.Fatal("paused guest admitted", w.Code, w.Body)
	}
}
