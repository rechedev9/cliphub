package editor

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"os/exec"
	"regexp"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/recording"
)

const youtubeShortMaxSeconds = 180.0

func validateShortArtifact(artifact recording.RecordingArtifact, fps int, outputFormat string) []string {
	// The render format, not the preset, owns output geometry. A preset can
	// produce either a vertical Short or a landscape long-form video.
	width, height := outputDimensions(ShortEdit{OutputFormat: outputFormat})
	if fps <= 0 {
		fps = DefaultPreset().FPS
	}
	var warnings []string
	if artifact.ProbeError != "" {
		return []string{fmt.Sprintf("short %s probe failed: %s", artifact.SegmentID, artifact.ProbeError)}
	}
	if artifact.Path == "" || artifact.SizeBytes == 0 {
		warnings = append(warnings, fmt.Sprintf("short %s output is missing or empty", artifact.SegmentID))
	}
	if outputFormat != OutputFormatLandscape16x9 && artifact.DurationSeconds > youtubeShortMaxSeconds {
		warnings = append(warnings, fmt.Sprintf("short %s duration = %.3fs, want <= %.0fs for YouTube Shorts", artifact.SegmentID, artifact.DurationSeconds, youtubeShortMaxSeconds))
	}
	if artifact.Codec != "" && artifact.Codec != "h264" {
		warnings = append(warnings, fmt.Sprintf("short %s codec = %q, want h264", artifact.SegmentID, artifact.Codec))
	}
	if artifact.Width != 0 && artifact.Height != 0 && (artifact.Width != width || artifact.Height != height) {
		warnings = append(warnings, fmt.Sprintf("short %s resolution = %dx%d, want %dx%d", artifact.SegmentID, artifact.Width, artifact.Height, width, height))
	}
	if artifact.FrameRate != "" && !frameRateMatches(artifact.FrameRate, float64(fps)) {
		warnings = append(warnings, fmt.Sprintf("short %s frame_rate = %q, want %dfps", artifact.SegmentID, artifact.FrameRate, fps))
	}
	return warnings
}

func ValidateCoverArtifact(artifact recording.RecordingArtifact, outputFormat string) []string {
	var warnings []string
	if artifact.ProbeError != "" {
		return []string{fmt.Sprintf("cover %s probe failed: %s", artifact.SegmentID, artifact.ProbeError)}
	}
	if artifact.Path == "" || artifact.SizeBytes == 0 {
		warnings = append(warnings, fmt.Sprintf("cover %s output is missing or empty", artifact.SegmentID))
	}
	width, height := outputDimensions(ShortEdit{OutputFormat: outputFormat})
	if artifact.Width != 0 && artifact.Height != 0 && (artifact.Width != width || artifact.Height != height) {
		warnings = append(warnings, fmt.Sprintf("cover %s resolution = %dx%d, want %dx%d", artifact.SegmentID, artifact.Width, artifact.Height, width, height))
	}
	return warnings
}

// ValidateSourceArtifact checks a capture against the stream it was planned
// with: a Full Demo with pro settings records at the pro's aspect ratio.
func ValidateSourceArtifact(artifact recording.RecordingArtifact, stream recording.StreamConfig) []string {
	var warnings []string
	if artifact.ProbeError != "" {
		return []string{fmt.Sprintf("source %s probe failed: %s", artifact.SegmentID, artifact.ProbeError)}
	}
	fps := stream.FPS
	if fps <= 0 {
		fps = recording.DefaultStreamConfig().FPS
	}
	if stream.Width <= 0 || stream.Height <= 0 {
		stream = recording.DefaultStreamConfig()
	}
	width, height := stream.Width, stream.Height
	if artifact.Width != 0 && artifact.Height != 0 && (artifact.Width != width || artifact.Height != height) {
		warnings = append(warnings, fmt.Sprintf("source %s resolution = %dx%d, want %dx%d", artifact.SegmentID, artifact.Width, artifact.Height, width, height))
	}
	if artifact.FrameRate != "" && !frameRateMatches(artifact.FrameRate, float64(fps)) {
		warnings = append(warnings, fmt.Sprintf("source %s frame_rate = %q, want %dfps", artifact.SegmentID, artifact.FrameRate, fps))
	}
	return warnings
}

var cropDetectPattern = regexp.MustCompile(`crop=([0-9]+):([0-9]+):([0-9]+):([0-9]+)`)

func QualityWarningsFromFFmpegLog(segmentID, log string) []string {
	var warnings []string
	if strings.Contains(log, "black_start:") {
		warnings = append(warnings, fmt.Sprintf("quality %s detected black frames", segmentID))
	}
	if strings.Contains(log, "freeze_start:") {
		warnings = append(warnings, fmt.Sprintf("quality %s detected frozen frames", segmentID))
	}
	if crop := tightestDetectedCrop(log); crop != "" {
		warnings = append(warnings, fmt.Sprintf("quality %s cropdetect suggested %s, possible border/letterbox", segmentID, crop))
	}
	return warnings
}

func tightestDetectedCrop(log string) string {
	matches := cropDetectPattern.FindAllStringSubmatch(log, -1)
	if len(matches) == 0 {
		return ""
	}
	best := ""
	bestArea := 1080 * 1920
	for _, match := range matches {
		w, werr := strconv.Atoi(match[1])
		h, herr := strconv.Atoi(match[2])
		if werr != nil || herr != nil || w <= 0 || h <= 0 {
			continue
		}
		area := w * h
		if area < bestArea {
			bestArea = area
			best = match[0]
		}
	}
	if best == "" {
		return ""
	}
	if bestArea >= 1000*1840 {
		return ""
	}
	return best
}

func frameRateMatches(raw string, want float64) bool {
	parts := strings.Split(raw, "/")
	if len(parts) == 2 {
		n, nerr := strconv.ParseFloat(parts[0], 64)
		d, derr := strconv.ParseFloat(parts[1], 64)
		if nerr == nil && derr == nil && d != 0 {
			return math.Abs(n/d-want) < 0.01
		}
	}
	v, err := strconv.ParseFloat(raw, 64)
	return err == nil && math.Abs(v-want) < 0.01
}

func validateShortDelivery(short ShortEdit, artifact recording.RecordingArtifact, ffprobe string) error {
	if artifact.SizeBytes <= 0 || artifact.Path == "" {
		return fmt.Errorf("missing or empty rendered video")
	}
	if ffprobe == "" {
		return nil
	}
	if artifact.ProbeError != "" {
		if _, err := exec.LookPath(ffprobe); err != nil {
			return nil
		}
		return fmt.Errorf("invalid output: %s", artifact.ProbeError)
	}
	fps := outputFPS(short)
	width, height := outputDimensions(short)
	if artifact.VideoStreams != 1 || artifact.Codec != "h264" || artifact.Width != width || artifact.Height != height || !frameRateMatches(artifact.FrameRate, float64(fps)) {
		return fmt.Errorf("expected one %dx%d H.264 stream at %d fps, got %d streams, %dx%d %s at %s", width, height, fps, artifact.VideoStreams, artifact.Width, artifact.Height, artifact.Codec, artifact.FrameRate)
	}
	if !(artifact.DurationSeconds > 0) || math.IsInf(artifact.DurationSeconds, 0) || artifact.FrameCount <= 0 {
		return fmt.Errorf("missing video duration or frame count")
	}
	if math.Abs(artifact.DurationSeconds*float64(fps)-float64(artifact.FrameCount)) > 1 {
		return fmt.Errorf("inconsistent frame count %d at %.3f seconds", artifact.FrameCount, artifact.DurationSeconds)
	}
	want := shortDeliveryFrames(short, fps)
	if want > 0 && math.Abs(float64(artifact.FrameCount)-want) > max(2, float64(len(short.Parts))) {
		return fmt.Errorf("got %d frames, expected %.0f", artifact.FrameCount, want)
	}
	if artifact.AudioStreams == 0 && short.SourceArtifact.AudioStreams == 0 && len(short.Parts) == 0 && len(short.VoiceTracks) == 0 && short.MusicPath == "" && short.NarrationAudio == "" {
		return nil
	}
	if artifact.AudioStreams != 1 || artifact.AudioCodec != "aac" || artifact.SampleRate != 48000 || artifact.Channels != 2 {
		return fmt.Errorf("expected one 48 kHz stereo AAC stream, got %d streams, %s at %d Hz with %d channels", artifact.AudioStreams, artifact.AudioCodec, artifact.SampleRate, artifact.Channels)
	}
	if !(artifact.AudioDurationSeconds > 0) || math.Abs(artifact.DurationSeconds-artifact.AudioDurationSeconds) > 2/float64(fps)+1024.0/48000 {
		return fmt.Errorf("audio duration %.3fs differs from video %.3fs", artifact.AudioDurationSeconds, artifact.DurationSeconds)
	}
	return nil
}

func shortDeliveryFrames(short ShortEdit, fps int) float64 {
	rate := float64(fps)
	if len(short.Parts) == 0 {
		return math.Round(expectedShortDuration(short) * rate)
	}
	var cursor float64
	for _, part := range short.Parts {
		if part.TimelineStartSeconds > 0 {
			cursor = max(cursor, math.Round(part.TimelineStartSeconds*rate))
		} else {
			cursor += max(0, math.Round(part.GapBeforeSeconds*rate))
		}
		_, _, hold := partHoldFilters(part, fps)
		cursor += math.Round(compilationPartDuration(short, part)*rate) + float64(hold)
	}
	return cursor
}

func decodeShortDelivery(ctx context.Context, short ShortEdit, warn *[]string) (string, error) {
	command := short.QualityCommand
	if len(command) == 0 {
		if len(short.FFmpegCommand) == 0 {
			return "", fmt.Errorf("missing delivery decode command")
		}
		command = shortDeliveryCommand(short.FFmpegCommand[0], short.Output, nil)
	}
	var decoded bytes.Buffer
	run := func(command []string) (string, error) {
		return runFFmpegOutputProgressTo(ctx, command, "short delivery", short.OutputArtifact.DurationSeconds, nil, &decoded)
	}
	output, err := run(command)
	if err != nil && ctx.Err() == nil && len(short.QualityCommand) > 0 && fullDemoDeliveryDiagnosticSetupError(err) {
		*warn = append(*warn, fmt.Sprintf("quality check %s: %v", short.SegmentID, err))
		decoded.Reset()
		retry, retryErr := run(shortDeliveryCommand(short.QualityCommand[0], short.Output, nil))
		output, err = joinFullDemoDeliveryLogs(output, retry), retryErr
	}
	if err != nil {
		return output, err
	}
	got, err := decodedDeliveryFrames(decoded.String())
	if err != nil {
		return output, err
	}
	if short.OutputArtifact.FrameCount > 0 && got != short.OutputArtifact.FrameCount {
		return output, fmt.Errorf("decoded %d of %d frames", got, short.OutputArtifact.FrameCount)
	}
	return output, nil
}
