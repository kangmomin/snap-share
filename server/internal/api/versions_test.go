package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// versionDrive 는 루트(folder123456) 아래에 하위 폴더 retouch1 을 두고,
// 외부 폴더 externalfolder1 을 별도 링크 버전으로 쓰는 가짜 Drive 다.
func versionDrive(t *testing.T, listed *[]string) {
	fakeDrive(t, func(r *http.Request) (*http.Response, error) {
		path := r.URL.Path
		if strings.HasSuffix(path, "/drive/v3/files") {
			q := r.URL.Query().Get("q")
			*listed = append(*listed, q)
			switch {
			case strings.Contains(q, "'folder123456' in parents"):
				return driveResponse(200, `{"files":[{"id":"retouch1","name":"1차 보정","mimeType":"application/vnd.google-apps.folder"},{"id":"root1","name":"a.jpg","mimeType":"image/jpeg"}]}`), nil
			case strings.Contains(q, "'externalfolder1' in parents"), strings.Contains(q, "'retouch1' in parents"):
				return driveResponse(200, `{"files":[{"id":"edit1","name":"a-edit.jpg","mimeType":"image/jpeg","size":"3"}]}`), nil
			}
			return driveResponse(200, `{"files":[]}`), nil
		}
		id := path[strings.LastIndex(path, "/")+1:]
		switch id {
		case "externalfolder1":
			return driveResponse(200, `{"id":"externalfolder1","name":"보정","mimeType":"application/vnd.google-apps.folder"}`), nil
		case "retouch1":
			return driveResponse(200, `{"id":"retouch1","name":"1차 보정","mimeType":"application/vnd.google-apps.folder","parents":["folder123456"]}`), nil
		case "otherfolder1":
			return driveResponse(200, `{"id":"otherfolder1","name":"남의 폴더","mimeType":"application/vnd.google-apps.folder","parents":["elsewhere"]}`), nil
		case "edit1":
			if r.URL.Query().Get("alt") == "media" {
				return driveResponse(200, "img"), nil
			}
			return driveResponse(200, `{"id":"edit1","name":"a-edit.jpg","mimeType":"image/jpeg","size":"3","parents":["externalfolder1","retouch1"]}`), nil
		}
		return driveResponse(404, `{}`), nil
	})
}

func createVersion(t *testing.T, f *apiFixture, body string) map[string]any {
	t.Helper()
	w := f.request("POST", "/api/projects/"+f.project.ID+"/versions", body, f.owner)
	if w.Code != 201 {
		t.Fatal(w.Code, w.Body)
	}
	var v map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestIntegrationVersionsSwapDriveRootAndRespectPublishing(t *testing.T) {
	f := newAPIFixture(t, "download")
	var listed []string
	versionDrive(t, &listed)
	base := "/api/projects/" + f.project.ID

	link := createVersion(t, f, `{"name":" 1차 보정 ","source":"link","folderUrl":"https://drive.google.com/drive/folders/externalfolder1"}`)
	if link["name"] != "1차 보정" || link["folderId"] != "externalfolder1" || link["published"] != true {
		t.Fatal(link)
	}
	if w := f.request("POST", base+"/versions", `{"name":"남의 폴더","source":"subfolder","folderId":"otherfolder1"}`, f.owner); w.Code != 404 {
		t.Fatal("non-child subfolder accepted", w.Code, w.Body)
	}
	sub := createVersion(t, f, `{"name":"2차 보정","source":"subfolder","folderId":"retouch1","published":false}`)

	// 게스트 메타에는 공개 버전만, 폴더 ID 없이 노출된다.
	meta := f.request("GET", "/api/s/testslug", "", f.cookie).Body.String()
	if !strings.Contains(meta, `"primaryVersionName":"셀렉"`) || !strings.Contains(meta, link["id"].(string)) || strings.Contains(meta, sub["id"].(string)) || strings.Contains(meta, "externalfolder1") {
		t.Fatal(meta)
	}

	listed = nil
	w := f.request("GET", "/api/s/testslug/files?version="+link["id"].(string), "", f.cookie)
	if w.Code != 200 || len(listed) == 0 || !strings.Contains(listed[0], "'externalfolder1' in parents") {
		t.Fatal(w.Code, w.Body, listed)
	}
	if !strings.Contains(w.Body.String(), "version="+link["id"].(string)) {
		t.Fatal("file URLs lost the version", w.Body)
	}
	if w := f.request("GET", "/api/s/testslug/files?version="+sub["id"].(string), "", f.cookie); w.Code != 404 {
		t.Fatal("guest listed unpublished version", w.Code)
	}
	if w := f.request("GET", base+"/files?version="+sub["id"].(string), "", f.owner); w.Code != 200 {
		t.Fatal("owner cannot preview draft version", w.Code, w.Body)
	}
	if w := f.request("GET", "/api/s/testslug/files/edit1/raw?version="+link["id"].(string), "", f.cookie); w.Code != 200 {
		t.Fatal("guest download on version", w.Code, w.Body)
	}
	if w := f.request("PATCH", base+"/versions/"+link["id"].(string), `{"allowDownload":false}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", "/api/s/testslug/files/edit1/raw?version="+link["id"].(string), "", f.cookie); w.Code != 403 {
		t.Fatal("version download restriction ignored", w.Code)
	}
	// 버전 폴더의 파일을 버전 없이 요청하면 기본 폴더 기준으로 거부된다.
	if w := f.request("GET", "/api/s/testslug/files/edit1/raw", "", f.cookie); w.Code != 404 {
		t.Fatal("version file served from primary root", w.Code)
	}

	if w := f.request("PATCH", base+"/versions/primary", `{"name":"원본 셀렉"}`, f.owner); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if w := f.request("GET", base+"/versions", "", f.owner); !strings.Contains(w.Body.String(), `"primaryName":"원본 셀렉"`) {
		t.Fatal(w.Body)
	}
	if w := f.request("DELETE", base+"/versions/"+link["id"].(string), "", f.owner); w.Code != 204 {
		t.Fatal(w.Code)
	}
	if w := f.request("GET", "/api/s/testslug/files?version="+link["id"].(string), "", f.cookie); w.Code != 404 {
		t.Fatal("deleted version still served", w.Code)
	}
}

func TestIntegrationVersionsAreScopedToProjectAndEditors(t *testing.T) {
	f := newAPIFixture(t, "download")
	var listed []string
	versionDrive(t, &listed)
	v := createVersion(t, f, `{"name":"1차 보정","source":"link","folderUrl":"externalfolder1"}`)
	other, err := f.server.Store.CreateProject(t.Context(), "owner", "Other", "folder123456", "download", "otherslug")
	if err != nil {
		t.Fatal(err)
	}
	if w := f.request("GET", "/api/projects/"+other.ID+"/files?version="+v["id"].(string), "", f.owner); w.Code != 404 {
		t.Fatal("version leaked across projects", w.Code)
	}
	if w := f.request("PATCH", "/api/projects/"+other.ID+"/versions/"+v["id"].(string), `{"name":"x"}`, f.owner); w.Code != 404 {
		t.Fatal("cross-project version update", w.Code)
	}
	if w := f.request("GET", "/api/s/testslug/files?version=not-a-uuid", "", f.cookie); w.Code != 404 {
		t.Fatal(w.Code)
	}
	for _, body := range []string{`{"name":"","source":"link","folderUrl":"externalfolder1"}`, `{"name":"x","source":"ftp"}`} {
		if w := f.request("POST", "/api/projects/"+f.project.ID+"/versions", body, f.owner); w.Code != 400 {
			t.Fatal("invalid version accepted", body, w.Code)
		}
	}
	if w := f.request("POST", "/api/projects/"+f.project.ID+"/versions", `{"name":"x","source":"link","folderUrl":"externalfolder1"}`, f.cookie); w.Code != 401 {
		t.Fatal("guest created version", w.Code)
	}
	if w := f.request("POST", "/api/projects/"+f.project.ID+"/duplicate", "", f.owner); w.Code != 201 || !strings.Contains(w.Body.String(), `"primaryVersionName":"셀렉"`) {
		t.Fatal(w.Code, w.Body)
	} else {
		var copy struct{ ID string }
		_ = json.Unmarshal(w.Body.Bytes(), &copy)
		if l := f.request("GET", "/api/projects/"+copy.ID+"/versions", "", f.owner); !strings.Contains(l.Body.String(), "1차 보정") {
			t.Fatal("duplicate dropped versions", l.Body)
		}
	}
}
