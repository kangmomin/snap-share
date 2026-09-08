package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"snapshare/server/internal/store"
)

func TestDownloadSessionConfirmationWaitsForClientAndBlocksAdmission(t *testing.T) {
	f := newAPIFixture(t, "download")
	base := "/api/projects/" + f.project.ID
	const guest = "/api/s/testslug/downloads"
	w := f.request("POST", guest, "{}", f.cookie)
	var job struct {
		ID string `json:"id"`
	}
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &job) != nil || job.ID == "" {
		t.Fatal(w.Code, w.Body)
	}
	permissions := `{"allowSelection":true,"allowDownload":false}`
	w = f.request("PATCH", base, permissions, f.owner)
	if w.Code != 409 || !strings.Contains(w.Body.String(), `"activeDownloads":1`) {
		t.Fatal("confirmation missing", w.Code, w.Body)
	}
	if w := f.request("PATCH", base, `{"title":"safe rename","allowDownload":true}`, f.owner); w.Code != 200 {
		t.Fatal("unchanged permission or rename interrupted download", w.Code, w.Body)
	}
	if w := f.request("PATCH", guest+"/"+job.ID, "{}", f.cookie); w.Code != 200 {
		t.Fatal("unconfirmed change cancelled download", w.Code, w.Body)
	}
	// A job ID alone is insufficient, even for the project owner on another scope.
	if w := f.request("DELETE", base+"/downloads/"+job.ID, "", f.owner); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("PATCH", guest+"/"+job.ID, "{}", f.cookie); w.Code != 200 {
		t.Fatal("different actor terminated job", w.Code, w.Body)
	}
	result := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		result <- f.request("PATCH", base, `{"allowSelection":true,"allowDownload":false,"interruptDownloads":true}`, f.owner)
	}()
	waitFor(t, func() bool {
		var pending bool
		err := f.db.QueryRow(t.Context(), `SELECT EXISTS(SELECT 1 FROM permission_transitions WHERE project_id=$1::uuid)`, f.project.ID).Scan(&pending)
		return err == nil && pending
	})
	if w := f.request("POST", guest, "{}", f.cookie); w.Code != 409 || !strings.Contains(w.Body.String(), "PERMISSIONS_CHANGING") {
		t.Fatal("download admitted during transition", w.Code, w.Body)
	}
	if w := f.request("PATCH", guest+"/"+job.ID, "{}", f.cookie); w.Code != 409 {
		t.Fatal("cancelled job renewed", w.Code, w.Body)
	}
	p, err := f.server.Store.GetProject(t.Context(), f.project.ID, "owner")
	if err != nil || !p.AllowDownload || p.AllowSelection {
		t.Fatal("permissions changed before cancellation ACK", p, err)
	}
	if w := f.request("DELETE", guest+"/"+job.ID, "", f.cookie); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	select {
	case w := <-result:
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"allowDownload":false`) {
			t.Fatal(w.Code, w.Body)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("permission transition did not finish after ACK")
	}
	if w := f.request("POST", guest, "{}", f.cookie); w.Code != 403 {
		t.Fatal("download admitted after permission removal", w.Code, w.Body)
	}
}

func waitFor(t *testing.T, predicate func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !predicate() {
		if time.Now().After(deadline) {
			t.Fatal("condition not observed before deadline")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

type heldDownloadBody struct {
	first        *strings.Reader
	ctx          context.Context
	closing      chan struct{}
	releaseClose <-chan struct{}
	once         sync.Once
}

func (b *heldDownloadBody) Read(p []byte) (int, error) {
	if b.first.Len() > 0 {
		return b.first.Read(p)
	}
	<-b.ctx.Done()
	return 0, b.ctx.Err()
}

func (b *heldDownloadBody) Close() error {
	b.once.Do(func() { close(b.closing) })
	<-b.releaseClose
	return nil
}

func TestPermissionChangeStopsOtherServerStreamBeforeCommitting(t *testing.T) {
	f := newAPIFixture(t, "download")
	closing, releaseClose := make(chan struct{}), make(chan struct{})
	var releaseOnce sync.Once
	release := func() { releaseOnce.Do(func() { close(releaseClose) }) }
	t.Cleanup(release)
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("alt") == "media" {
			return &http.Response{StatusCode: 200, Header: make(http.Header), Body: &heldDownloadBody{first: strings.NewReader(strings.Repeat("x", 64*1024)), ctx: r.Context(), closing: closing, releaseClose: releaseClose}}, nil
		}
		return driveResponse(200, `{"name":"photo.jpg","mimeType":"image/jpeg","parents":["folder123456"]}`), nil
	})
	// A separate API instance proves cancellation is coordinated by PostgreSQL.
	other := &Server{Cfg: f.server.Cfg, Store: f.server.Store}
	mux := http.NewServeMux()
	other.Register(mux)
	httpServer := httptest.NewServer(mux)
	t.Cleanup(httpServer.Close)
	client := &http.Client{Transport: &http.Transport{}, Timeout: 5 * time.Second}
	defer client.CloseIdleConnections()
	request, _ := http.NewRequest("GET", httpServer.URL+"/api/s/testslug/files/photo/preview", nil)
	request.AddCookie(f.cookie)
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		t.Fatal(response.StatusCode)
	}
	if _, err := io.ReadFull(response.Body, make([]byte, 16)); err != nil {
		t.Fatal(err)
	}
	base := "/api/projects/" + f.project.ID
	w := f.request("PATCH", base, `{"allowSelection":true,"allowDownload":false}`, f.owner)
	if w.Code != 409 || !strings.Contains(w.Body.String(), `"activeDownloads":1`) {
		t.Fatal("direct preview stream was not tracked", w.Code, w.Body)
	}
	result := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		result <- f.request("PATCH", base, `{"allowSelection":true,"allowDownload":false,"interruptDownloads":true}`, f.owner)
	}()
	select {
	case <-closing:
	case <-time.After(3 * time.Second):
		t.Fatal("other server did not close upstream")
	}
	p, err := f.server.Store.GetProject(t.Context(), f.project.ID, "owner")
	if err != nil || !p.AllowDownload {
		t.Fatal("permission committed before upstream closed", p, err)
	}
	release()
	select {
	case w := <-result:
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("permission change did not finish")
	}
	_, err = io.Copy(io.Discard, response.Body)
	if err == nil {
		t.Fatal("interrupted transfer appeared complete")
	}
}

type cancellingDeadlineWriter struct {
	*httptest.ResponseRecorder
	cancel context.CancelFunc
	writes int
}

func (w *cancellingDeadlineWriter) SetWriteDeadline(time.Time) error { w.cancel(); return nil }
func (w *cancellingDeadlineWriter) Write(p []byte) (int, error) {
	w.writes++
	return w.ResponseRecorder.Write(p)
}

func TestDownloadWriterCancellationWhileSettingDeadlinePreventsWrite(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	response := &cancellingDeadlineWriter{ResponseRecorder: httptest.NewRecorder(), cancel: cancel}
	writer := downloadWriter{Writer: response, controller: http.NewResponseController(response), ctx: ctx}
	if n, err := writer.Write([]byte("must not be delivered")); n != 0 || err != context.Canceled || response.writes != 0 {
		t.Fatalf("cancelled write escaped: n=%d err=%v writes=%d", n, err, response.writes)
	}
}

func beginFixtureDownload(t *testing.T, f *apiFixture) string {
	t.Helper()
	w := f.request("POST", "/api/s/testslug/downloads", "{}", f.cookie)
	var job struct {
		ID string `json:"id"`
	}
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &job) != nil || job.ID == "" {
		t.Fatal(w.Code, w.Body)
	}
	return job.ID
}

func TestInvalidPermissionPatchDoesNotInterruptDownloads(t *testing.T) {
	f := newAPIFixture(t, "download")
	job := beginFixtureDownload(t, f)
	if _, err := f.db.Exec(t.Context(), `INSERT INTO selections(project_id,code_id,drive_file_id,file_name,liked) VALUES($1::uuid,$2::uuid,'a','a.jpg',true),($1::uuid,$2::uuid,'b','b.jpg',true)`, f.project.ID, f.code.ID); err != nil {
		t.Fatal(err)
	}
	w := f.request("PATCH", "/api/projects/"+f.project.ID+"/codes/"+f.code.ID, `{"allowDownload":false,"maxSelections":1,"interruptDownloads":true}`, f.owner)
	if w.Code != 409 || !strings.Contains(w.Body.String(), "LIMIT_BELOW_CURRENT_SELECTIONS") {
		t.Fatal(w.Code, w.Body)
	}
	folder := "newfolder123456"
	allowed := true
	_, err := f.server.Store.UpdateProject(t.Context(), f.project.ID, "owner", store.UpdateProjectInput{FolderID: &folder, AllowSelection: &allowed, InterruptDownloads: true})
	if err != store.PolicyError("FOLDER_POLICY_REQUIRED") {
		t.Fatal(err)
	}
	if w := f.request("PATCH", "/api/s/testslug/downloads/"+job, "{}", f.cookie); w.Code != 200 {
		t.Fatal("invalid input interrupted download", w.Code, w.Body)
	}
}

func TestPermissionTransitionRechecksActorAfterDownloadStops(t *testing.T) {
	for _, scope := range []string{"project", "code"} {
		for _, revocation := range []string{"member", "session"} {
			t.Run(scope+"/"+revocation, func(t *testing.T) {
				f := newAPIFixture(t, "download")
				if _, err := f.db.Exec(t.Context(), `INSERT INTO "user"(id) VALUES('editor');`); err != nil {
					t.Fatal(err)
				}
				if _, err := f.db.Exec(t.Context(), `INSERT INTO project_members(project_id,user_id,role) VALUES($1::uuid,'editor','editor')`, f.project.ID); err != nil {
					t.Fatal(err)
				}
				editor := fixtureSession(t, f, "editor")
				job := beginFixtureDownload(t, f)
				path := "/api/projects/" + f.project.ID
				if scope == "code" {
					path += "/codes/" + f.code.ID
				}
				result := make(chan *httptest.ResponseRecorder, 1)
				go func() {
					result <- f.request("PATCH", path, `{"allowSelection":true,"interruptDownloads":true}`, editor)
				}()
				waitFor(t, func() bool {
					var pending bool
					err := f.db.QueryRow(t.Context(), `SELECT EXISTS(SELECT 1 FROM permission_transitions WHERE project_id=$1::uuid)`, f.project.ID).Scan(&pending)
					return err == nil && pending
				})
				if revocation == "member" {
					if err := f.server.Store.RemoveMember(t.Context(), f.project.ID, "editor"); err != nil {
						t.Fatal(err)
					}
				} else if err := f.server.Store.RevokeSessions(t.Context(), "editor", ""); err != nil {
					t.Fatal(err)
				}
				if w := f.request("DELETE", "/api/s/testslug/downloads/"+job, "", f.cookie); w.Code != 204 {
					t.Fatal(w.Code, w.Body)
				}
				select {
				case w := <-result:
					expected := 403
					if revocation == "session" {
						expected = 401
					}
					if w.Code != expected {
						t.Fatal("revoked actor committed permission change", w.Code, w.Body)
					}
				case <-time.After(3 * time.Second):
					t.Fatal("change did not finish")
				}
				p, err := f.server.Store.GetProject(t.Context(), f.project.ID, "owner")
				if err != nil || p.AllowSelection {
					t.Fatal("project changed", p, err)
				}
				var codeSelection *bool
				if err := f.db.QueryRow(t.Context(), `SELECT allow_selection FROM share_codes WHERE id=$1::uuid`, f.code.ID).Scan(&codeSelection); err != nil || codeSelection != nil {
					t.Fatal("code changed", codeSelection, err)
				}
			})
		}
	}
}

func TestCodePermissionChangeStopsOnlyTargetCodeAndExpiredJobsCannotRenew(t *testing.T) {
	f := newAPIFixture(t, "download")
	job := beginFixtureDownload(t, f)
	other, err := f.server.Store.IssueCode(t.Context(), f.project.ID, "OTHER", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	actor := store.DownloadActor{CodeID: other.ID}
	otherJob, err := f.server.Store.BeginDownload(t.Context(), f.project.ID, actor, "session", "")
	if err != nil {
		t.Fatal(err)
	}
	path := "/api/projects/" + f.project.ID + "/codes/" + f.code.ID
	if w := f.request("PATCH", path, `{"allowDownload":false}`, f.owner); w.Code != 409 || !strings.Contains(w.Body.String(), `"activeDownloads":1`) {
		t.Fatal(w.Code, w.Body)
	}
	result := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		result <- f.request("PATCH", path, `{"allowDownload":false,"interruptDownloads":true}`, f.owner)
	}()
	waitFor(t, func() bool {
		var pending bool
		err := f.db.QueryRow(t.Context(), `SELECT EXISTS(SELECT 1 FROM permission_transitions WHERE project_id=$1::uuid)`, f.project.ID).Scan(&pending)
		return err == nil && pending
	})
	if _, err := f.server.Store.RenewDownload(t.Context(), f.project.ID, otherJob.ID, actor); err != nil {
		t.Fatal("unrelated code cancelled", err)
	}
	if w := f.request("DELETE", "/api/s/testslug/downloads/"+job, "", f.cookie); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	select {
	case w := <-result:
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("unrelated download blocked change")
	}
	if _, err := f.db.Exec(t.Context(), `UPDATE download_jobs SET expires_at=now()-interval '1 second' WHERE id=$1::uuid`, otherJob.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.server.Store.RenewDownload(t.Context(), f.project.ID, otherJob.ID, actor); err != store.PolicyError("DOWNLOAD_CANCELLED") {
		t.Fatal("expired job renewed", err)
	}
	if w := f.request("PATCH", "/api/projects/"+f.project.ID, `{"allowSelection":true}`, f.owner); w.Code != 200 {
		t.Fatal("expired job blocked permission change", w.Code, w.Body)
	}
}
