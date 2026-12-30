package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/tasks"
)

func demoBytes(payload string) []byte {
	return append(append([]byte{}, demoMagic...), []byte(payload)...)
}

func importFaceitDemoRequest(t *testing.T, h *Handlers, roomID, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/faceit/matches/"+url.PathEscape(roomID)+"/import", strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, req)
	return rw
}

func TestImportFaceitMatchDemoFindsNewestFileById(t *testing.T) {
	const room = "1-63c8199e-efe6-44b2-b2ba-be93c6570a90"
	dir := t.TempDir()
	older := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	files := []struct {
		name    string
		payload string
		at      time.Time
	}{
		{name: room + "-1-1.dem", payload: "first map", at: older},
		{name: room + "-2-1.dem", payload: "second map", at: older.Add(time.Minute)},
		{name: "1-other-room-1-1.dem", payload: "another room", at: older.Add(2 * time.Minute)},
	}
	for _, f := range files {
		full := filepath.Join(dir, f.name)
		if err := os.WriteFile(full, demoBytes(f.payload), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(full, f.at, f.at); err != nil {
			t.Fatal(err)
		}
	}
	repo := newFakeRepo()
	store := newFakeStorage()
	queue := &fakeQueue{}
	h := NewHandlers(repo, store, queue)
	h.autopilotDownloadsDir = dir
	rw := importFaceitDemoRequest(t, h, room, `{"demo_path":"C:\\elsewhere\\other.dem","folder":"C:\\elsewhere"}`)
	if rw.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
	}
	var res struct {
		ID     string `json:"id"`
		Status string `json:"status"`
		JobID  string `json:"job_id"`
	}
	if err := json.Unmarshal(rw.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	id, err := uuid.Parse(res.ID)
	if err != nil {
		t.Fatal(err)
	}
	if res.JobID != res.ID || res.Status != "queued" {
		t.Fatalf("response = %+v", res)
	}
	j, ok := repo.jobs[id]
	if !ok {
		t.Fatal("job was not created")
	}
	if j.DemoFileName != room+"-2-1.dem" || j.TargetSteamID != "" {
		t.Fatalf("job = %+v, want the newest file of the room with no target", j)
	}
	stored := string(store.puts[j.DemoPath])
	if !strings.HasSuffix(stored, "second map") {
		t.Fatalf("stored demo = %q, want the newest file of the room", stored)
	}
	if len(queue.enqueued) != 1 || queue.enqueued[0].Type() != tasks.TypeScanRoster {
		t.Fatalf("enqueued = %d, want one roster scan", len(queue.enqueued))
	}
}

func TestImportFaceitMatchDemoNotFoundIgnoresRequestPath(t *testing.T) {
	const room = "1-d5985e78-8bfa-4438-bcc9-862cee4a0932"
	other := t.TempDir()
	external := filepath.Join(other, room+".dem")
	if err := os.WriteFile(external, demoBytes("outside downloads"), 0o600); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	repo := newFakeRepo()
	store := newFakeStorage()
	queue := &fakeQueue{}
	h := NewHandlers(repo, store, queue)
	h.autopilotDownloadsDir = dir
	body := `{"demo_path":` + strconv.Quote(external) + `,"folder":` + strconv.Quote(other) + `}`
	for _, payload := range []string{"", body} {
		rw := importFaceitDemoRequest(t, h, room, payload)
		if rw.Code != http.StatusConflict {
			t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
		}
		var res struct {
			Code    string `json:"code"`
			RoomURL string `json:"room_url"`
		}
		if err := json.Unmarshal(rw.Body.Bytes(), &res); err != nil {
			t.Fatal(err)
		}
		if res.Code != faceitDemoNotInDownloads || !strings.Contains(res.RoomURL, room) {
			t.Fatalf("body = %+v", res)
		}
	}
	if len(repo.jobs) != 0 || len(store.puts) != 0 || len(queue.enqueued) != 0 {
		t.Fatalf("jobs=%d puts=%d tasks=%d, want nothing", len(repo.jobs), len(store.puts), len(queue.enqueued))
	}
}

func TestImportFaceitMatchDemoDoesNotPickAnotherMatchByDate(t *testing.T) {
	dir := t.TempDir()
	other := filepath.Join(dir, "1-other-room-1-1.dem")
	if err := os.WriteFile(other, demoBytes("other match"), 0o600); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := os.Chtimes(other, now, now); err != nil {
		t.Fatal(err)
	}
	repo := newFakeRepo()
	store := newFakeStorage()
	queue := &fakeQueue{}
	h := NewHandlers(repo, store, queue)
	h.autopilotDownloadsDir = dir
	rw := importFaceitDemoRequest(t, h, "1-0a1b2c3d-1111-4222-8333-444455556666", "")
	if rw.Code != http.StatusConflict || !strings.Contains(rw.Body.String(), faceitDemoNotInDownloads) {
		t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
	}
	if len(repo.jobs) != 0 || len(store.puts) != 0 || len(queue.enqueued) != 0 {
		t.Fatalf("jobs=%d puts=%d tasks=%d, want nothing", len(repo.jobs), len(store.puts), len(queue.enqueued))
	}
}

func TestImportFaceitMatchDemoRejectsInvalidRoomID(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	h := NewHandlers(repo, store, &fakeQueue{})
	h.autopilotDownloadsDir = t.TempDir()
	for _, id := range []string{"1", "1-other", "bad!id", "bad id", strings.Repeat("a", 129)} {
		rw := importFaceitDemoRequest(t, h, id, "")
		if rw.Code != http.StatusBadRequest || !strings.Contains(rw.Body.String(), "invalid") {
			t.Fatalf("id %q: status = %d, body = %s", id, rw.Code, rw.Body.String())
		}
	}
	if len(repo.jobs) != 0 || len(store.puts) != 0 {
		t.Fatalf("jobs=%d puts=%d, want nothing", len(repo.jobs), len(store.puts))
	}
}

func TestImportFaceitMatchDemoRejectsUnreadableDemo(t *testing.T) {
	const room = "1-0a1b2c3d-1111-4222-8333-444455556666"
	dir := t.TempDir()
	broken := filepath.Join(dir, room+"-1-1.dem.zst")
	if err := os.WriteFile(broken, []byte("\x28\xb5\x2f\xfd\xff\xff\xff\xff corrupt"), 0o600); err != nil {
		t.Fatal(err)
	}
	repo := newFakeRepo()
	store := newFakeStorage()
	queue := &fakeQueue{}
	h := NewHandlers(repo, store, queue)
	h.autopilotDownloadsDir = dir
	rw := importFaceitDemoRequest(t, h, room, "")
	if rw.Code != http.StatusBadRequest || !strings.Contains(rw.Body.String(), codeUnreadableDemo) {
		t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
	}
	if len(repo.jobs) != 0 || len(store.puts) != 0 || len(queue.enqueued) != 0 {
		t.Fatalf("jobs=%d puts=%d tasks=%d, want nothing", len(repo.jobs), len(store.puts), len(queue.enqueued))
	}
}
