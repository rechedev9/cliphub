package editor

import (
	"context"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
)

const (
	YouTubeThumbnailWidth    = 1280
	YouTubeThumbnailHeight   = 720
	YouTubeThumbnailMaxBytes = 2_000_000
)

var youtubeThumbnailQualities = []int{2, 4, 6, 8, 12, 16, 22, 28, 31}

func clampThumbnailQuality(quality int) int {
	if quality < 2 {
		return 2
	}
	if quality > 31 {
		return 31
	}
	return quality
}

func formatSeekSeconds(atSeconds float64) string {
	if atSeconds < 0 || math.IsNaN(atSeconds) || math.IsInf(atSeconds, 0) {
		return "0.000000"
	}
	return fmt.Sprintf("%.6f", math.Floor(atSeconds*1e6)/1e6)
}

func youtubeThumbnailFilter() string {
	return fmt.Sprintf(
		"scale=%d:%d:force_original_aspect_ratio=increase:flags=lanczos,crop=%d:%d,setsar=1",
		YouTubeThumbnailWidth,
		YouTubeThumbnailHeight,
		YouTubeThumbnailWidth,
		YouTubeThumbnailHeight,
	)
}

func BuildThumbnailJPEGFromImageCommand(ffmpegPath, inputPath, outputPath string, quality int) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	return []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-i", inputPath,
		"-frames:v", "1",
		"-vf", youtubeThumbnailFilter(),
		"-q:v", strconv.Itoa(clampThumbnailQuality(quality)),
		outputPath,
	}
}

func BuildThumbnailJPEGFromVideoCommand(ffmpegPath, videoPath, outputPath string, atSeconds float64, quality int) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	return []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-ss", formatSeekSeconds(atSeconds),
		"-i", videoPath,
		"-frames:v", "1",
		"-vf", youtubeThumbnailFilter(),
		"-q:v", strconv.Itoa(clampThumbnailQuality(quality)),
		outputPath,
	}
}

func BuildCoverFrameFromVideoCommand(ffmpegPath, videoPath, outputPath string, atSeconds float64, width, height, quality int) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	args := []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-ss", formatSeekSeconds(atSeconds),
		"-i", videoPath,
		"-frames:v", "1",
	}
	if width > 0 && height > 0 {
		args = append(args, "-vf", fmt.Sprintf(
			"scale=%d:%d:force_original_aspect_ratio=increase:flags=lanczos,crop=%d:%d,setsar=1",
			width,
			height,
			width,
			height,
		))
	}
	return append(args, "-q:v", strconv.Itoa(clampThumbnailQuality(quality)), outputPath)
}

func ExportYouTubeThumbnailJPEG(ctx context.Context, ffmpegPath, inputPath string, fromVideo bool, atSeconds float64) ([]byte, error) {
	if inputPath == "" {
		return nil, fmt.Errorf("thumbnail input path is empty")
	}
	dir, err := os.MkdirTemp("", "cliphub-thumb-*")
	if err != nil {
		return nil, fmt.Errorf("create thumbnail temp dir: %w", err)
	}
	defer os.RemoveAll(dir)

	outPath := filepath.Join(dir, "thumbnail.jpg")
	for _, quality := range youtubeThumbnailQualities {
		var cmd []string
		if fromVideo {
			cmd = BuildThumbnailJPEGFromVideoCommand(ffmpegPath, inputPath, outPath, atSeconds, quality)
		} else {
			cmd = BuildThumbnailJPEGFromImageCommand(ffmpegPath, inputPath, outPath, quality)
		}
		if _, err := runFFmpegOutput(ctx, cmd, "youtube thumbnail"); err != nil {
			return nil, err
		}
		data, err := os.ReadFile(outPath)
		if err != nil {
			return nil, fmt.Errorf("read thumbnail output: %w", err)
		}
		if len(data) == 0 {
			return nil, fmt.Errorf("thumbnail output is empty")
		}
		if len(data) <= YouTubeThumbnailMaxBytes {
			return data, nil
		}
	}
	return nil, fmt.Errorf("thumbnail exceeds %d bytes even at minimum quality", YouTubeThumbnailMaxBytes)
}

func ExtractFrameJPEG(ctx context.Context, ffmpegPath, videoPath string, atSeconds float64, width, height, quality int) ([]byte, error) {
	if videoPath == "" {
		return nil, fmt.Errorf("video input path is empty")
	}
	dir, err := os.MkdirTemp("", "cliphub-frame-*")
	if err != nil {
		return nil, fmt.Errorf("create frame temp dir: %w", err)
	}
	defer os.RemoveAll(dir)

	outPath := filepath.Join(dir, "frame.jpg")
	cmd := BuildCoverFrameFromVideoCommand(ffmpegPath, videoPath, outPath, atSeconds, width, height, quality)
	if _, err := runFFmpegOutput(ctx, cmd, "cover frame extract"); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read extracted frame: %w", err)
	}
	if len(data) == 0 {
		return nil, fmt.Errorf("extracted frame is empty")
	}
	return data, nil
}

func CandidateTimeSeconds(short ShortEdit, kill KillCue) float64 {
	t := kill.TimeSeconds - 0.12
	minT := 0.0
	hasMax := false
	maxT := 0.0
	if short.DurationSeconds > 0 {
		hasMax = true
		maxT = math.Max(0, short.DurationSeconds-0.05)
	}
	for _, part := range short.Parts {
		start := part.TimelineStartSeconds
		end := start + part.DurationSeconds
		if part.DurationSeconds > 0 && kill.TimeSeconds >= start-0.01 && kill.TimeSeconds <= end+0.01 {
			minT = start
			hasMax = true
			maxT = math.Max(start, end-0.05)
			break
		}
	}
	if t < minT {
		t = minT
	}
	if hasMax && t > maxT {
		t = maxT
	}
	return math.Round(t*1000) / 1000
}
