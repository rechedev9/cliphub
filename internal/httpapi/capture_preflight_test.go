package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/capturepreflight"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/store"
)

func TestGetCapturePreflightChecksJobDemoBuildMismatch(t *testing.T) {
	root := t.TempDir()
	recorder := filepath.Join(root, "zv-recorder.exe")
	hlaeDir := filepath.Join(root, "hlae", "2.193.2")
	hlae := filepath.Join(hlaeDir, "HLAE.exe")
	hook := filepath.Join(hlaeDir, "x64", "AfxHookSource2.dll")
	ffmpeg := filepath.Join(hlaeDir, "ffmpeg", "bin", "ffmpeg.exe")
	steamapps := filepath.Join(root, "Steam", "steamapps")
	cs2 := filepath.Join(steamapps, "common", "Counter-Strike Global Offensive", "game", "bin", "win64", "cs2.exe")
	steamInf := filepath.Join(steamapps, "common", "Counter-Strike Global Offensive", "game", "csgo", "steam.inf")
	for _, p := range []string{recorder, hlae, hook, ffmpeg, cs2} {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Dir(steamInf), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(steamInf, []byte("ClientVersion=2000938\r\nPatchVersion=1.41.9.3\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	repo := newFakeRepo()
	lib := store.NewMemoryLibraryRepository()
	demo := library.Demo{ID: uuid.New(), SHA256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", FileName: "m.dem", State: library.ParseReady, CS2Build: 10500, PatchVersion: 14182}
	if _, err := lib.CreateDemo(context.Background(), &demo); err != nil {
		t.Fatal(err)
	}
	jobID := uuid.New()
	repo.jobs[jobID] = job.Job{
		ID:       jobID,
		Status:   job.StatusParsed,
		KillPlan: &killplan.Plan{Demo: killplan.Demo{Tickrate: 64, DurationTicks: 6400}},
	}
	if err := lib.LinkDemoJob(context.Background(), demo.ID, jobID); err != nil {
		t.Fatal(err)
	}

	h := NewHandlers(repo, newFakeStorage(), &fakeQueue{}, WithLibrary(lib))
	h.preflight = capturepreflight.NewChecker(capturepreflight.Config{
		RecorderPath:    recorder,
		HLAEPath:        hlae,
		CS2Path:         cs2,
		FFmpegPath:      ffmpeg,
		RecordEnabled:   true,
		IsWindows:       func() bool { return true },
		CheckExecutable: func(p string) bool { _, err := os.Stat(p); return err == nil },
		ProcessRunning:  func(image string) (bool, error) { return image == "steam.exe", nil },
		DiskFree:        func() (uint64, error) { return 20 << 30, nil },
		ProbeEncoder: func(_ context.Context, _, _ string) capturepreflight.EncoderCheck {
			return capturepreflight.EncoderCheck{Ready: true, SelectedEncoder: "libx264", FFmpegAvailable: true}
		},
	})

	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodGet, "/api/capture/preflight?job_id="+jobID.String(), nil))
	if rw.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rw.Code, rw.Body.String())
	}

	var got capturepreflight.Report
	if err := json.Unmarshal(rw.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if got.Status != capturepreflight.StatusWarning || !got.CanLaunchCapture {
		t.Fatalf("report = %+v, want warning and launchable", got)
	}
	if got.DemoCompatibility == nil || !got.DemoCompatibility.Mismatch || got.DemoCompatibility.DemoPatchVersion != 14182 {
		t.Fatalf("demo_compatibility = %+v, want mismatch with 14182", got.DemoCompatibility)
	}

	badRW := httptest.NewRecorder()
	Routes(h).ServeHTTP(badRW, httptest.NewRequest(http.MethodGet, "/api/capture/preflight?job_id=not-a-uuid", nil))
	if badRW.Code != http.StatusBadRequest {
		t.Fatalf("invalid job_id status = %d, want 400", badRW.Code)
	}
}
