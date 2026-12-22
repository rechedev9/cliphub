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
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/parser"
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
	captured := "audio defect: click at 2.000s in take take0000 of segment seg-001, first seen in HLAE audio; in video seg-001"
	twoPlays := minimalKillPlan()
	twoPlays.Segments = []killplan.Segment{
		{ID: "seg-001", Round: 1, TickStart: 640, TickEnd: 1000, Kills: []killplan.Kill{{Tick: 832, Weapon: "ak47"}}},
		{ID: "seg-002", Round: 1, TickStart: 1100, TickEnd: 1500, Kills: []killplan.Kill{{Tick: 1292, Weapon: "ak47"}}},
	}
	for _, tc := range []struct {
		name     string
		plan     killplan.Plan
		edit     renderplan.EditRequest
		segments []string
		defects  []recording.AudioDefect
		want     []string
	}{
		{
			name: "clean capture",
			plan: minimalKillPlan(),
			want: []string{"audio defect: gap at 1.000s in video seg-001, first seen in final video"},
		},
		{
			name:    "defective capture",
			plan:    minimalKillPlan(),
			defects: []recording.AudioDefect{{Kind: recording.AudioDefectClick, Seconds: 2, Stage: recording.AudioStageHLAE}},
			want:    []string{captured, "audio defect: gap at 1.000s in video seg-001, seen in final video; its capture already has audio defects"},
		},
		{
			name:     "defective capture of a play merged by the pre-roll",
			plan:     twoPlays,
			edit:     renderplan.EditRequest{PreRollSeconds: 8},
			segments: []string{"seg-002"},
			defects:  []recording.AudioDefect{{Kind: recording.AudioDefectClick, Seconds: 2, Stage: recording.AudioStageHLAE}},
			want:     []string{captured, "audio defect: gap at 1.000s in video seg-001, seen in final video; its capture already has audio defects"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := newFakeRepo()
			store := newFakeStorage()
			id := uuid.New()
			repo.jobs[id] = &job.Job{ID: id, Status: job.StatusRecorded, Rules: rules.Default(), KillPlan: &tc.plan}
			result := recordingResultWithSegment("", "C:/stale/seg-001.mp4")
			recorded, err := recording.NewPlanFromKillPlan(parser.WithPreRoll(tc.plan, tc.edit.PreRollSeconds, nil), result.Plan.DemoPath, result.Plan.OutputDir, result.Plan.Stream)
			if err != nil {
				t.Fatal(err)
			}
			result.Plan = recorded
			if result.CaptureInputFingerprint, err = recording.CaptureInputFingerprint(recorded); err != nil {
				t.Fatal(err)
			}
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
			task, err := tasks.NewRenderVariantTask(id, editor.PresetViral60Clean, "", 0, nil, tc.edit, tc.segments)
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

func writeTone(t *testing.T, name string, gapAt float64) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, toneWithGapWAV(gapAt), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRenderAudioWarningsBlameOnlyTheCaptureOfEachShort(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not found")
	}
	clip := func(id string, defects ...recording.AudioDefect) recording.RecordingArtifact {
		return recording.RecordingArtifact{SegmentID: id, TakeID: "take0000", Role: "segment", Type: "video", AudioDefects: defects}
	}
	captured := recording.RecordingResult{Artifacts: []recording.RecordingArtifact{
		clip("seg-001"),
		clip("seg-002", recording.AudioDefect{Kind: recording.AudioDefectClick, Seconds: 2, Stage: recording.AudioStageHLAE}),
		clip("seg-002-victim", recording.AudioDefect{Kind: recording.AudioDefectGap, Seconds: 1, Stage: recording.AudioStageSegment}),
		clip("seg-003", recording.AudioDefect{Kind: recording.AudioDefectGap, Seconds: 1, Stage: recording.AudioStageHLAE}),
	}}
	shorts := []editor.ShortResult{
		{SegmentID: "seg-001", PublishPath: writeTone(t, "a.wav", 1)},
		{SegmentID: "hook-text", PublishPath: writeTone(t, "b.wav", 1), Parts: []editor.ShortPart{
			{SegmentID: "seg-002-hook", IsHook: true, SourceArtifact: recording.RecordingArtifact{SegmentID: "seg-002"}},
			{SegmentID: "seg-002"}, {SegmentID: "seg-002-victim"},
		}},
		{SegmentID: "hook-none", PublishPath: writeTone(t, "c.wav", 5), Parts: []editor.ShortPart{{SegmentID: "seg-002"}}},
	}

	got := renderAudioWarnings(context.Background(), "", captured, shorts)

	want := []string{
		"audio defect: click at 2.000s in take take0000 of segment seg-002, first seen in HLAE audio; in video hook-text, hook-none",
		"audio defect: gap at 1.000s in take take0000 of segment seg-002-victim, first seen in muxed segment; in video hook-text",
		"audio defect: gap at 1.000s in video seg-001, first seen in final video",
		"audio defect: gap at 1.000s in video hook-text, seen in final video; its capture already has audio defects",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("audio warnings = %q, want %q", got, want)
	}
}

func TestRenderAudioWarningsSkipTheSilencesOfTheEdit(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not found")
	}
	held := []editor.ShortPart{{SegmentID: "seg-001", DurationSeconds: 1, HoldAfterSeconds: 0.012}, {SegmentID: "seg-002", TimelineStartSeconds: 1.012, DurationSeconds: 1.988}}
	synced := []editor.ShortPart{{SegmentID: "seg-001", DurationSeconds: 1}, {SegmentID: "seg-002", TimelineStartSeconds: 1.012, GapBeforeSeconds: 0.012, DurationSeconds: 1.988}}
	unknown := []string{"audio defect: gap at 1.000s in video seg-001, first seen in final video"}
	for _, tc := range []struct {
		name  string
		music string
		parts []editor.ShortPart
		want  []string
	}{
		{name: "music that stops there", music: writeTone(t, "track.wav", 1)},
		{name: "music that keeps playing", music: writeTone(t, "track.wav", 2), want: unknown},
		{name: "hold after a part", parts: held},
		{name: "rhythm gap before a part", parts: synced},
		{name: "plain cut", parts: []editor.ShortPart{{SegmentID: "seg-001", DurationSeconds: 1}, {SegmentID: "seg-002", TimelineStartSeconds: 1, DurationSeconds: 2}}, want: unknown},
	} {
		t.Run(tc.name, func(t *testing.T) {
			short := editor.ShortResult{SegmentID: "seg-001", PublishPath: writeTone(t, "video.wav", 1), MusicPath: tc.music, Parts: tc.parts}
			if got := renderAudioWarnings(context.Background(), "", recording.RecordingResult{}, []editor.ShortResult{short}); !slices.Equal(got, tc.want) {
				t.Fatalf("audio warnings = %q, want %q", got, tc.want)
			}
		})
	}
}
