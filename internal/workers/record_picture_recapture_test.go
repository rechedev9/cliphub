package workers

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/rules"
)

func buildValidFakeAttemptResult(t *testing.T, args []string, segIDs []string, clipContent map[string]string) recording.RecordingResult {
	t.Helper()
	outDir := argValue(args, "--out")
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		t.Fatal(err)
	}
	var plan killplan.Plan
	if err := readJSONFile(argValue(args, "--killplan"), &plan); err != nil {
		t.Fatalf("read killplan: %v", err)
	}
	scriptPath := filepath.Join(outDir, "recording.js")
	if err := os.WriteFile(scriptPath, []byte("script"), 0o644); err != nil {
		t.Fatal(err)
	}
	stream := recording.DefaultStreamConfig()
	stream.HUDMode = recording.HUDMode(argValue(args, "--hud"))
	stream.PortraitSafeKillfeed = hasArg(args, "--portrait-safe-killfeed")
	recordingPlan, err := recording.NewPlanFromKillPlan(plan, argValue(args, "--demo"), outDir, stream)
	if err != nil {
		t.Fatalf("build recording plan: %v", err)
	}
	result := recording.RecordingResult{
		Plan:            recordingPlan,
		Script:          scriptPath,
		CaptureMode:     recording.CaptureModeReal,
		CaptureVerified: true,
	}
	result.CaptureInputFingerprint, _ = recording.CaptureInputFingerprint(result.Plan)
	for _, id := range segIDs {
		segPath := filepath.Join(outDir, "segments", id+".mp4")
		if err := os.MkdirAll(filepath.Dir(segPath), 0o755); err != nil {
			t.Fatal(err)
		}
		data := clipContent[id]
		if data == "" {
			data = "valid-" + id
		}
		if err := os.WriteFile(segPath, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
		result.Artifacts = append(result.Artifacts, recording.RecordingArtifact{
			SegmentID: id,
			Role:      "segment",
			Type:      "video",
			Path:      segPath,
			SizeBytes: int64(len(data)),
		})
	}
	return result
}

func TestRecordWorkerAutoRecapturesInvalidPictureSegmentOnceAndMergesValidClips(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	id := uuid.New()
	plan := multiSegmentKillPlan("seg-001", "seg-002", "seg-003")
	repo.jobs[id] = &job.Job{
		ID:       id,
		Status:   job.StatusParsed,
		DemoPath: "demos/test.dem",
		Rules:    rules.Default(),
		KillPlan: &plan,
	}
	if err := store.Put("demos/test.dem", bytes.NewReader([]byte("demo"))); err != nil {
		t.Fatal(err)
	}

	var calls [][]string
	w := NewRecordWorker(repo, store, RecordWorkerConfig{
		WorkDir:      t.TempDir(),
		RecorderPath: "zv-recorder",
		HLAEPath:     "HLAE.exe",
		CS2Path:      "cs2.exe",
	})
	w.runner = &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		var attemptPlan killplan.Plan
		if err := readJSONFile(argValue(args, "--killplan"), &attemptPlan); err != nil {
			t.Fatal(err)
		}
		segIDs := make([]string, len(attemptPlan.Segments))
		for i, seg := range attemptPlan.Segments {
			segIDs[i] = seg.ID
		}
		calls = append(calls, segIDs)

		outDir := argValue(args, "--out")
		if len(calls) == 1 {
			result := buildValidFakeAttemptResult(t, args, segIDs, map[string]string{
				"seg-001": "good-1",
				"seg-002": "black-2",
				"seg-003": "good-3",
			})
			result.InvalidSegmentIDs = []string{"seg-002"}
			result.Warnings = []string{
				"segment seg-001 picture frozen for 0.300s from 1.000s (18 repeated frames)",
				"segment seg-002 black picture (mean luma 16.0)",
			}
			result.Error = "capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry"
			if err := writeJSONFile(filepath.Join(outDir, "recording-result.json"), result); err != nil {
				t.Fatal(err)
			}
			return []byte(result.Error), errors.New("exit status 1: error: " + result.Error)
		}

		result := buildValidFakeAttemptResult(t, args, segIDs, map[string]string{
			"seg-002": "recaptured-good-2",
		})
		if err := writeJSONFile(filepath.Join(outDir, "recording-result.json"), result); err != nil {
			t.Fatal(err)
		}
		return []byte("recorded"), nil
	}}

	if err := w.HandleRecordDemo(context.Background(), recordTask(t, id)); err != nil {
		t.Fatalf("HandleRecordDemo error = %v", err)
	}
	if len(calls) != 2 {
		t.Fatalf("recorder calls = %d (%v), want 2", len(calls), calls)
	}
	if !reflect.DeepEqual(calls[0], []string{"seg-001", "seg-002", "seg-003"}) {
		t.Fatalf("first call segments = %v, want all 3", calls[0])
	}
	if !reflect.DeepEqual(calls[1], []string{"seg-002"}) {
		t.Fatalf("recapture call segments = %v, want only [seg-002]", calls[1])
	}
	if got := repo.jobs[id]; got.Status != job.StatusRecorded || got.FailureReason != "" {
		t.Fatalf("job = %s/%q, want recorded without failure", got.Status, got.FailureReason)
	}

	wantClips := map[string]string{
		"seg-001": "good-1",
		"seg-002": "recaptured-good-2",
		"seg-003": "good-3",
	}
	for segID, wantBody := range wantClips {
		key := mustSegmentClipKey(t, id, segID)
		if got := string(store.files[key]); got != wantBody {
			t.Fatalf("stored clip %s = %q, want %q", segID, got, wantBody)
		}
	}

	durable := storedRecordingResult(t, store, id)
	if err := recording.ValidateUploadResult(durable); err != nil {
		t.Fatalf("ValidateUploadResult(durable) = %v", err)
	}
	if len(durable.Warnings) != 1 || !strings.Contains(durable.Warnings[0], "seg-001") {
		t.Fatalf("durable warnings = %v, want seg-001 warning kept and invalid seg-002 warning dropped", durable.Warnings)
	}
}

func TestRecordWorkerFailsAfterOnePictureRecaptureWithoutThirdAttempt(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	id := uuid.New()
	plan := multiSegmentKillPlan("seg-001", "seg-002")
	repo.jobs[id] = &job.Job{
		ID:       id,
		Status:   job.StatusParsed,
		DemoPath: "demos/test.dem",
		Rules:    rules.Default(),
		KillPlan: &plan,
	}
	if err := store.Put("demos/test.dem", bytes.NewReader([]byte("demo"))); err != nil {
		t.Fatal(err)
	}

	var calls [][]string
	w := NewRecordWorker(repo, store, RecordWorkerConfig{
		WorkDir:      t.TempDir(),
		RecorderPath: "zv-recorder",
		HLAEPath:     "HLAE.exe",
		CS2Path:      "cs2.exe",
	})
	w.runner = &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		var attemptPlan killplan.Plan
		if err := readJSONFile(argValue(args, "--killplan"), &attemptPlan); err != nil {
			t.Fatal(err)
		}
		segIDs := make([]string, len(attemptPlan.Segments))
		for i, seg := range attemptPlan.Segments {
			segIDs[i] = seg.ID
		}
		calls = append(calls, segIDs)

		outDir := argValue(args, "--out")
		result := buildValidFakeAttemptResult(t, args, segIDs, nil)
		result.InvalidSegmentIDs = []string{"seg-002"}
		result.Error = "capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry"
		if err := writeJSONFile(filepath.Join(outDir, "recording-result.json"), result); err != nil {
			t.Fatal(err)
		}
		return []byte(result.Error), errors.New("exit status 1: error: " + result.Error)
	}}

	err := w.HandleRecordDemo(context.Background(), recordTask(t, id))
	if err == nil {
		t.Fatal("HandleRecordDemo error = nil, want capture_picture_invalid failure")
	}
	if len(calls) != 2 {
		t.Fatalf("recorder calls = %d (%v), want exactly 2 (initial + 1 recapture)", len(calls), calls)
	}
	if !reflect.DeepEqual(calls[1], []string{"seg-002"}) {
		t.Fatalf("recapture call segments = %v, want only [seg-002]", calls[1])
	}
	got := repo.jobs[id]
	if got.Status != job.StatusFailed {
		t.Fatalf("job status = %s, want failed", got.Status)
	}
	if !strings.HasPrefix(got.FailureReason, recording.PictureInvalidPrefix) || !strings.Contains(got.FailureReason, "seg-002") {
		t.Fatalf("FailureReason = %q, want capture_picture_invalid naming seg-002", got.FailureReason)
	}
	if obs.ClassOf(got.FailureReason) != obs.ClassCapturePictureInvalid {
		t.Fatalf("obs.ClassOf(%q) = %q, want %q", got.FailureReason, obs.ClassOf(got.FailureReason), obs.ClassCapturePictureInvalid)
	}
}

func TestRecordWorkerPictureRecaptureFailurePreservesPriorCommit(t *testing.T) {
	repo, store, id := seededRecordingPublicationJob(t)
	resultKey := recording.ResultArtifactKey(id)
	clip1Key := mustSegmentClipKey(t, id, "seg-001")
	beforeResult := bytes.Clone(store.files[resultKey])
	beforeClip1 := bytes.Clone(store.files[clip1Key])

	calls := 0
	w := NewRecordWorker(repo, store, RecordWorkerConfig{
		WorkDir:      t.TempDir(),
		RecorderPath: "zv-recorder",
		HLAEPath:     "HLAE.exe",
		CS2Path:      "cs2.exe",
	})
	w.runner = &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		calls++
		outDir := argValue(args, "--out")
		result := buildValidFakeAttemptResult(t, args, []string{"seg-001"}, nil)
		result.InvalidSegmentIDs = []string{"seg-001"}
		result.Error = "capture_picture_invalid: seg-001 (frozen picture (7.0s frozen, 88% of clip)); disable overlays or check CS2 video settings and retry"
		if err := writeJSONFile(filepath.Join(outDir, "recording-result.json"), result); err != nil {
			t.Fatal(err)
		}
		return []byte(result.Error), errors.New("exit status 1: error: " + result.Error)
	}}

	err := w.HandleRecordDemo(context.Background(), recordTaskFor(t, id, []string{"seg-001", "seg-002"}))
	if err == nil || !strings.HasPrefix(err.Error(), recording.PictureInvalidPrefix) {
		t.Fatalf("HandleRecordDemo error = %v, want capture_picture_invalid", err)
	}
	if calls != 2 {
		t.Fatalf("recorder calls = %d, want 2", calls)
	}
	if got := repo.jobs[id]; got.Status != job.StatusRecorded || got.FailureReason != "" {
		t.Fatalf("job = %s/%q, want preserved recorded state", got.Status, got.FailureReason)
	}
	if !bytes.Equal(store.files[resultKey], beforeResult) || !bytes.Equal(store.files[clip1Key], beforeClip1) {
		t.Fatal("failed picture recapture mutated previous recording commit")
	}
}
