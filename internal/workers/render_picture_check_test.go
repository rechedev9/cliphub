package workers

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/tasks"
)

func blackStretch() []recording.PictureDefect {
	return []recording.PictureDefect{{Kind: recording.PictureDefectBlack, StartSeconds: 2, Seconds: 3, Frames: 180}}
}

const blackStretchWarning = "segment seg-001 picture black for 3.000s from 2.000s (180 dark frames); the capture did not draw the game"

func TestRenderWorkerDeliversTheVideoWithItsPictureDefects(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	id := uuid.New()
	plan := minimalKillPlan()
	repo.jobs[id] = &job.Job{ID: id, Status: job.StatusRecorded, Rules: rules.Default(), KillPlan: &plan}
	result := recordingResultWithSegment("", "C:/stale/seg-001.mp4")
	result.Artifacts[0].PictureDefects = blackStretch()
	putJSON(t, store, recording.ResultArtifactKey(id), result)
	_ = store.Put(mustSegmentClipKey(t, id, "seg-001"), bytes.NewReader([]byte("clip")))

	w := NewRenderWorker(repo, store, RenderWorkerConfig{WorkDir: t.TempDir(), EditorPath: "zv-editor"})
	w.runner = &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		outDir, publishDir := argValue(args, "--out"), argValue(args, "--publish-dir")
		video := filepath.Join(publishDir, "seg-001.mp4")
		for path, body := range map[string]string{
			video: "video",
			filepath.Join(outDir, "edit-manifest.json"):     `{"shorts":[{"segment_id":"seg-001"}]}`,
			filepath.Join(publishDir, "pack-manifest.json"): `{"items":[{"segment_id":"seg-001"}]}`,
			filepath.Join(publishDir, "index.html"):         `<html></html>`,
			filepath.Join(publishDir, "publish-summary.md"): `summary`,
		} {
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		return nil, writeJSONFile(filepath.Join(outDir, "shorts-result.json"), editor.Result{
			Preset:     editor.PresetViral60Clean,
			OutputDir:  outDir,
			PublishDir: publishDir,
			Shorts:     []editor.ShortResult{{SegmentID: "seg-001", Output: video, PublishPath: video, CoverPath: video, CaptionPath: video, RenderLogPath: video}},
		})
	}}
	task, err := tasks.NewRenderVariantTask(id, editor.PresetViral60Clean, "", 0, nil, renderplan.EditRequest{}, nil)
	if err != nil {
		t.Fatal(err)
	}

	if err := w.HandleRenderVariant(context.Background(), task); err != nil {
		t.Fatalf("HandleRenderVariant error = %v", err)
	}

	var state renderplan.RenderVariantState
	if err := json.Unmarshal(store.files[mustRenderVariantStatusKey(t, id, editor.PresetViral60Clean)], &state); err != nil {
		t.Fatal(err)
	}
	if state.Status != renderplan.RenderVariantStatusReady || !slices.Contains(state.Warnings, blackStretchWarning) {
		t.Fatalf("render state = %q %q, want ready with %q", state.Status, state.Warnings, blackStretchWarning)
	}
}

func TestRenderPictureWarningsSkipAReplayTheVideoLacks(t *testing.T) {
	captured := recording.RecordingResult{Artifacts: []recording.RecordingArtifact{
		{SegmentID: "seg-001", PictureDefects: blackStretch()},
		{SegmentID: "seg-001-victim", PictureDefects: blackStretch()},
	}}
	got, err := renderPictureWarnings(captured, renderplan.EditRequest{})
	if err != nil || !slices.Equal(got, []string{blackStretchWarning}) {
		t.Fatalf("warnings without the replay = %q, %v", got, err)
	}
	if got, err = renderPictureWarnings(captured, renderplan.EditRequest{VictimReplay: true}); err != nil || len(got) != 2 {
		t.Fatalf("warnings with the replay = %q, %v, want the play and its replay", got, err)
	}
}

func TestFullDemoPictureWarningsOnlyNameWhatThePlanPlays(t *testing.T) {
	old, published, on := publishedCameraResult(t, func(s recording.RecordingSegment) int { return s.TickEnd })
	cameraID := on.SecondCamera.Windows[0].ID
	for i := range published.Artifacts {
		if published.Artifacts[i].SegmentID != "" {
			published.Artifacts[i].PictureDefects = []recording.PictureDefect{{Kind: recording.PictureDefectFrozen, StartSeconds: 0, Seconds: 0.5, Frames: 30}}
		}
	}
	camera := func(warnings []string) bool {
		return slices.ContainsFunc(warnings, func(w string) bool { return strings.HasPrefix(w, "segment "+cameraID+" ") })
	}

	withCamera := cameraSnapshot(on)
	got, err := renderPictureWarnings(published, renderplan.EditRequest{FullDemo: &withCamera})
	if err != nil || !camera(got) || len(got) <= len(on.SecondCamera.Windows) {
		t.Fatalf("warnings with the camera = %q, %v, want rounds and camera", got, err)
	}
	withoutCamera := cameraSnapshot(*old.Plan.FullDemo)
	if got, err = renderPictureWarnings(published, renderplan.EditRequest{FullDemo: &withoutCamera}); err != nil || camera(got) || len(got) == 0 {
		t.Fatalf("warnings without the camera = %q, %v, want only rounds", got, err)
	}

	effective, err := effectiveFullDemo(published, withoutCamera)
	if err != nil {
		t.Fatal(err)
	}
	trimmed := effective
	trimmed.Rounds = slices.Clone(effective.Rounds[:1])
	trimmed.Rounds[0].RequestedStartTick += published.Plan.Tickrate
	if got, err = published.FullDemoPictureWarnings(trimmed); err != nil || len(got) != 0 {
		t.Fatalf("warnings = %q, %v, want none for dropped rounds and a trimmed start", got, err)
	}
}

func TestMergeRecordingResultsKeepsThePictureWarningsOfReusedSegments(t *testing.T) {
	plan := multiSegmentKillPlan("seg-001", "seg-002")
	capture := func(id string) recording.RecordingResult {
		only, err := filterKillPlanSegments(&plan, []string{id})
		if err != nil {
			t.Fatal(err)
		}
		recordingPlan, err := recording.NewPlanFromKillPlan(*only, "demo.dem", t.TempDir(), recording.DefaultStreamConfig())
		if err != nil {
			t.Fatal(err)
		}
		return recording.RecordingResult{Plan: recordingPlan, Artifacts: []recording.RecordingArtifact{{SegmentID: id, Role: "segment", Type: "video", Path: id + ".mp4", SizeBytes: 1}}}
	}
	prev, next := capture("seg-001"), capture("seg-002")
	prev.Artifacts[0].PictureDefects = blackStretch()

	merged, err := mergeRecordingResults(prev, next, &plan)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(merged.Warnings, []string{blackStretchWarning}) {
		t.Fatalf("warnings = %q, want %q", merged.Warnings, blackStretchWarning)
	}
}
