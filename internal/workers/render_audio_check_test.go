package workers

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"math"
	"os"
	"os/exec"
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

func toneWithGapWAV(gapAt float64) []byte {
	const rate = 48000
	var b bytes.Buffer
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, uint32(36+rate*3*2))
	b.WriteString("WAVEfmt ")
	for _, field := range []any{uint32(16), uint16(1), uint16(1), uint32(rate), uint32(rate * 2), uint16(2), uint16(16)} {
		_ = binary.Write(&b, binary.LittleEndian, field)
	}
	b.WriteString("data")
	_ = binary.Write(&b, binary.LittleEndian, uint32(rate*3*2))
	gapStart, gapEnd := int(gapAt*rate), int((gapAt+0.012)*rate)
	for i := range rate * 3 {
		v := int16(4000 * math.Sin(2*math.Pi*220*float64(i)/rate))
		if i >= gapStart && i < gapEnd {
			v = 0
		}
		_ = binary.Write(&b, binary.LittleEndian, v)
	}
	return b.Bytes()
}

func TestRenderWorkerDeliversTheVideoWithItsAudioDefects(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not found")
	}
	captured := "audio defect: click at 2.000s in take take0000 of segment seg-001, first seen in HLAE audio"
	for _, tc := range []struct {
		name    string
		defects []recording.AudioDefect
		want    []string
	}{
		{
			name: "clean capture",
			want: []string{"audio defect: gap at 1.000s in video seg-001, first seen in final video"},
		},
		{
			name:    "defective capture",
			defects: []recording.AudioDefect{{Kind: recording.AudioDefectClick, Seconds: 2, Stage: recording.AudioStageHLAE}},
			want:    []string{captured, "audio defect: gap at 1.000s in video seg-001, seen in final video; its capture already has audio defects"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := newFakeRepo()
			store := newFakeStorage()
			id := uuid.New()
			plan := minimalKillPlan()
			repo.jobs[id] = &job.Job{ID: id, Status: job.StatusRecorded, Rules: rules.Default(), KillPlan: &plan}
			result := recordingResultWithSegment("", "C:/stale/seg-001.mp4")
			result.Artifacts[0].TakeID = "take0000"
			result.Artifacts[0].AudioDefects = tc.defects
			putJSON(t, store, recording.ResultArtifactKey(id), result)
			_ = store.Put(mustSegmentClipKey(t, id, "seg-001"), bytes.NewReader([]byte("clip")))

			w := NewRenderWorker(repo, store, RenderWorkerConfig{WorkDir: t.TempDir(), EditorPath: "zv-editor"})
			w.runner = &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
				outDir, publishDir := argValue(args, "--out"), argValue(args, "--publish-dir")
				video := filepath.Join(publishDir, "seg-001.mp4")
				for path, body := range map[string][]byte{
					video: toneWithGapWAV(1),
					filepath.Join(outDir, "edit-manifest.json"):     []byte(`{"shorts":[{"segment_id":"seg-001"}]}`),
					filepath.Join(publishDir, "pack-manifest.json"): []byte(`{"items":[{"segment_id":"seg-001"}]}`),
					filepath.Join(publishDir, "index.html"):         []byte(`<html></html>`),
					filepath.Join(publishDir, "publish-summary.md"): []byte(`summary`),
				} {
					if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
						t.Fatal(err)
					}
					if err := os.WriteFile(path, body, 0o600); err != nil {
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
			if state.Status != renderplan.RenderVariantStatusReady {
				t.Fatalf("render state = %q, want ready", state.Status)
			}
			got := slices.DeleteFunc(slices.Clone(state.Warnings), func(w string) bool { return !bytes.HasPrefix([]byte(w), []byte(recording.AudioDefectPrefix)) })
			if !slices.Equal(got, tc.want) {
				t.Fatalf("audio warnings = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestMergeCapturedAttemptsKeepsTheAudioWarningsOfReusedSegments(t *testing.T) {
	plan := minimalKillPlan()
	prev := recordingResultWithSegment("", "C:/old/seg-001.mp4")
	prev.Artifacts[0].TakeID = "take0000"
	prev.Artifacts[0].AudioDefects = []recording.AudioDefect{{Kind: recording.AudioDefectGap, Seconds: 1.5, Stage: recording.AudioStageSegment}}

	merged, err := mergeCapturedAttempts(recording.RecordingResult{}, false, nil, prev, &plan)
	if err != nil {
		t.Fatal(err)
	}

	want := "audio defect: gap at 1.500s in take take0000 of segment seg-001, first seen in muxed segment"
	if !slices.Contains(merged.Warnings, want) {
		t.Fatalf("warnings = %q, want %q", merged.Warnings, want)
	}
}
