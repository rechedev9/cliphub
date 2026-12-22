package recording

import (
	"context"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Generated 60 fps clips encoded like an HLAE libx264 capture. The frozen ones
// reproduce the 2026-10-09 capture whose frame count was exactly as planned.
func TestFrozenPictureDetection(t *testing.T) {
	ffmpeg := FindFFmpeg()
	if ffmpeg == "" {
		t.Fatal("FFmpeg is required for the frozen picture regression")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	dir := t.TempDir()
	encode := func(name, source string) string {
		t.Helper()
		path := filepath.Join(dir, name+".mp4")
		output, err := exec.CommandContext(ctx, ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", source,
			"-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", path).CombinedOutput()
		if err != nil {
			t.Fatalf("FFmpeg: %v\n%s", err, output)
		}
		return path
	}
	const moving = "testsrc2=size=320x180:rate=60:duration=3"
	clips := map[string]string{
		"moving": encode("moving", moving),
		// The picture stops for the last second while the frame count stays 180.
		"frozen-tail": encode("frozen-tail", "testsrc2=size=320x180:rate=60:duration=2,tpad=stop_mode=clone:stop_duration=1"),
		// Upstream shape: frozen after the round ends, moving again at the respawn.
		"frozen-then-resumes": encode("frozen-then-resumes", moving+",loop=loop=45:size=1:start=90"),
		"short-hitch":         encode("short-hitch", moving+",loop=loop=6:size=1:start=90"),
		// Six frozen seconds always contain a keyframe at the default 250 frame interval.
		"frozen-across-keyframe": encode("frozen-across-keyframe", "testsrc2=size=320x180:rate=60:duration=2,tpad=stop_mode=clone:stop_duration=6"),
		// A held angle: nothing moves except a 4x4 pixel marker.
		"low-motion": encode("low-motion", "color=c=gray:size=320x180:rate=60:duration=3[bg];color=c=white:size=4x4:rate=60:duration=3[dot];[bg][dot]overlay=x='mod(n,60)':y=20"),
	}

	for _, tc := range []struct {
		clip                   string
		wantStart, wantSeconds float64
	}{
		{clip: "moving"},
		{clip: "low-motion"},
		{clip: "short-hitch"},
		{clip: "frozen-tail", wantStart: 2.0, wantSeconds: 1.0},
		{clip: "frozen-then-resumes", wantStart: 1.5, wantSeconds: 0.75},
		{clip: "frozen-across-keyframe", wantStart: 2.0, wantSeconds: 6.0},
	} {
		t.Run(tc.clip, func(t *testing.T) {
			analysis, err := AnalyzeClipPicture(ctx, ffmpeg, clips[tc.clip])
			if err != nil {
				t.Fatal(err)
			}
			runs := analysis.FrozenRuns
			if tc.wantSeconds == 0 {
				if len(runs) != 0 {
					t.Fatalf("frozen runs = %+v, want none", runs)
				}
				return
			}
			if len(runs) != 1 {
				t.Fatalf("frozen runs = %+v, want exactly one", runs)
			}
			// The encoder keeps refining a still picture, which can hide its first frames.
			const refinement = 0.25
			run := runs[0]
			end := run.StartSeconds + run.Seconds
			if run.StartSeconds < tc.wantStart || run.StartSeconds > tc.wantStart+refinement ||
				math.Abs(end-(tc.wantStart+tc.wantSeconds)) > 0.05 || run.Frames != int(math.Round(run.Seconds*60)) {
				t.Fatalf("frozen run = %+v, want about %.2fs from %.2fs", run, tc.wantSeconds, tc.wantStart)
			}
		})
	}

	t.Run("warnings name frozen segment clips only", func(t *testing.T) {
		unreadable := filepath.Join(dir, "unreadable.mp4")
		if err := os.WriteFile(unreadable, []byte("not a video"), 0o600); err != nil {
			t.Fatal(err)
		}
		artifacts := []RecordingArtifact{
			{SegmentID: "seg-001", Role: "raw", Type: "video", Path: clips["frozen-tail"], SizeBytes: 1},
			{SegmentID: "seg-001", Role: "segment", Type: "video", Path: clips["frozen-tail"], SizeBytes: 1},
			{SegmentID: "seg-002", Role: "segment", Type: "video", Path: clips["moving"], SizeBytes: 1},
			{SegmentID: "seg-003", Role: "segment", Type: "video", Path: unreadable, SizeBytes: 1},
		}
		warnings := FrozenPictureWarnings(ctx, ffmpeg, artifacts)
		if len(warnings) != 2 || !strings.HasPrefix(warnings[0], "segment seg-001 picture frozen for ") ||
			!strings.HasPrefix(warnings[1], "segment seg-003 frozen picture check failed: ") {
			t.Fatalf("warnings = %q, want one frozen run for seg-001 and one failed check for seg-003", warnings)
		}
		if got := FrozenPictureWarnings(ctx, "", artifacts); len(got) != 1 || !strings.Contains(got[0], "ffmpeg not found") {
			t.Fatalf("warnings without FFmpeg = %q, want the skipped check reported", got)
		}
	})

	t.Run("a partly black clip keeps one black defect and is delivered", func(t *testing.T) {
		const hud = "color=c=white:size=40x20:rate=60:duration=5[hud];[bg][hud]overlay=x=10:y=10"
		alive := encode("black-until-death", "color=c=black:size=320x180:rate=60:duration=3[b];testsrc2=size=320x180:rate=60:duration=2[g];[b][g]concat[bg];"+hud)
		blink := encode("black-blink", "testsrc2=size=320x180:rate=60:duration=2[a];color=c=black:size=320x180:rate=60:duration=0.5[b];testsrc2=size=320x180:rate=60:duration=2.5[g];[a][b][g]concat=n=3[bg];"+hud)
		artifacts := []RecordingArtifact{
			{SegmentID: "seg-alive", Role: "segment", Type: "video", Path: alive, SizeBytes: 1, DurationSeconds: 5},
			{SegmentID: "seg-blink", Role: "segment", Type: "video", Path: blink, SizeBytes: 1, DurationSeconds: 5},
		}
		report := EvaluatePictureQuality(ctx, ffmpeg, artifacts)
		if len(report.Invalid) != 0 {
			t.Fatalf("invalid segments = %+v, want none", report.Invalid)
		}
		defects := artifacts[0].PictureDefects
		if len(defects) != 1 || defects[0].Kind != PictureDefectBlack || defects[0].StartSeconds != 0 || math.Abs(defects[0].Seconds-3) > 0.05 {
			t.Fatalf("defects = %+v, want one black stretch of 3 s from the start", defects)
		}
		if !slices.Contains(report.Warnings, PictureDefectWarnings(artifacts[0])[0]) || !IsPictureDefectWarning(report.Warnings[0]) {
			t.Fatalf("warnings = %q, want the black stretch", report.Warnings)
		}
		for _, defect := range artifacts[1].PictureDefects {
			if defect.Kind == PictureDefectBlack {
				t.Fatalf("a half second of black was reported: %+v", defect)
			}
		}
	})

	t.Run("picture quality distinguishes warnings from invalid black and frozen clips", func(t *testing.T) {
		black := encode("black", "color=c=black:size=320x180:rate=60:duration=2")
		blackWithHUD := encode("black-hud", "color=c=black:size=320x180:rate=60:duration=2[bg];color=c=white:size=40x20:rate=60:duration=2[hud];[bg][hud]overlay=x=10:y=10")
		darkScene := encode("dark-scene", "color=c=#181818:size=320x180:rate=60:duration=2[bg];color=c=#303030:size=40x40:rate=60:duration=2[box];[bg][box]overlay=x='mod(n,120)':y=40")
		briefFade := encode("brief-fade", "testsrc2=size=320x180:rate=60:duration=4,fade=t=out:st=3.2:d=0.4")

		artifacts := []RecordingArtifact{
			{SegmentID: "seg-moving", Role: "segment", Type: "video", Path: clips["moving"], SizeBytes: 1, DurationSeconds: 3},
			{SegmentID: "seg-low", Role: "segment", Type: "video", Path: clips["low-motion"], SizeBytes: 1, DurationSeconds: 3},
			{SegmentID: "seg-hitch", Role: "segment", Type: "video", Path: clips["short-hitch"], SizeBytes: 1, DurationSeconds: 3},
			{SegmentID: "seg-tail", Role: "segment", Type: "video", Path: clips["frozen-tail"], SizeBytes: 1, DurationSeconds: 3},
			{SegmentID: "seg-dark", Role: "segment", Type: "video", Path: darkScene, SizeBytes: 1, DurationSeconds: 2},
			{SegmentID: "seg-fade", Role: "segment", Type: "video", Path: briefFade, SizeBytes: 1, DurationSeconds: 4},
			{SegmentID: "seg-black", Role: "segment", Type: "video", Path: black, SizeBytes: 1, DurationSeconds: 2},
			{SegmentID: "seg-hud", Role: "segment", Type: "video", Path: blackWithHUD, SizeBytes: 1, DurationSeconds: 2},
			{SegmentID: "seg-frozen", Role: "segment", Type: "video", Path: clips["frozen-across-keyframe"], SizeBytes: 1, DurationSeconds: 8},
		}

		report := EvaluatePictureQuality(ctx, ffmpeg, artifacts)
		if len(report.Invalid) != 3 {
			t.Fatalf("invalid segments = %+v, want 3 (seg-black, seg-hud, seg-frozen)", report.Invalid)
		}
		gotInvalid := map[string]string{}
		for _, item := range report.Invalid {
			gotInvalid[item.SegmentID] = item.Reason
		}
		for _, id := range []string{"seg-black", "seg-hud", "seg-frozen"} {
			if _, ok := gotInvalid[id]; !ok {
				t.Fatalf("expected %s in invalid segments, got %+v", id, report.Invalid)
			}
		}
		for _, id := range []string{"seg-moving", "seg-low", "seg-hitch", "seg-tail", "seg-dark", "seg-fade"} {
			if reason, ok := gotInvalid[id]; ok {
				t.Fatalf("unexpected invalid segment %s: %s", id, reason)
			}
		}
		err := FormatPictureInvalidError(report.Invalid)
		if err == nil || !strings.HasPrefix(err.Error(), PictureInvalidPrefix) {
			t.Fatalf("FormatPictureInvalidError = %v, want prefix %q", err, PictureInvalidPrefix)
		}
	})
}
