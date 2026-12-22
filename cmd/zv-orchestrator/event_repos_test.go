package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/httpapi"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

func TestStreamTranscriptIsServedThroughTheEventRepository(t *testing.T) {
	dataDir := t.TempDir()
	repos, err := store.OpenSQLite(filepath.Join(dataDir, "jobs.db"))
	if err != nil {
		t.Fatalf("store.OpenSQLite: %v", err)
	}
	defer func() { _ = repos.Close() }()
	files, err := storage.NewLocal(dataDir)
	if err != nil {
		t.Fatalf("storage.NewLocal: %v", err)
	}
	streamRepo := wrapStreamJobRepository(repos.Streams, events.NewBroker())
	stream := streamclips.Job{ID: uuid.New(), Status: streamclips.StatusReady}
	if err := streamRepo.Create(context.Background(), &stream); err != nil {
		t.Fatalf("create stream job: %v", err)
	}

	handlers := httpapi.NewHandlers(repos.Jobs, files, newInlineQueue(map[string]taskHandler{}, 1), httpapi.WithStreamRepository(streamRepo))
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/stream-jobs/"+stream.ID.String()+"/transcript", nil)
	httpapi.Routes(handlers).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("get stream transcript status = %d, want 200; body = %s", rec.Code, rec.Body)
	}
}
