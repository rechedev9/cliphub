package editor

import (
	"context"
	"errors"
	"image"
	"math"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func testKillfeedProbe(probe func(string, float64) (image.Image, error)) killfeedWindowProbe {
	return func(input string, samples []float64, _ image.Rectangle, yield func(float64, killfeedMeasurement) bool) error {
		for _, at := range samples {
			frame, err := probe(input, at)
			var rect image.Rectangle
			if err == nil {
				rect, _ = detectKillfeedHighlight(frame)
			}
			if !yield(at, killfeedMeasurement{rect: rect, err: err}) {
				break
			}
		}
		return nil
	}
}

func TestKillfeedOverlappingWindowsShareDecodeAndStopOnPreferredHit(t *testing.T) {
	short := ShortEdit{Input: "source.mp4", DurationSeconds: 4, Effects: []Effect{
		{Type: EffectKillfeed, AtSeconds: 1.2},
		{Type: EffectKillfeed, AtSeconds: 1},
	}}
	var calls, visited int
	warn := refineKillfeedEffects(&short, func(_ string, times []float64, _ image.Rectangle, yield func(float64, killfeedMeasurement) bool) error {
		calls++
		for _, at := range times {
			visited++
			x := int(math.Round(100 * at))
			if !yield(at, killfeedMeasurement{rect: image.Rect(x, 0, x+60, 10)}) {
				break
			}
		}
		return nil
	})
	if len(warn) != 0 || calls != 1 || visited != 2 || short.Effects[0].CropX != 155 || short.Effects[1].CropX != 135 {
		t.Fatalf("calls=%d visits=%d effects=%v warnings=%v", calls, visited, short.Effects, warn)
	}
}

func TestKillfeedBackwardWindowPrefersLatestAvailableFrame(t *testing.T) {
	short := ShortEdit{Input: "source.mp4", DurationSeconds: 2, Effects: []Effect{{Type: EffectKillfeed, AtSeconds: 1.7}}}
	refineKillfeedEffects(&short, func(_ string, times []float64, _ image.Rectangle, yield func(float64, killfeedMeasurement) bool) error {
		for _, at := range times {
			x := int(at * 100)
			if !yield(at, killfeedMeasurement{rect: image.Rect(x, 0, x+60, 10)}) {
				break
			}
		}
		return nil
	})
	if short.Effects[0].CropX != 200 {
		t.Fatal(short.Effects)
	}
}

func TestKillfeedBatchMatchesSingleSeeks(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	file := filepath.Join(t.TempDir(), "probe.mp4")
	command := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=black:s=640x360:r=60:d=3,drawbox=x=400:y=20:w=140:h=20:color=red:t=2:enable='between(n,82,94)',drawbox=x=470:y=62:w=140:h=20:color=red:t=2:enable='gte(n,96)'", "-c:v", "libx264", "-preset", "ultrafast", file)
	if log, err := command.CombinedOutput(); err != nil {
		t.Fatalf("fixture: %v: %s", err, log)
	}
	samples := []float64{1.35, 1.351, 1.55, 1.60, 1.815}
	var got []image.Rectangle
	err = ffmpegFrameProbe(ctx, ffmpeg)(file, samples, image.Rect(0, 0, 640, 360), func(at float64, m killfeedMeasurement) bool {
		got = append(got, m.rect)
		return true
	})
	if err != nil || len(got) != len(samples) {
		t.Fatalf("measurements=%v err=%v", got, err)
	}
	for i, at := range samples {
		frame, err := decodeKillfeedFrameCommand(ctx, killfeedFrameProbeCommand(ffmpeg, file, at))
		if err != nil {
			t.Fatal(err)
		}
		want, _ := detectKillfeedHighlight(frame)
		if want != got[i] {
			t.Errorf("sample %.3f: batch=%v single=%v", at, got[i], want)
		}
	}
	if !got[0].Empty() || got[1].Empty() || got[2] != got[1] || got[3].Empty() || got[3] == got[2] {
		t.Fatalf("unexpected windows: %v", got)
	}
}

func TestKillfeedBatchCancelledBeforeLaunch(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	err := ffmpegFrameProbe(ctx, "missing-ffmpeg")("video", []float64{.1, .2}, image.Rectangle{}, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err=%v", err)
	}
}
