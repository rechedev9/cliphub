package workers

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

func TestStreamJoinKeepsLosslessPartsOnTheVideoClock(t *testing.T) {
	for _, duration := range []string{"1", "0.8"} {
		t.Run(duration, func(t *testing.T) { checkStreamJoin(t, duration) })
	}
}

func checkStreamJoin(t *testing.T, videoDuration string) {
	if testing.Short() {
		t.Skip("renders synthetic parts")
	}
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg unavailable")
	}
	ffprobe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Skip("ffprobe unavailable")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	run := func(exe string, args ...string) []byte {
		t.Helper()
		out, err := exec.CommandContext(ctx, exe, args...).CombinedOutput()
		if err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		return out
	}
	dir := t.TempDir()
	source := filepath.Join(dir, "source.mp4")
	run(ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=size=320x180:rate=60:duration="+videoDuration, "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=44100:duration=1", "-c:v", "libx264", "-c:a", "aac", source)
	plan := streamclips.DefaultEditPlan()
	plan.Variant = streamclips.VariantStreamerLandscape16x9
	plan.GameplayCrop = streamclips.CropRect{Width: 1, Height: 1}
	plan.Clips = []streamclips.ClipRange{{ID: "a", EndSeconds: 0.5}, {ID: "b", StartSeconds: 0.5, EndSeconds: 1}}
	list := filepath.Join(dir, "parts.txt")
	if err := os.WriteFile(list, []byte("file 'a.mp4'\nfile 'b.mp4'\n"), 0600); err != nil {
		t.Fatal(err)
	}
	input := streamclips.FFmpegInputs{SourcePath: source, SourceHasAudio: true, JoinedPart: true}
	if recording.CheckEncoderUsable(ffmpeg, recording.EncoderNVENC) == nil {
		input.VideoEncoder = recording.EncoderNVENC
	}
	t.Logf("encoder %q", input.VideoEncoder)
	for i, clip := range plan.Clips {
		if i == 1 && videoDuration == "1" {
			input.SourceHasAudio = false
			input.MusicPath = source
		}
		input.OutputPath = filepath.Join(dir, clip.ID+".mp4")
		args, err := streamclips.BuildFFmpegArgs(input, plan, clip)
		if err != nil {
			t.Fatal(err)
		}
		run(ffmpeg, args...)
	}
	joined := filepath.Join(dir, "out.mp4")
	run(ffmpeg, streamJoinArgs(list, true, joined)...)
	run(ffmpeg, "-v", "error", "-xerror", "-i", joined, "-f", "null", "-")
	probe := run(ffprobe, "-v", "error", "-count_frames", "-show_entries", "stream=codec_name,duration_ts,sample_rate,nb_read_frames,duration", "-of", "json", joined)
	var info struct {
		Streams []struct {
			Codec    string `json:"codec_name"`
			Duration string `json:"duration"`
			Rate     string `json:"sample_rate"`
			Samples  int    `json:"duration_ts"`
			Frames   string `json:"nb_read_frames"`
		} `json:"streams"`
	}
	if err := json.Unmarshal(probe, &info); err != nil {
		t.Fatal(err)
	}
	if len(info.Streams) != 2 || info.Streams[0].Codec != "h264" || info.Streams[0].Frames != "60" || info.Streams[0].Duration != "1.000000" || info.Streams[1].Codec != "aac" || info.Streams[1].Rate != "48000" || info.Streams[1].Samples != 48000 {
		t.Fatalf("joined streams: %s", probe)
	}
}
