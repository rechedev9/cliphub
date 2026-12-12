package workers

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/streamclips"
)

type maskFailingRunner struct{ graphs []string }

func (r *maskFailingRunner) run(_ context.Context, args []string) error {
	graph := argValue(args, "-filter_complex")
	r.graphs = append(r.graphs, graph)
	if strings.Contains(graph, "delogo") {
		return errors.New("[Parsed_delogo_0 @ 0x1] Logo area is outside of the frame")
	}
	return nil
}

func TestStreamClipRendersUnmaskedWhenTheMaskBreaksFFmpeg(t *testing.T) {
	plan := streamclips.DefaultEditPlan()
	clip := streamclips.ClipRange{ID: "c1", StartSeconds: 10, EndSeconds: 20}
	plan.Clips = []streamclips.ClipRange{clip}
	runner := &maskFailingRunner{}
	warning, err := renderStreamClip(context.Background(), streamClipRender{run: runner.run, plan: plan, clip: clip,
		in: streamclips.FFmpegInputs{
			SourcePath: "in.mp4", OutputPath: "out.mp4", SourceWidth: 1920, SourceHeight: 1080,
			KillFeed: streamclips.NewKillFeedOverlay([]streamclips.KillFeedMask{
				{Area: streamclips.CropRect{X: 0.75, Y: 0.125, Width: 0.125, Height: 0.0625}, To: 5}}, 1920, 1080, 10),
		}})
	if err != nil {
		t.Fatalf("render failed: %v", err)
	}
	if len(runner.graphs) != 2 || strings.Contains(runner.graphs[1], "delogo") || !strings.Contains(runner.graphs[1], "[kfsrc]crop@stream_feed=") {
		t.Fatalf("want a masked try, then one with the moved feed and no mask: %q", runner.graphs)
	}
	if !strings.Contains(warning, "original kill feed not hidden") {
		t.Fatalf("warning = %q", warning)
	}
}

type cutFailingRunner struct{ graphs []string }

func (r *cutFailingRunner) run(_ context.Context, args []string) error {
	graph := argValue(args, "-filter_complex")
	r.graphs = append(r.graphs, graph)
	if strings.Contains(graph, "delogo") {
		return errors.New("[Parsed_delogo_0 @ 0x1] Failed to configure input pad on Parsed_delogo_0")
	}
	if strings.Contains(graph, "kfsrc") {
		return errors.New("[crop@stream_feed @ 0x1] Invalid too big or non positive size")
	}
	return nil
}

func TestStreamClipRendersWithoutTheFeedWhenTheCutBreaksFFmpeg(t *testing.T) {
	plan := streamclips.DefaultEditPlan()
	clip := streamclips.ClipRange{ID: "c1", StartSeconds: 10, EndSeconds: 20}
	plan.Clips = []streamclips.ClipRange{clip}
	runner := &cutFailingRunner{}
	warning, err := renderStreamClip(context.Background(), streamClipRender{run: runner.run, plan: plan, clip: clip,
		in: streamclips.FFmpegInputs{
			SourcePath: "in.mp4", OutputPath: "out.mp4", SourceWidth: 1920, SourceHeight: 1080,
			KillFeed: streamclips.NewKillFeedOverlay([]streamclips.KillFeedMask{
				{Area: streamclips.CropRect{X: 0.75, Y: 0.125, Width: 0.125, Height: 0.0625}, To: 5}}, 1920, 1080, 10),
		}})
	if err != nil {
		t.Fatalf("render failed: %v", err)
	}
	if len(runner.graphs) != 3 || strings.Contains(runner.graphs[2], "kfsrc") || strings.Contains(runner.graphs[2], "delogo") {
		t.Fatalf("want masked, unmasked, then a render without the feed: %q", runner.graphs)
	}
	if !strings.Contains(warning, "kill feed not moved") {
		t.Fatalf("warning = %q", warning)
	}
}

func TestStreamClipOnlyRetriesErrorsFromFeedFilters(t *testing.T) {
	plan := streamclips.DefaultEditPlan()
	clip := streamclips.ClipRange{ID: "c1", StartSeconds: 10, EndSeconds: 20}
	plan.Clips = []streamclips.ClipRange{clip}
	in := streamclips.FFmpegInputs{SourcePath: "in.mp4", OutputPath: "out.mp4", SourceWidth: 1920, SourceHeight: 1080,
		KillFeed: streamclips.NewKillFeedOverlay([]streamclips.KillFeedMask{{Area: streamclips.CropRect{X: 0.75, Y: 0.125, Width: 0.125, Height: 0.0625}, To: 5}}, 1920, 1080, 10)}
	for _, failure := range []string{"No space left on device", "[Parsed_crop_0 @ 0x1] Invalid size", "exit status 1", "[h264_nvenc @ 0x1] No capable devices found"} {
		for _, maskFirst := range []bool{false, true} {
			calls, want := 0, 1
			if maskFirst {
				want++
			}
			cause := errors.New(failure)
			run := func(context.Context, []string) error {
				calls++
				if maskFirst && calls == 1 {
					return errors.New("[Parsed_delogo_0 @ 0x1] Logo area is outside of the frame")
				}
				return cause
			}
			warning, err := renderStreamClip(context.Background(), streamClipRender{run: run, in: in, plan: plan, clip: clip})
			if !errors.Is(err, cause) || warning != "" || calls != want {
				t.Fatalf("failure=%q maskFirst=%v: %d attempts, warning=%q, err=%v", failure, maskFirst, calls, warning, err)
			}
		}
	}
}
