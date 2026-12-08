package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
)

type fakeYouTubeService struct {
	status      youtubeoauth.Status
	connectRes  youtubeoauth.ConnectResult
	connectErr  error
	stats       publications.Stats
	statsErr    error
	disconnects int
}

func (f *fakeYouTubeService) Status(_ context.Context) youtubeoauth.Status {
	return f.status
}

func (f *fakeYouTubeService) StartConnect(_ context.Context, req youtubeoauth.ConnectRequest) (youtubeoauth.ConnectResult, error) {
	if f.connectErr != nil {
		return youtubeoauth.ConnectResult{}, f.connectErr
	}
	if req.ClientID != "" {
		f.status.ClientIDConfigured = true
		f.status.ClientID = req.ClientID
	}
	return f.connectRes, nil
}

func (f *fakeYouTubeService) Disconnect(_ context.Context) error {
	f.disconnects++
	f.status.Connected = false
	f.status.ChannelTitle = ""
	return nil
}

func (f *fakeYouTubeService) FetchVideoStats(_ context.Context, _ string) (publications.Stats, error) {
	if f.statsErr != nil {
		return publications.Stats{}, f.statsErr
	}
	return f.stats, nil
}

func TestPublicationsAndYouTubeHandlers(t *testing.T) {
	pubRepo := store.NewMemoryPublicationRepository()
	avg := 71.2
	yt := &fakeYouTubeService{
		status: youtubeoauth.Status{
			Connected:          true,
			ClientIDConfigured: true,
			ClientIDSource:     "settings",
			ChannelTitle:       "RecheCS",
		},
		connectRes: youtubeoauth.ConnectResult{
			AuthURL:     "https://accounts.google.com/o/oauth2/v2/auth?client_id=test",
			RedirectURI: "http://127.0.0.1:12345/oauth2/callback",
			ExpiresAt:   time.Now().Add(5 * time.Minute),
		},
		stats: publications.Stats{
			ViewCount:         9800,
			LikeCount:         740,
			CommentCount:      52,
			AvgViewPercentage: &avg,
			StatsUpdatedAt:    time.Now().UTC(),
		},
	}
	h := NewHandlers(newFakeRepo(), newFakeStorage(), &fakeQueue{}, WithPublications(pubRepo), WithYouTubeOAuth(yt))
	router := Routes(h)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/videos/publications", bytes.NewBufferString(`{
		"job_id":"job-1",
		"variant":"viral-60-clean",
		"revision":"rev-1",
		"url":"https://youtu.be/dQw4w9WgXcQ",
		"title":"Ace en Inferno",
		"description":"Clutch 1v4",
		"tags":["cs2","inferno"],
		"status":"published"
	}`))
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/videos/publications status = %d: %s", rec.Code, rec.Body.String())
	}
	var saved publications.Publication
	if err := json.Unmarshal(rec.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.RemoteID != "dQw4w9WgXcQ" || saved.ID == "" {
		t.Fatalf("saved publication = %+v", saved)
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/videos/publications?job_id=job-1", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/videos/publications status = %d: %s", rec.Code, rec.Body.String())
	}
	var listed publicationsListBody
	if err := json.Unmarshal(rec.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	if len(listed.Publications) != 1 || listed.Publications[0].ID != saved.ID {
		t.Fatalf("listed = %+v", listed)
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/videos/publications/"+saved.ID+"/refresh-stats", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST refresh-stats status = %d: %s", rec.Code, rec.Body.String())
	}
	var refreshed publications.Publication
	if err := json.Unmarshal(rec.Body.Bytes(), &refreshed); err != nil {
		t.Fatal(err)
	}
	if refreshed.ViewCount == nil || *refreshed.ViewCount != 9800 || refreshed.AvgViewPercentage == nil || *refreshed.AvgViewPercentage != 71.2 {
		t.Fatalf("refreshed = %+v", refreshed)
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/youtube/status", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/youtube/status = %d: %s", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/youtube/connect", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/youtube/connect = %d: %s", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/youtube/disconnect", nil))
	if rec.Code != http.StatusOK || yt.disconnects != 1 {
		t.Fatalf("POST /api/youtube/disconnect = %d, disconnects=%d", rec.Code, yt.disconnects)
	}

	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/videos/publications/"+saved.ID, nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE publication = %d: %s", rec.Code, rec.Body.String())
	}

	yt.connectErr = youtubeoauth.ErrNotConfigured
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/youtube/connect", nil))
	if rec.Code != http.StatusConflict {
		t.Fatalf("unconfigured connect status = %d, want 409", rec.Code)
	}
}
