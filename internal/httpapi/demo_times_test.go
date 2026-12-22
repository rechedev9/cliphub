package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

func TestGetRenderDemoTimesExportsTicksOrSaysWhyNot(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	h := NewHandlers(repo, store, &fakeQueue{})
	id, revision := uuid.New(), uuid.New()
	repo.jobs[id] = job.Job{ID: id, Status: job.StatusDone}
	const variant = "viral-60-clean"
	rendered := editor.Result{Shorts: []editor.ShortResult{{
		SegmentID: "seg-001", DurationSeconds: 2,
		DemoFacts: &editor.DemoFacts{Tickrate: 64, Clips: []editor.DemoClip{{SegmentID: "seg-001", Round: 7, StartTick: 640, EndTick: 900}}},
	}}}
	old := editor.Result{Shorts: []editor.ShortResult{{SegmentID: "seg-001", DurationSeconds: 2}}}
	ref, err := renderplan.NewRenderVariantRevisionArtifactRef(id, variant, revision, renderplan.RenderVariantArtifactResult, "")
	if err != nil {
		t.Fatal(err)
	}
	putAssistantJSON(t, store, ref.Key, rendered)
	putAssistantJSON(t, store, mustAssistantRef(t, id, variant, renderplan.RenderVariantArtifactResult, ""), old)
	video, err := renderplan.NewRenderVariantRevisionArtifactRef(id, variant, revision, renderplan.RenderVariantArtifactVideo, "seg-001")
	if err != nil {
		t.Fatal(err)
	}
	putAssistantJSON(t, store, video.Key, "mp4")
	putAssistantJSON(t, store, mustAssistantRef(t, id, variant, renderplan.RenderVariantArtifactVideo, "seg-001"), "mp4")
	deleted, failed := uuid.New(), uuid.New()
	for _, broken := range []struct {
		revision uuid.UUID
		result   editor.Result
		video    bool
	}{
		{revision: deleted, result: rendered},
		{revision: failed, result: editor.Result{Error: "ffmpeg failed", Shorts: rendered.Shorts}, video: true},
	} {
		result, err := renderplan.NewRenderVariantRevisionArtifactRef(id, variant, broken.revision, renderplan.RenderVariantArtifactResult, "")
		if err != nil {
			t.Fatal(err)
		}
		putAssistantJSON(t, store, result.Key, broken.result)
		if !broken.video {
			continue
		}
		video, err := renderplan.NewRenderVariantRevisionArtifactRef(id, variant, broken.revision, renderplan.RenderVariantArtifactVideo, "seg-001")
		if err != nil {
			t.Fatal(err)
		}
		putAssistantJSON(t, store, video.Key, "mp4")
	}

	base := "/api/jobs/" + id.String() + "/renders/" + variant
	for _, tc := range []struct {
		path string
		code int
		body string
	}{
		{path: "/videos/seg-001/demo-times?revision=" + revision.String(), code: http.StatusOK, body: `"round":7,"start_tick":640,"end_tick":768`},
		{path: "/videos/seg-001/demo-times", code: http.StatusConflict, body: codeDemoTimesUnavailable},
		{path: "/videos/seg-002/demo-times", code: http.StatusNotFound, body: "not found"},
		{path: "/videos/seg-001/demo-times?revision=" + deleted.String(), code: http.StatusNotFound, body: "render video not found"},
		{path: "/videos/seg-001/demo-times?revision=" + failed.String(), code: http.StatusConflict, body: "render is not ready"},
	} {
		rw := httptest.NewRecorder()
		Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodGet, base+tc.path, nil))
		if rw.Code != tc.code || !strings.Contains(rw.Body.String(), tc.body) {
			t.Errorf("%s = %d %s, want %d containing %q", tc.path, rw.Code, rw.Body.String(), tc.code, tc.body)
		}
	}

	loadout, err := renderplan.LoadoutForVariant(variant)
	if err != nil {
		t.Fatal(err)
	}
	state, err := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID: id, Loadout: loadout, Status: renderplan.RenderVariantStatusFailed,
	})
	if err != nil {
		t.Fatal(err)
	}
	putAssistantJSON(t, store, state.RenderResultKey, rendered)
	currentVideo, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactVideo, "seg-001")
	if err != nil {
		t.Fatal(err)
	}
	putAssistantJSON(t, store, currentVideo.Key, "mp4")
	if err := h.writeRenderVariantState(state); err != nil {
		t.Fatal(err)
	}
	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodGet, base+"/videos/seg-001/demo-times", nil))
	if rw.Code != http.StatusConflict || !strings.Contains(rw.Body.String(), "render is not ready") {
		t.Errorf("failed render = %d %s, want 409", rw.Code, rw.Body.String())
	}
}
