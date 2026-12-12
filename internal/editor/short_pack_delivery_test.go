package editor

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/recording"
)

func TestShortPoolsEncodeWhilePostBlocked(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	next := make(chan struct{})
	encode := func(ctx context.Context, index int) error {
		if index == 1 {
			close(next)
		}
		return nil
	}
	var finished []int
	post := func(ctx context.Context, index int) error {
		select {
		case <-next:
			finished = append(finished, index)
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	if err := runShortPools(ctx, 2, 1, encode, post); err != nil || len(finished) != 2 || finished[0] != 0 || finished[1] != 1 {
		t.Fatalf("post order %v err %v", finished, err)
	}
}

func TestShortPoolsAbortWithPostCause(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	failed := errors.New("bad video")
	encoding := make(chan struct{})
	encode := func(ctx context.Context, index int) error {
		if index == 0 {
			return nil
		}
		close(encoding)
		<-ctx.Done()
		return ctx.Err()
	}
	post := func(ctx context.Context, index int) error {
		select {
		case <-encoding:
			return failed
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	if err := runShortPools(ctx, 10, 1, encode, post); !errors.Is(err, failed) {
		t.Fatalf("err=%v, want %v", err, failed)
	}
}

func TestValidateShortDelivery(t *testing.T) {
	short := ShortEdit{DurationSeconds: 2, SourceArtifact: recording.RecordingArtifact{AudioStreams: 1}}
	video := recording.RecordingArtifact{
		Path: "output.mp4", SizeBytes: 1234, VideoStreams: 1, Codec: "h264", Width: 1080, Height: 1920,
		FrameCount: 120, FrameRate: "60/1", DurationSeconds: 2, AudioStreams: 1, AudioCodec: "aac", Channels: 2, SampleRate: 48000, AudioDurationSeconds: 2.021,
	}
	if err := validateShortDelivery(short, video, "ffprobe"); err != nil {
		t.Fatal(err)
	}
	for label, mutate := range map[string]func(*recording.RecordingArtifact){
		"empty":           func(a *recording.RecordingArtifact) { a.SizeBytes = 0 },
		"missing video":   func(a *recording.RecordingArtifact) { a.VideoStreams = 0 },
		"missing audio":   func(a *recording.RecordingArtifact) { a.AudioStreams = 0 },
		"wrong codec":     func(a *recording.RecordingArtifact) { a.Codec = "hevc" },
		"duplicate audio": func(a *recording.RecordingArtifact) { a.AudioStreams = 2 },
		"wrong rate":      func(a *recording.RecordingArtifact) { a.SampleRate = 96000 },
		"mono":            func(a *recording.RecordingArtifact) { a.Channels = 1 },
		"drift":           func(a *recording.RecordingArtifact) { a.AudioDurationSeconds = 1.5 },
		"truncated": func(a *recording.RecordingArtifact) {
			a.DurationSeconds = 1
			a.AudioDurationSeconds = 1
			a.FrameCount = 60
		},
		"bad frames": func(a *recording.RecordingArtifact) { a.FrameCount = 118 },
	} {
		t.Run(label, func(t *testing.T) {
			broken := video
			mutate(&broken)
			if err := validateShortDelivery(short, broken, "ffprobe"); err == nil {
				t.Fatalf("accepted %v", broken)
			}
		})
	}
	video.AudioStreams = 0
	short.SourceArtifact.AudioStreams = 0
	if err := validateShortDelivery(short, video, "ffprobe"); err != nil {
		t.Fatal(err)
	}
	short.NarrationAudio = "voice.wav"
	if err := validateShortDelivery(short, video, "ffprobe"); err == nil {
		t.Fatal("missing narration audio accepted")
	}
}

func TestShortDeliveryFramesHonorsTickTrimAndHolds(t *testing.T) {
	short := ShortEdit{Tickrate: 64, DurationSeconds: 6, Parts: []ShortPart{
		{DurationSeconds: 3, TickStart: 64, TickEnd: 192, HoldAfterSeconds: .5},
		{DurationSeconds: 1.5, TimelineStartSeconds: 3, GapBeforeSeconds: .5},
	}}
	if frames := shortDeliveryFrames(short, 60); frames != 270 {
		t.Fatalf("frames=%v", frames)
	}
}

func TestDecodeShortDeliveryRejectsTruncation(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	file := filepath.Join(t.TempDir(), "short.mp4")
	cmd := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=60:d=1", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-movflags", "+faststart", file)
	if log, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("fixture %v %s", err, log)
	}
	short := ShortEdit{Output: file, OutputArtifact: recording.RecordingArtifact{DurationSeconds: 1, FrameCount: 60}}
	short.QualityCommand = BuildQualityCheckFFmpegCommand(ffmpeg, short)
	var warnings []string
	if _, err := decodeShortDelivery(ctx, short, &warnings); err != nil {
		t.Fatal(err)
	}
	unprobed := ShortEdit{Output: file, FFmpegCommand: []string{ffmpeg}}
	if _, err := decodeShortDelivery(ctx, unprobed, &warnings); err != nil {
		t.Fatalf("valid video without metadata or diagnostic filters: %v", err)
	}
	short.QualityCommand = shortDeliveryCommand(ffmpeg, file, []string{"missing_quality_filter"})
	if _, err := decodeShortDelivery(ctx, short, &warnings); err != nil || len(warnings) != 1 {
		t.Fatalf("optional filters must fall back to strict decode: err=%v warnings=%v", err, warnings)
	}
	short.QualityCommand = BuildQualityCheckFFmpegCommand(ffmpeg, short)
	short.OutputArtifact.FrameCount++
	if _, err := decodeShortDelivery(ctx, short, &warnings); err == nil {
		t.Fatal("incorrect frame count accepted")
	}
	short.OutputArtifact.FrameCount--
	info, err := os.Stat(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(file, info.Size()/2); err != nil {
		t.Fatal(err)
	}
	if _, err := decodeShortDelivery(ctx, short, &warnings); err == nil {
		t.Fatal("truncated MP4 accepted")
	}
}
