package editor

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildCompileCardASSIncludesTitleAndPlayRes(t *testing.T) {
	ass := buildCompileCardASS(1280, 720, 2.5, "Mapa 1: Mirage\nVictoria 13-9")
	for _, want := range []string{"PlayResX: 1280", "PlayResY: 720", "Mapa 1: Mirage\\NVictoria 13-9", "0:00:02.50"} {
		if !strings.Contains(ass, want) {
			t.Fatalf("expected %q in ASS output:\n%s", want, ass)
		}
	}
}

func TestCompileVideosValidationErrors(t *testing.T) {
	_, err := CompileVideos(context.Background(), "", "", CompileVideosInput{
		Segments: []CompileVideoSegment{{Path: "a.mp4"}},
	}, filepath.Join(t.TempDir(), "out.mp4"))
	if err == nil || !strings.Contains(err.Error(), "FFmpeg") {
		t.Fatalf("expected missing ffmpeg error, got %v", err)
	}
	_, err = CompileVideos(context.Background(), "ffmpeg", "", CompileVideosInput{}, filepath.Join(t.TempDir(), "out.mp4"))
	if err == nil || !strings.Contains(err.Error(), "segment") {
		t.Fatalf("expected missing segment error, got %v", err)
	}
}

func TestCompileVideosWithRealFFmpegCreatesPlayableMP4(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not installed in PATH")
	}
	ffprobe, _ := exec.LookPath("ffprobe")
	dir := t.TempDir()
	segA := filepath.Join(dir, "seg-a.mp4")
	segB := filepath.Join(dir, "seg-b.mp4")
	for i, p := range []string{segA, segB} {
		color := "navy"
		if i == 1 {
			color = "darkgreen"
		}
		cmd := exec.CommandContext(context.Background(), ffmpeg,
			"-y",
			"-f", "lavfi", "-i", "color=c="+color+":s=320x180:d=0.6:r=30",
			"-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
			"-t", "0.6",
			"-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
			"-c:a", "aac", "-shortest",
			p,
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("generate fixture %s: %v\n%s", p, err, out)
		}
	}

	outPath := filepath.Join(dir, "compiled.mp4")
	res, err := CompileVideos(context.Background(), ffmpeg, ffprobe, CompileVideosInput{
		Title: "Review semanal",
		Width: 320,
		Height: 180,
		FPS: 30,
		Segments: []CompileVideoSegment{
			{Path: segA, Title: "Mapa 1: Mirage", TitleDurationSeconds: 0.4},
			{Path: segB, Title: "Mapa 2: Inferno", TitleDurationSeconds: 0.4},
		},
	}, outPath)
	if err != nil {
		t.Fatalf("CompileVideos = %v", err)
	}
	if res.Segments != 2 || res.Bytes <= 0 {
		t.Fatalf("unexpected compile result: %+v", res)
	}
	info, err := os.Stat(outPath)
	if err != nil || info.Size() != res.Bytes {
		t.Fatalf("output stat mismatch: info=%v err=%v res=%+v", info, err, res)
	}
}
