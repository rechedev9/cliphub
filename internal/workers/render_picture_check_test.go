package workers

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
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

func TestRenderPictureWarningsOnlyNameClipsInTheVideo(t *testing.T) {
	captured := recording.RecordingResult{Artifacts: []recording.RecordingArtifact{
		{SegmentID: "seg-001", PictureDefects: blackStretch()},
		{SegmentID: "seg-001-victim", PictureDefects: blackStretch()},
		{SegmentID: "seg-002", PictureDefects: blackStretch()},
	}}
	if got := renderPictureWarnings(captured, []string{"seg-001"}, false); !slices.Equal(got, []string{blackStretchWarning}) {
		t.Fatalf("warnings without the replay = %q", got)
	}
	if got := renderPictureWarnings(captured, []string{"seg-001"}, true); len(got) != 2 {
		t.Fatalf("warnings with the replay = %q, want the play and its replay", got)
	}
	if got := renderPictureWarnings(captured, nil, false); len(got) != 2 {
		t.Fatalf("warnings of every play = %q, want seg-001 and seg-002", got)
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
