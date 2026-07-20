package drive

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"time"
)

// Google Drive v3 REST 클라이언트 (SDK 미사용 — 메모리 절감의 핵심).
// 모든 접근은 '링크가 있는 모든 사용자' 공개 폴더를 API key 로만 읽는다.

const filesEndpoint = "https://www.googleapis.com/drive/v3/files"

// 목록/메타 조회용 (전체 타임아웃 있음)
var apiClient = &http.Client{Timeout: 30 * time.Second}

// 파일 스트리밍용 (대용량 다운로드가 있어 전체 타임아웃 없음)
var streamClient = &http.Client{}

// StatusError 는 Drive API 의 비 2xx 응답이다.
type StatusError struct {
	Code int
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("drive api status %d", e.Code)
}

type Image struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	MimeType string `json:"mimeType"`
	// 그리드용 썸네일 (~400px)
	ThumbnailURL string `json:"thumbnailUrl"`
	// 릴스용 썸네일 (~1600px)
	FullURL string `json:"fullUrl"`
}

type ListResult struct {
	Images        []Image `json:"images"`
	NextPageToken *string `json:"nextPageToken"`
}

var thumbSizeRe = regexp.MustCompile(`=s\d+(\?.*)?$`)

// ResizeThumbnail 은 thumbnailLink 의 =s220 을 원하는 크기로 교체한다.
func ResizeThumbnail(link string, size int) string {
	if link == "" {
		return ""
	}
	return thumbSizeRe.ReplaceAllString(link, "=s"+strconv.Itoa(size)+"${1}")
}

// ListImages 는 폴더 직속 image/* 파일을 페이지 단위로 조회한다.
func ListImages(ctx context.Context, apiKey, folderID string, pageSize int, pageToken string) (*ListResult, error) {
	q := url.Values{}
	q.Set("q", fmt.Sprintf("'%s' in parents and mimeType contains 'image/' and trashed = false", folderID))
	q.Set("fields", "nextPageToken, files(id, name, mimeType, thumbnailLink)")
	q.Set("pageSize", strconv.Itoa(pageSize))
	q.Set("orderBy", "name")
	q.Set("key", apiKey)
	// 공유 드라이브의 링크 공유 폴더도 조회되도록
	q.Set("supportsAllDrives", "true")
	q.Set("includeItemsFromAllDrives", "true")
	if pageToken != "" {
		q.Set("pageToken", pageToken)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, filesEndpoint+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		io.Copy(io.Discard, resp.Body)
		return nil, &StatusError{Code: resp.StatusCode}
	}

	var body struct {
		NextPageToken string `json:"nextPageToken"`
		Files         []struct {
			ID            string `json:"id"`
			Name          string `json:"name"`
			MimeType      string `json:"mimeType"`
			ThumbnailLink string `json:"thumbnailLink"`
		} `json:"files"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}

	images := []Image{}
	for _, f := range body.Files {
		if f.ID == "" || f.Name == "" || f.MimeType == "" || f.ThumbnailLink == "" {
			continue
		}
		images = append(images, Image{
			ID:           f.ID,
			Name:         f.Name,
			MimeType:     f.MimeType,
			ThumbnailURL: ResizeThumbnail(f.ThumbnailLink, 400),
			FullURL:      ResizeThumbnail(f.ThumbnailLink, 1600),
		})
	}

	result := &ListResult{Images: images}
	if body.NextPageToken != "" {
		result.NextPageToken = &body.NextPageToken
	}
	return result, nil
}

// FileMeta 는 raw 프록시에 필요한 파일 메타데이터다.
type FileMeta struct {
	Name     string
	MimeType string
	// Parents 는 파일이 속한 폴더 ID 목록 — 프로젝트 폴더 소속 검증에 사용
	Parents []string
}

// GetFileMeta 는 파일의 name/mimeType/parents 를 조회한다
// (기본값: fileID / application/octet-stream).
func GetFileMeta(ctx context.Context, apiKey, fileID string) (*FileMeta, error) {
	q := url.Values{}
	q.Set("fields", "id, name, mimeType, parents")
	q.Set("key", apiKey)
	q.Set("supportsAllDrives", "true")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		filesEndpoint+"/"+url.PathEscape(fileID)+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		io.Copy(io.Discard, resp.Body)
		return nil, &StatusError{Code: resp.StatusCode}
	}

	var body struct {
		Name     string   `json:"name"`
		MimeType string   `json:"mimeType"`
		Parents  []string `json:"parents"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}
	if body.Name == "" {
		body.Name = fileID
	}
	if body.MimeType == "" {
		body.MimeType = "application/octet-stream"
	}
	return &FileMeta{Name: body.Name, MimeType: body.MimeType, Parents: body.Parents}, nil
}

// OpenFileStream 은 파일 바이너리 응답을 연다. 호출자가 resp.Body 를 닫아야 한다.
// rangeHeader 가 비어있지 않으면 상류에 그대로 전달해 부분 다운로드(이어받기)를 지원한다.
func OpenFileStream(ctx context.Context, apiKey, fileID, rangeHeader string) (*http.Response, error) {
	q := url.Values{}
	q.Set("alt", "media")
	q.Set("key", apiKey)
	q.Set("supportsAllDrives", "true")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		filesEndpoint+"/"+url.PathEscape(fileID)+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	resp, err := streamClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPartialContent {
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		return nil, &StatusError{Code: resp.StatusCode}
	}
	return resp, nil
}

// MapError 는 lib/drive-error.ts 의 mapDriveError 를 재현한다.
func MapError(err error) (status int, code string, message string) {
	var se *StatusError
	if errors.As(err, &se) {
		switch se.Code {
		case http.StatusForbidden:
			return 403, "FORBIDDEN", "이 폴더에 접근 권한이 없습니다"
		case http.StatusNotFound:
			return 404, "NOT_FOUND", "폴더를 찾을 수 없습니다"
		case http.StatusUnauthorized:
			return 401, "UNAUTHORIZED", "인증이 만료되었습니다"
		}
	}
	return 500, "UNKNOWN", "Drive API 호출에 실패했습니다"
}
