package workers

import (
	"bytes"
	"encoding/json"
	"os"
	"path"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
)

func TestPreviousFullDemoRequiresCommittedEvidence(t *testing.T) {
	fixture, state, key := seedFullDemoCache(t)
	var result editor.Result
	if err := json.Unmarshal(fixture.files[state.RenderResultKey], &result); err != nil {
		t.Fatal(err)
	}
	s := &result.Shorts[0]
	s.FullDemo.Delivery.VideoFingerprint = strings.Repeat("c", 64)
	s.Performance = &editor.RenderPerformance{FullDemoTiming: &editor.FullDemoTimingMetrics{Stages: []editor.FullDemoTimingStage{{Stage: "items", WallMS: 1200}, {Stage: "items_audio", WallMS: 320}}}}
	putJSON(t, fixture, state.RenderResultKey, result)
	for name, doc := range editor.FullDemoDocumentFiles(*s.FullDemo) {
		putJSON(t, fixture, path.Join(state.ArtifactPrefix, name), doc)
	}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for k, body := range fixture.files {
		if err := store.Put(k, bytes.NewReader(body)); err != nil {
			t.Fatal(err)
		}
	}
	w := NewRenderWorker(newFakeRepo(), store, RenderWorkerConfig{})
	state.Status = renderplan.RenderVariantStatusRendering
	if err := w.writeRenderVariantState(state); err != nil {
		t.Fatal(err)
	}
	j := job.Job{ID: state.JobID}
	prior := w.previousFullDemo(j, *state.FullDemo, t.TempDir())
	if prior == nil || prior.VideoMS != 1200 || prior.AudioMS != 320 || prior.VideoFingerprint != s.FullDemo.Delivery.VideoFingerprint {
		t.Fatalf("missing reuse inputs: %+v", prior)
	}
	body, err := os.ReadFile(prior.Path)
	if err != nil || !bytes.Equal(body, fixture.files[key]) {
		t.Fatalf("previous video differs: %v", err)
	}
	if err := store.Put(path.Join(state.ArtifactPrefix, "full-demo-delivery.json"), strings.NewReader("{}")); err != nil {
		t.Fatal(err)
	}
	if w.previousFullDemo(j, *state.FullDemo, t.TempDir()) != nil {
		t.Fatal("altered receipt accepted")
	}
}
