package editor

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

func TestBuildThumbnailCommandsDoNotAlterDefaultCoverCommand(t *testing.T) {
	imgCmd := BuildThumbnailJPEGFromImageCommand("ffmpeg", "in.jpg", "out.jpg", 2)
	if !slices.Contains(imgCmd, "scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720,setsar=1") {
		t.Fatalf("unexpected image filter in %v", imgCmd)
	}
	vidCmd := BuildThumbnailJPEGFromVideoCommand("ffmpeg", "in.mp4", "out.jpg", 4.5, 4)
	if !slices.Contains(vidCmd, "-ss") || !slices.Contains(vidCmd, "4.500000") {
		t.Fatalf("unexpected video seek in %v", vidCmd)
	}
	short := ShortEdit{Output: "clip.mp4", CoverPath: "cover.jpg", OutputFormat: OutputFormatShort9x16, CoverTimeSeconds: 1.5}
	defaultCmd := BuildCoverFFmpegCommand("ffmpeg", short)
	if !slices.Contains(defaultCmd, "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1") {
		t.Fatalf("default cover command drifted: %v", defaultCmd)
	}
}

func TestCandidateTimeSecondsClampsToPartAndDuration(t *testing.T) {
	single := ShortEdit{DurationSeconds: 5.0}
	if got := CandidateTimeSeconds(single, KillCue{TimeSeconds: 0.05}); got != 0 {
		t.Fatalf("early kill = %.3f, want 0", got)
	}
	if got := CandidateTimeSeconds(single, KillCue{TimeSeconds: 5.0}); got != 4.88 {
		t.Fatalf("kill at 5.0 = %.3f, want 4.88", got)
	}

	compiled := ShortEdit{
		DurationSeconds: 12.0,
		Parts: []ShortPart{
			{SegmentID: "round-1", TimelineStartSeconds: 2.0, DurationSeconds: 4.0},
			{SegmentID: "round-2", TimelineStartSeconds: 7.0, DurationSeconds: 4.0},
		},
	}
	if got := CandidateTimeSeconds(compiled, KillCue{TimeSeconds: 7.05}); got != 7.0 {
		t.Fatalf("part start clamp = %.3f, want 7.0", got)
	}
	if got := CandidateTimeSeconds(compiled, KillCue{TimeSeconds: 6.0}); got != 5.88 {
		t.Fatalf("part end = %.3f, want 5.88", got)
	}
}

func TestExportYouTubeThumbnailJPEGAndExtractFrameWithFFmpeg(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	dir := t.TempDir()
	portraitPath := filepath.Join(dir, "portrait.jpg")
	img := image.NewRGBA(image.Rect(0, 0, 1080, 1920))
	for y := 0; y < 1920; y++ {
		for x := 0; x < 1080; x++ {
			img.Set(x, y, color.RGBA{R: uint8(x % 255), G: uint8(y % 255), B: 90, A: 255})
		}
	}
	f, err := os.Create(portraitPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 95}); err != nil {
		_ = f.Close()
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}

	thumbFromImage, err := ExportYouTubeThumbnailJPEG(context.Background(), ffmpeg, portraitPath, false, 0)
	if err != nil {
		t.Fatalf("export from image: %v", err)
	}
	if len(thumbFromImage) == 0 || len(thumbFromImage) > YouTubeThumbnailMaxBytes {
		t.Fatalf("image thumb size = %d bytes", len(thumbFromImage))
	}
	decoded, err := jpeg.Decode(bytes.NewReader(thumbFromImage))
	if err != nil {
		t.Fatalf("decode image thumb: %v", err)
	}
	if decoded.Bounds().Dx() != YouTubeThumbnailWidth || decoded.Bounds().Dy() != YouTubeThumbnailHeight {
		t.Fatalf("image thumb dims = %dx%d", decoded.Bounds().Dx(), decoded.Bounds().Dy())
	}

	videoPath := filepath.Join(dir, "sample.mp4")
	if _, err := runFFmpegOutput(context.Background(), []string{
		ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30:duration=2",
		"-c:v", "libx264", "-pix_fmt", "yuv420p", videoPath,
	}, "synthetic video"); err != nil {
		t.Fatalf("create synthetic video: %v", err)
	}

	thumbFromVideo, err := ExportYouTubeThumbnailJPEG(context.Background(), ffmpeg, videoPath, true, 1.0)
	if err != nil {
		t.Fatalf("export from video: %v", err)
	}
	if len(thumbFromVideo) == 0 || len(thumbFromVideo) > YouTubeThumbnailMaxBytes {
		t.Fatalf("video thumb size = %d bytes", len(thumbFromVideo))
	}
	decodedVid, err := jpeg.Decode(bytes.NewReader(thumbFromVideo))
	if err != nil {
		t.Fatalf("decode video thumb: %v", err)
	}
	if decodedVid.Bounds().Dx() != YouTubeThumbnailWidth || decodedVid.Bounds().Dy() != YouTubeThumbnailHeight {
		t.Fatalf("video thumb dims = %dx%d", decodedVid.Bounds().Dx(), decodedVid.Bounds().Dy())
	}

	preview, err := ExtractFrameJPEG(context.Background(), ffmpeg, videoPath, 0.5, 480, 270, 4)
	if err != nil {
		t.Fatalf("extract preview frame: %v", err)
	}
	decodedPreview, err := jpeg.Decode(bytes.NewReader(preview))
	if err != nil {
		t.Fatalf("decode preview frame: %v", err)
	}
	if decodedPreview.Bounds().Dx() != 480 || decodedPreview.Bounds().Dy() != 270 {
		t.Fatalf("preview dims = %dx%d", decodedPreview.Bounds().Dx(), decodedPreview.Bounds().Dy())
	}
}
