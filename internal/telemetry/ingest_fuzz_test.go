package telemetry

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func FuzzIngest(f *testing.F) {
	store, err := OpenStore(filepath.Join(f.TempDir(), "telemetry.db"))
	if err != nil {
		f.Fatal(err)
	}
	f.Cleanup(func() { _ = store.Close() })
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	event, err := json.Marshal(Batch{Events: []Event{testEvent(now, KindError, "error-1")}})
	if err != nil {
		f.Fatal(err)
	}
	record, err := json.Marshal(LogBatch{Records: []LogRecord{logRecord(now)}})
	if err != nil {
		f.Fatal(err)
	}
	f.Add(event, false)
	f.Add(record, true)
	f.Fuzz(func(t *testing.T, body []byte, logs bool) {
		if _, err := store.DeleteBefore(t.Context(), now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		api, err := NewAPI(store, testIngestKey, testAdminKey)
		if err != nil {
			t.Fatal(err)
		}
		api.now = func() time.Time { return now }
		api.logf = func(string, ...any) {}
		path := "/v1/ingest"
		if logs {
			path = "/v1/logs"
		}
		request := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set(IngestKeyHeader, testIngestKey)
		response := httptest.NewRecorder()
		api.PublicHandler().ServeHTTP(response, request)
		if response.Code >= 500 {
			t.Fatalf("%s answered %d %s", path, response.Code, response.Body)
		}
	})
}
