package editor

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
)

func TestFullDemoVideoReuseRequiresMatchingVisualInputsAndBytes(t *testing.T) {
	dir := t.TempDir()
	s := fullDemoItemOverlayFixtureShort(dir)
	for _, effect := range s.Effects {
		if err := os.WriteFile(effect.Path, []byte("original"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	s.fullDemo.recording.Artifacts = []recording.RecordingArtifact{{SegmentID: "round-001", Type: "video", Role: "segment", ContentSHA256: strings.Repeat("a", 64)}}
	ctx := context.Background()
	key := fullDemoVideoFingerprint(ctx, s)
	if key == "" {
		t.Fatal("missing video fingerprint")
	}
	s.FullDemo.Effective.Options.Audio.Game.Gain = .123
	s.FullDemo.Effective.Revision++
	if fullDemoVideoFingerprint(ctx, s) != key {
		t.Fatal("audio edit invalidated video")
	}
	s.Parts[0].CaptureTickStart++
	if fullDemoVideoFingerprint(ctx, s) == key {
		t.Fatal("capture offset ignored")
	}
	s.Parts[0].CaptureTickStart--
	if err := os.WriteFile(s.Effects[0].Path, []byte("modified"), 0600); err != nil {
		t.Fatal(err)
	}
	if fullDemoVideoFingerprint(ctx, s) == key {
		t.Fatal("same path different image reused")
	}
	path := filepath.Join(dir, "previous.mp4")
	if err := os.WriteFile(path, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	digest, err := mediaassets.FileDigest(ctx, path, 100)
	if err != nil {
		t.Fatal(err)
	}
	prior := FullDemoPrevious{VideoFingerprint: key, SHA256: digest, Path: path}
	if !prior.reusableVideo(ctx, key) || prior.reusableVideo(ctx, strings.Repeat("0", 64)) {
		t.Fatal("wrong reuse decision")
	}
	if err := os.WriteFile(path, []byte("wrong"), 0600); err != nil {
		t.Fatal(err)
	}
	if prior.reusableVideo(ctx, key) {
		t.Fatal("changed media reused")
	}
}

func TestFullDemoVoiceReuseAndProgress(t *testing.T) {
	v := FullDemoLocalVoice{SHA256: strings.Repeat("b", 64)}
	p := FullDemoPrevious{VideoMS: 300, AudioMS: 100, Tracks: []FullDemoTrackLevel{{Role: "team-voice", SourceSHA256: v.SHA256, ReferenceFilter: "A", Measurement: LoudnessMeasurement{Status: "silent"}}}}
	if p.voiceMeasurement(v, "A") == nil || p.voiceMeasurement(v, "B") != nil {
		t.Fatal("reference mismatch")
	}
	p.Tracks[0].Measurement.Status = "measured"
	if p.voiceMeasurement(v, "A") != nil {
		t.Fatal("incomplete loudness evidence accepted")
	}
	var got float64
	b := newFullDemoBranchProgress(func(_ string, f float64) { got = f })
	b.adjust(&p)
	b.video()("", 1)
	if got != .75 {
		t.Fatalf("progress %.2f", got)
	}
	b.audio()("", 1)
	if got != 1 {
		t.Fatalf("progress %.2f", got)
	}
}

func TestFullDemoCoverOnlyTouchesFirstItem(t *testing.T) {
	s := fullDemoItemOverlayFixtureShort(t.TempDir())
	s.CoverFirstFrame = true
	s.CoverTimeSeconds = 1
	s.Effects = nil
	d := &s.FullDemo.Effective
	d.Timeline = []recapplan.TimelineItem{{EndFrame: 120}, {StartFrame: 120, EndFrame: 300}}
	if !fullDemoItemOverlayEligible(s) {
		t.Fatal("local cover forced a global encode")
	}
	for i, item := range d.Timeline {
		graph, _ := fullDemoItemVideoClauses(s, item, "[0:v]null", nil, 1)
		if strings.Contains(strings.Join(graph, ";"), "cffreeze") != (i == 0) {
			t.Fatalf("item %d: %v", i, graph)
		}
	}
	s.CoverTimeSeconds = 2
	if fullDemoItemOverlayEligible(s) {
		t.Fatal("cover outside first item")
	}
	if !slices.Contains(buildFullDemoProgramCommand("ffmpeg", s), "-filter_complex") {
		t.Fatal("lost global freeze")
	}
}

func TestFullDemoCUDARetryOnlyForDeviceFailure(t *testing.T) {
	t.Setenv("ZV_CUDA_SCALE", "1")
	s := fullDemoItemOverlayFixtureShort(t.TempDir())
	s.VideoEncoder = VideoEncoderNVENC
	s.FullDemo.Effective.Options.Capture.ProSettings.Scaling = "stretched"
	item := recapplan.TimelineItem{Role: "round"}
	cpu := []string{"ffmpeg", "-i", "game", "-filter_complex", "[0:v]fps=60,scale=1920:1080,setsar=1,format=yuv420p[v]"}
	for _, failure := range []string{"CUDA unavailable", "no space left"} {
		calls := 0
		err := runFullDemoVideoFilter(context.Background(), s, item, cpu, func(args []string) error {
			calls++
			if calls == 1 {
				if !strings.Contains(strings.Join(args, " "), "scale_cuda=") {
					t.Fatal(args)
				}
				return errors.New(failure)
			}
			if !slices.Equal(args, cpu) {
				t.Fatal("fallback changed")
			}
			return nil
		})
		if (err == nil) != (calls == 2 && failure == "CUDA unavailable") || (calls == 2) != (failure == "CUDA unavailable") {
			t.Fatalf("calls=%d err=%v", calls, err)
		}
	}
}
