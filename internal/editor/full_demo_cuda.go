package editor

import (
	"context"
	"os"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/recapplan"
)

func fullDemoCUDAEnabled(s ShortEdit) bool {
	return s.VideoEncoder == VideoEncoderNVENC && s.FullDemo != nil && s.FullDemo.Effective.Options.Capture.StretchToFrame() && os.Getenv("ZV_CUDA_SCALE") == "1"
}

func fullDemoCUDACommand(short ShortEdit, item recapplan.TimelineItem, command []string) []string {
	if item.Role != "round" || !fullDemoCUDAEnabled(short) {
		return nil
	}
	input, graph := slices.Index(command, "-i"), slices.Index(command, "-filter_complex")
	if input < 1 || graph < input || graph+1 >= len(command) {
		return nil
	}
	filter := command[graph+1]
	if !strings.HasPrefix(filter, "[0:v]fps=60,") || !strings.Contains(filter, ",scale=1920:1080,setsar=1,format=yuv420p") {
		return nil
	}
	out := slices.Clone(command)
	out[graph+1] = strings.Replace(filter, ",scale=1920:1080,setsar=1,format=yuv420p", ",scale_cuda=1920:1080:format=nv12,hwdownload,format=nv12,setsar=1,format=yuv420p", 1)
	return slices.Insert(out, input, "-hwaccel", "cuda", "-hwaccel_output_format", "cuda")
}

func runFullDemoVideoFilter(ctx context.Context, short ShortEdit, item recapplan.TimelineItem, command []string, run func([]string) error) error {
	if gpu := fullDemoCUDACommand(short, item, command); gpu != nil {
		err := run(gpu)
		if err == nil || ctx.Err() != nil {
			return err
		}
		detail := strings.ToLower(err.Error())
		if !strings.Contains(detail, "cuda") && !strings.Contains(detail, "hwdownload") && !strings.Contains(detail, "hardware device") && !strings.Contains(detail, "device setup failed") {
			return err
		}
	}
	return run(command)
}
