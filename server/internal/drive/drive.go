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
	"strings"
	"time"
)

// Google Drive v3 REST 클라이언트 (SDK 미사용 — 메모리 절감의 핵심).
// Public folders use an API key; opt-in private folders use an owner OAuth access token.

const filesEndpoint = "https://www.googleapis.com/drive/v3/files"

// 목록/메타 조회용 (전체 타임아웃 있음)
var apiClient = &http.Client{Timeout: 30 * time.Second}

// 파일 스트리밍용 (대용량 다운로드가 있어 전체 타임아웃 없음)
var streamClient = &http.Client{}

// StatusError 는 Drive API 의 비 2xx 응답이다.
type StatusError struct {
	Code         int
	Reason       string
	RetryAfter   string
	ContentRange string
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("drive api status %d", e.Code)
}

// SafeError deliberately omits URLs and untrusted upstream messages (API keys live in query strings).
func SafeError(err error) string {
	var status *StatusError
	if errors.As(err, &status) {
		return status.Error()
	}
	if errors.Is(err, context.Canceled) {
		return "request canceled"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "request timed out"
	}
	return fmt.Sprintf("Drive request failed (%T)", err)
}
func statusError(resp *http.Response) error {
	var body struct {
		Error struct {
			Errors []struct {
				Reason string `json:"reason"`
			} `json:"errors"`
		} `json:"error"`
	}
	_ = json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&body)
	e := &StatusError{Code: resp.StatusCode, RetryAfter: resp.Header.Get("Retry-After"), ContentRange: resp.Header.Get("Content-Range")}
	if len(body.Error.Errors) > 0 {
		e.Reason = body.Error.Errors[0].Reason
	}
	return e
}
func ResourceKey(id, key string) string {
	if key == "" {
		return ""
	}
	return id + "/" + key
}
func setResourceKeys(req *http.Request, keys []string) {
	var present []string
	for _, key := range keys {
		if key != "" {
			present = append(present, key)
		}
	}
	if len(present) > 0 {
		req.Header.Set("X-Goog-Drive-Resource-Keys", strings.Join(present, ","))
	}
}

type Image struct {
	ID          string `json:"id"`
	ResourceKey string `json:"-"`
	Name        string `json:"name"`
	MimeType    string `json:"mimeType"`
	// 그리드용 썸네일 (~400px)
	ThumbnailURL string `json:"thumbnailUrl"`
	// 릴스용 썸네일 (~1600px)
	FullURL      string `json:"fullUrl"`
	Size         string `json:"size"`
	CapturedAt   string `json:"capturedAt"`
	ModifiedTime string `json:"modifiedTime"`
	FolderPath   string `json:"folderPath"`
	RawURL       string `json:"rawUrl"`
	PreviewURL   string `json:"previewUrl"`
}

type ListResult struct {
	Images        []Image      `json:"images"`
	Folders       []Image      `json:"folders"`
	Breadcrumbs   []Breadcrumb `json:"breadcrumbs"`
	NextPageToken *string      `json:"nextPageToken"`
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
func ListImages(ctx context.Context, apiKey, folderID string, pageSize int, pageToken string, resourceKeys ...string) (*ListResult, error) {
	q := url.Values{}
	q.Set("q", fmt.Sprintf("'%s' in parents and (mimeType contains 'image/' or mimeType contains 'video/' or mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.folder') and trashed = false", folderID))
	q.Set("fields", "nextPageToken, files(id, name, mimeType, thumbnailLink, resourceKey, size, modifiedTime, imageMediaMetadata(time))")
	q.Set("pageSize", strconv.Itoa(pageSize))
	q.Set("orderBy", "name")
	if apiKey != "" {
		q.Set("key", apiKey)
	}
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
	setResourceKeys(req, resourceKeys)
	setAccessToken(req)
	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, statusError(resp)
	}

	var body struct {
		NextPageToken string `json:"nextPageToken"`
		Files         []struct {
			ID                 string `json:"id"`
			Name               string `json:"name"`
			MimeType           string `json:"mimeType"`
			ThumbnailLink      string `json:"thumbnailLink"`
			ResourceKey        string `json:"resourceKey"`
			Size               string `json:"size"`
			ModifiedTime       string `json:"modifiedTime"`
			ImageMediaMetadata struct {
				Time string `json:"time"`
			} `json:"imageMediaMetadata"`
		} `json:"files"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}

	images := []Image{}
	folders := []Image{}
	for _, f := range body.Files {
		if f.ID == "" || f.Name == "" || f.MimeType == "" {
			continue
		}
		item := Image{
			ID:           f.ID,
			ResourceKey:  f.ResourceKey,
			Name:         f.Name,
			MimeType:     f.MimeType,
			ThumbnailURL: ResizeThumbnail(f.ThumbnailLink, 400),
			FullURL:      ResizeThumbnail(f.ThumbnailLink, 1600), Size: f.Size, ModifiedTime: f.ModifiedTime, CapturedAt: f.ImageMediaMetadata.Time,
		}
		if f.MimeType == FolderMime {
			folders = append(folders, item)
		} else if SupportedMedia(f.MimeType) {
			images = append(images, item)
		}
	}

	result := &ListResult{Images: images, Folders: folders, Breadcrumbs: []Breadcrumb{}}
	if body.NextPageToken != "" {
		result.NextPageToken = &body.NextPageToken
	}
	return result, nil
}

// FileMeta 는 raw 프록시에 필요한 파일 메타데이터다.
type FileMeta struct {
	ID            string
	ThumbnailLink string
	ModifiedTime  string
	CapturedAt    string
	Name          string
	MimeType      string
	// Parents 는 파일이 속한 폴더 ID 목록 — 프로젝트 폴더 소속 검증에 사용
	Parents     []string
	Trashed     bool
	Size        string
	ResourceKey string
}

// GetFileMeta 는 파일의 name/mimeType/parents 를 조회한다
// (기본값: fileID / application/octet-stream).
func GetFileMeta(ctx context.Context, apiKey, fileID string, resourceKeys ...string) (*FileMeta, error) {
	q := url.Values{}
	q.Set("fields", "id, name, mimeType, parents, trashed, size, resourceKey, thumbnailLink, modifiedTime, imageMediaMetadata(time)")
	if apiKey != "" {
		q.Set("key", apiKey)
	}
	q.Set("supportsAllDrives", "true")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		filesEndpoint+"/"+url.PathEscape(fileID)+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	setResourceKeys(req, resourceKeys)
	setAccessToken(req)
	resp, err := apiClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, statusError(resp)
	}

	var body struct {
		ID                 string `json:"id"`
		ThumbnailLink      string `json:"thumbnailLink"`
		ModifiedTime       string `json:"modifiedTime"`
		ImageMediaMetadata struct {
			Time string `json:"time"`
		} `json:"imageMediaMetadata"`
		Name        string   `json:"name"`
		MimeType    string   `json:"mimeType"`
		Parents     []string `json:"parents"`
		Trashed     bool     `json:"trashed"`
		Size        string   `json:"size"`
		ResourceKey string   `json:"resourceKey"`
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
	return &FileMeta{ID: body.ID, ThumbnailLink: body.ThumbnailLink, ModifiedTime: body.ModifiedTime, CapturedAt: body.ImageMediaMetadata.Time, Name: body.Name, MimeType: body.MimeType, Parents: body.Parents, Trashed: body.Trashed, Size: body.Size, ResourceKey: body.ResourceKey}, nil
}

// OpenFileStream 은 파일 바이너리 응답을 연다. 호출자가 resp.Body 를 닫아야 한다.
// rangeHeader 가 비어있지 않으면 상류에 그대로 전달해 부분 다운로드(이어받기)를 지원한다.
func OpenFileStream(ctx context.Context, apiKey, fileID, rangeHeader string, resourceKeys ...string) (*http.Response, error) {
	// [Assumption] Abort a stalled header/body after 30s, without limiting total active transfer time.
	return openFileStream(ctx, apiKey, fileID, rangeHeader, 30*time.Second, resourceKeys...)
}
func openFileStream(ctx context.Context, apiKey, fileID, rangeHeader string, idleTimeout time.Duration, resourceKeys ...string) (*http.Response, error) {
	ctx, cancel := context.WithCancel(ctx)
	timer := time.AfterFunc(idleTimeout, cancel)
	q := url.Values{}
	q.Set("alt", "media")
	if apiKey != "" {
		q.Set("key", apiKey)
	}
	q.Set("supportsAllDrives", "true")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		filesEndpoint+"/"+url.PathEscape(fileID)+"?"+q.Encode(), nil)
	if err != nil {
		timer.Stop()
		cancel()
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	setResourceKeys(req, resourceKeys)
	setAccessToken(req)
	resp, err := streamClient.Do(req)
	if err != nil {
		timer.Stop()
		cancel()
		return nil, err
	}
	resp.Body = &idleBody{ReadCloser: resp.Body, timer: timer, cancel: cancel, timeout: idleTimeout}
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPartialContent {
		defer resp.Body.Close()
		return nil, statusError(resp)
	}
	return resp, nil
}

// MapError 는 lib/drive-error.ts 의 mapDriveError 를 재현한다.
func MapError(err error) (status int, code string, message string) {
	var se *StatusError
	if errors.As(err, &se) {
		if se.Code == 403 {
			switch se.Reason {
			case "rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "downloadQuotaExceeded":
				return 429, "RATE_LIMITED", "Drive 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요"
			}
		}
		switch se.Code {
		case http.StatusTooManyRequests:
			return 429, "RATE_LIMITED", "Drive 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요"
		case http.StatusRequestedRangeNotSatisfiable:
			return 416, "INVALID_RANGE", "요청한 파일 범위를 제공할 수 없습니다"
		case http.StatusBadRequest:
			return 400, "BAD_REQUEST", "Drive 요청을 확인해 주세요"
		case 500, 502, 503, 504:
			return 503, "UPSTREAM_UNAVAILABLE", "Drive가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해 주세요"
		case http.StatusForbidden:
			return 403, "FORBIDDEN", "이 폴더에 접근 권한이 없습니다"
		case http.StatusNotFound:
			return 404, "NOT_FOUND", "폴더를 찾을 수 없습니다"
		case http.StatusUnauthorized:
			return 502, "UPSTREAM_AUTH", "Drive 연결 인증을 확인해야 합니다"
		}
	}
	return 500, "UNKNOWN", "Drive API 호출에 실패했습니다"
}

type idleBody struct {
	io.ReadCloser
	timer   *time.Timer
	cancel  context.CancelFunc
	timeout time.Duration
}

func (b *idleBody) Read(p []byte) (int, error) {
	b.timer.Reset(b.timeout)
	n, err := b.ReadCloser.Read(p)
	if n > 0 {
		b.timer.Reset(b.timeout)
	}
	return n, err
}
func (b *idleBody) Close() error { b.timer.Stop(); b.cancel(); return b.ReadCloser.Close() }

const FolderMime = "application/vnd.google-apps.folder"

type Breadcrumb struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
}
type accessTokenKey struct{}

func WithAccessToken(ctx context.Context, token string) context.Context {
	return context.WithValue(ctx, accessTokenKey{}, token)
}
func setAccessToken(req *http.Request) {
	if token, _ := req.Context().Value(accessTokenKey{}).(string); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
}
func SupportedMedia(mime string) bool {
	return strings.HasPrefix(mime, "image/") || strings.HasPrefix(mime, "video/") || mime == "application/pdf"
}

// Only a Google-provided HTTPS thumbnail URL is accepted, and redirects are validated too.
func thumbnailHost(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "googleusercontent.com" || strings.HasSuffix(host, ".googleusercontent.com")
}
func OpenThumbnail(ctx context.Context, link string, size int) (*http.Response, error) {
	if !thumbnailHost(link) {
		return nil, &StatusError{Code: 404}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ResizeThumbnail(link, size), nil)
	if err != nil {
		return nil, err
	}
	setAccessToken(req)
	client := &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 || !thumbnailHost(req.URL.String()) {
			return errors.New("invalid thumbnail redirect")
		}
		setAccessToken(req)
		return nil
	}}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != 200 {
		defer resp.Body.Close()
		return nil, statusError(resp)
	}
	if !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/") {
		resp.Body.Close()
		return nil, &StatusError{Code: 404}
	}
	return resp, nil
}
