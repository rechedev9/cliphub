package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

type fakeVideoCompiler struct {
	lastInput editor.CompileVideosInput
}

func (f *fakeVideoCompiler) Compile(_ context.Context, in editor.CompileVideosInput, outPath string) (editor.CompileVideosResult, error) {
	f.lastInput = in
	payload := []byte("\x00\x00\x00\x18ftypisom-compiled-review")
	if err := os.WriteFile(outPath, payload, 0o600); err != nil {
		return editor.CompileVideosResult{}, err
	}
	return editor.CompileVideosResult{
		Path:            outPath,
		Bytes:           int64(len(payload)),
		Segments:        len(in.Segments),
		DurationSeconds: 12.5,
	}, nil
}

func seedCompiledSegmentJob(t *testing.T, repo *fakeRepo, store *fakeStorage, variant, segName string) uuid.UUID {
	t.Helper()
	id := uuid.New()
	repo.jobs[id] = job.Job{ID: id, Status: job.StatusDone}
	state := renderplan.NewRenderVariantState(renderplan.NewRenderVariantStateOptions{
		JobID:   id,
		Variant: variant,
		Status:  renderplan.RenderVariantStatusReady,
	})
	stateKey, err := renderplan.RenderVariantStateKey(id, variant)
	if err != nil {
		t.Fatal(err)
	}
	stateBytes, err := json.Marshal(state)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Put(stateKey, bytes.NewReader(stateBytes)); err != nil {
		t.Fatal(err)
	}
	ref, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactVideo, segName)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Put(ref.Key, bytes.NewReader([]byte("mp4-bytes-"+segName))); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestCompileVideosEndpointCreatesAndServesCompiledMP4(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	compiler := &fakeVideoCompiler{}
	compileDir := t.TempDir()
	h := NewHandlers(repo, store, &fakeQueue{}, WithCompileVideos(CompileVideosDeps{
		Compiler: compiler,
		Dir:      compileDir,
	}))
	router := Routes(h)

	jobA := seedCompiledSegmentJob(t, repo, store, editor.PresetGameplayPOV60, "full-demo-1")
	jobB := seedCompiledSegmentJob(t, repo, store, editor.PresetGameplayPOV60, "full-demo-2")

	reqBody, err := json.Marshal(compileVideosRequest{
		Title: "Review semanal",
		Segments: []compileVideoSegmentIn{
			{JobID: jobA.String(), Variant: editor.PresetGameplayPOV60, Name: "full-demo-1", Title: "Mapa 1: Mirage"},
			{JobID: jobB.String(), Variant: editor.PresetGameplayPOV60, Name: "full-demo-2", Title: "Mapa 2: Inferno"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	rw := httptest.NewRecorder()
	router.ServeHTTP(rw, httptest.NewRequest(http.MethodPost, "/api/videos/compile", bytes.NewReader(reqBody)))
	if rw.Code != http.StatusOK {
		t.Fatalf("POST /api/videos/compile = %d %s", rw.Code, rw.Body.String())
	}
	var resp compileVideosResponse
	if err := json.Unmarshal(rw.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Segments != 2 || resp.DurationSeconds != 12.5 || resp.DownloadURL == "" {
		t.Fatalf("unexpected compile response: %+v", resp)
	}
	if len(compiler.lastInput.Segments) != 2 || compiler.lastInput.Segments[0].Title != "Mapa 1: Mirage" || compiler.lastInput.Title != "Review semanal" {
		t.Fatalf("compiler input mismatch: %+v", compiler.lastInput)
	}
	if _, err := os.Stat(filepath.Join(compileDir, resp.VideoID+".mp4")); err != nil {
		t.Fatalf("compiled file missing on disk: %v", err)
	}

	getRW := httptest.NewRecorder()
	router.ServeHTTP(getRW, httptest.NewRequest(http.MethodGet, resp.DownloadURL, nil))
	if getRW.Code != http.StatusOK || !bytes.Contains(getRW.Body.Bytes(), []byte("ftypisom-compiled-review")) {
		t.Fatalf("GET %s = %d %q", resp.DownloadURL, getRW.Code, getRW.Body.String())
	}

	badBody, _ := json.Marshal(compileVideosRequest{
		Segments: []compileVideoSegmentIn{
			{JobID: jobA.String(), Variant: editor.PresetGameplayPOV60, Name: "full-demo-1"},
		},
	})
	badRW := httptest.NewRecorder()
	router.ServeHTTP(badRW, httptest.NewRequest(http.MethodPost, "/api/videos/compile", bytes.NewReader(badBody)))
	if badRW.Code != http.StatusBadRequest {
		t.Fatalf("single-segment POST = %d, want 400", badRW.Code)
	}
}
