package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/rechedev9/cliphub/internal/diskfiles"
	"github.com/rechedev9/cliphub/internal/storage"
)

type storageFilesBody struct {
	Scanning    bool             `json:"scanning"`
	Demos       []diskfiles.File `json:"demos"`
	StudioDemos []diskfiles.File `json:"studio_demos"`
	Videos      []diskfiles.File `json:"videos"`
}

func writeTestFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("bytes"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestStorageFilesListThenDeleteOnlyListedFiles(t *testing.T) {
	dataDir := t.TempDir()
	pcRoot := t.TempDir()
	store, err := storage.NewLocal(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	userDemo := filepath.Join(pcRoot, "videos", "match.dem")
	userCover := filepath.Join(pcRoot, "covers", "match.jpg")
	userCaption := filepath.Join(pcRoot, "captions", "match.caption.txt")
	jobID := "6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f"
	render := filepath.Join(dataDir, "jobs", jobID, "renders", "short-pov", "videos", "reel.mp4")
	cover := filepath.Join(dataDir, "jobs", jobID, "renders", "short-pov", "covers", "reel.jpg")
	capture := filepath.Join(dataDir, "jobs", jobID, "recording", "segments", "seg-001.mp4")
	studioDemo := filepath.Join(dataDir, "demos", "j1.dem")
	unlisted := filepath.Join(pcRoot, "keep.txt")
	for _, path := range []string{userDemo, userCover, userCaption, render, cover, capture, studioDemo, unlisted} {
		writeTestFile(t, path)
	}

	h := NewHandlers(newFakeRepo(), store, &fakeQueue{})
	h.storageFiles.scanning = true
	h.storageFiles.runScan([]string{pcRoot}, []string{dataDir})
	router := chi.NewRouter()
	router.Get("/api/storage/files", h.ListStorageFiles)
	router.Post("/api/storage/files/delete", h.DeleteStorageFile)
	send := func(method, url, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(method, url, strings.NewReader(body)))
		return rec
	}
	deleteBody := func(path string) string {
		raw, _ := json.Marshal(map[string]string{"path": path})
		return string(raw)
	}

	if rec := send(http.MethodPost, "/api/storage/files/delete", deleteBody(userDemo)); rec.Code != http.StatusNotFound {
		t.Fatalf("delete before any list = %d, want 404", rec.Code)
	}
	rec := send(http.MethodGet, "/api/storage/files", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list = %d: %s", rec.Code, rec.Body)
	}
	var body storageFilesBody
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Scanning || len(body.Demos) != 1 || body.Demos[0].Path != userDemo {
		t.Fatalf("demos = %+v", body.Demos)
	}
	if len(body.StudioDemos) != 1 || body.StudioDemos[0].JobID != "j1" {
		t.Fatalf("studio demos = %+v", body.StudioDemos)
	}
	if len(body.Videos) != 1 || body.Videos[0].Kind != diskfiles.KindShort {
		t.Fatalf("videos = %+v", body.Videos)
	}

	if rec := send(http.MethodPost, "/api/storage/files/delete", deleteBody(unlisted)); rec.Code != http.StatusNotFound {
		t.Fatalf("delete unlisted = %d, want 404", rec.Code)
	}
	if rec := send(http.MethodPost, "/api/storage/files/delete", deleteBody(studioDemo)); rec.Code != http.StatusConflict {
		t.Fatalf("delete studio demo = %d, want 409", rec.Code)
	}
	for _, path := range []string{userDemo, render} {
		if rec := send(http.MethodPost, "/api/storage/files/delete", deleteBody(path)); rec.Code != http.StatusOK {
			t.Fatalf("delete %s = %d: %s", path, rec.Code, rec.Body)
		}
	}
	for _, path := range []string{userDemo, render, cover} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("%s still exists", path)
		}
	}
	rec = send(http.MethodGet, "/api/storage/files", "")
	body = storageFilesBody{}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Demos) != 0 || len(body.Videos) != 0 {
		t.Fatalf("deleted files still listed: %+v", body)
	}
	for _, path := range []string{unlisted, userCover, userCaption, studioDemo, capture} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("%s was removed: %v", path, err)
		}
	}
}

func TestDeleteStorageFileRefusesReplacedDemo(t *testing.T) {
	data, root := t.TempDir(), t.TempDir()
	store, err := storage.NewLocal(data)
	if err != nil {
		t.Fatal(err)
	}
	demo := filepath.Join(root, "match.dem")
	writeTestFile(t, demo)
	h := NewHandlers(newFakeRepo(), store, &fakeQueue{})
	list := func() {
		h.storageFiles.runScan([]string{root}, []string{data})
		h.ListStorageFiles(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	}
	list()
	info, err := os.Stat(demo)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(demo, demo+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(demo, []byte("other"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(demo, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(storageFileRequest{Path: demo})
	remove := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.DeleteStorageFile(w, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(string(raw))))
		return w
	}
	if w := remove(); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "storage_file_changed") {
		t.Fatalf("stale delete = %d %s", w.Code, w.Body)
	}
	if b, err := os.ReadFile(demo); err != nil || string(b) != "other" {
		t.Fatalf("replacement lost: %q, %v", b, err)
	}
	list()
	if w := remove(); w.Code != http.StatusOK {
		t.Fatalf("fresh delete = %d %s", w.Code, w.Body)
	}
}
