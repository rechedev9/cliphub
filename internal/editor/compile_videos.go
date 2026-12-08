package editor

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/composition"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/mediafont"
)

const (
	defaultCompileWidth        = 1920
	defaultCompileHeight       = 1080
	defaultCompileFPS          = 60
	defaultCompileTitleSeconds = 2.5
)

type CompileVideoSegment struct {
	Path                 string
	Title                string
	TitleDurationSeconds float64
}

type CompileVideosInput struct {
	Title    string
	Segments []CompileVideoSegment
	Width    int
	Height   int
	FPS      int
}

type CompileVideosResult struct {
	Path            string
	Bytes           int64
	Segments        int
	DurationSeconds float64
}

func CompileVideos(ctx context.Context, ffmpeg, ffprobe string, in CompileVideosInput, outPath string) (CompileVideosResult, error) {
	if ffmpeg == "" {
		return CompileVideosResult{}, errors.New("compile videos: FFmpeg is not configured")
	}
	if len(in.Segments) == 0 {
		return CompileVideosResult{}, errors.New("compile videos: at least one segment is required")
	}
	if outPath == "" {
		return CompileVideosResult{}, errors.New("compile videos: output path is required")
	}
	width, height, fps := in.Width, in.Height, in.FPS
	if width <= 0 || height <= 0 {
		width, height = probeCompileDimensions(ctx, ffprobe, in.Segments[0].Path)
	}
	if fps <= 0 {
		fps = defaultCompileFPS
	}
	width -= width % 2
	height -= height % 2

	if err := os.MkdirAll(filepath.Dir(outPath), 0o750); err != nil {
		return CompileVideosResult{}, err
	}
	workDir, err := os.MkdirTemp(filepath.Dir(outPath), ".compile-work-")
	if err != nil {
		return CompileVideosResult{}, err
	}
	defer os.RemoveAll(workDir)

	fontsDir, err := mediafont.MaterializeHUD()
	if err != nil {
		return CompileVideosResult{}, fmt.Errorf("compile videos fonts: %w", err)
	}

	var concatPaths []string
	totalDuration := 0.0
	for i, seg := range in.Segments {
		if err := ctx.Err(); err != nil {
			return CompileVideosResult{}, err
		}
		if title := strings.TrimSpace(seg.Title); title != "" {
			dur := seg.TitleDurationSeconds
			if dur <= 0 {
				dur = defaultCompileTitleSeconds
			}
			cardPath := filepath.Join(workDir, fmt.Sprintf("card-%03d.mp4", i))
			if err := renderCompileTitleCard(ctx, ffmpeg, fontsDir, compileCardSpec{
				Width: width, Height: height, FPS: fps, Duration: dur, Title: title, Out: cardPath, WorkDir: workDir, Index: i,
			}); err != nil {
				return CompileVideosResult{}, err
			}
			concatPaths = append(concatPaths, cardPath)
			totalDuration += dur
		}
		segOut := filepath.Join(workDir, fmt.Sprintf("seg-%03d.mp4", i))
		segDur, err := normalizeCompileSegment(ctx, ffmpeg, ffprobe, seg.Path, segOut, width, height, fps)
		if err != nil {
			return CompileVideosResult{}, err
		}
		concatPaths = append(concatPaths, segOut)
		totalDuration += segDur
	}

	listPath := filepath.Join(workDir, "concat.txt")
	var list strings.Builder
	list.WriteString("ffconcat version 1.0\n")
	for _, p := range concatPaths {
		list.WriteString(composition.ConcatFileLine(p))
	}
	if err := os.WriteFile(listPath, []byte(list.String()), 0o600); err != nil {
		return CompileVideosResult{}, err
	}

	attempt, cleanup, err := filecommit.Attempt(outPath)
	if err != nil {
		return CompileVideosResult{}, err
	}
	defer cleanup()

	cmd := exec.CommandContext(ctx, ffmpeg, "-y", "-hide_banner", "-v", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", "-movflags", "+faststart", attempt)
	if out, err := cmd.CombinedOutput(); err != nil {
		return CompileVideosResult{}, fmt.Errorf("compile videos concat: %w: %s", err, strings.TrimSpace(string(out)))
	}
	if err := filecommit.Commit(attempt, outPath); err != nil {
		return CompileVideosResult{}, err
	}
	info, err := os.Stat(outPath)
	if err != nil {
		return CompileVideosResult{}, err
	}
	return CompileVideosResult{
		Path:            outPath,
		Bytes:           info.Size(),
		Segments:        len(in.Segments),
		DurationSeconds: totalDuration,
	}, nil
}

type compileCardSpec struct {
	Width, Height, FPS int
	Duration           float64
	Title, Out         string
	WorkDir            string
	Index              int
}

func renderCompileTitleCard(ctx context.Context, ffmpeg, fontsDir string, spec compileCardSpec) error {
	assPath := filepath.Join(spec.WorkDir, fmt.Sprintf("card-%03d.ass", spec.Index))
	script := buildCompileCardASS(spec.Width, spec.Height, spec.Duration, spec.Title)
	if err := os.WriteFile(assPath, []byte(script), 0o600); err != nil {
		return err
	}
	durText := strconv.FormatFloat(spec.Duration, 'f', 3, 64)
	vf := customhud.ASSFilter(assPath, fontsDir, false)
	args := []string{
		"-y", "-hide_banner", "-v", "error",
		"-f", "lavfi", "-i", fmt.Sprintf("color=c=0x0b0c0e:s=%dx%d:r=%d:d=%s", spec.Width, spec.Height, spec.FPS, durText),
		"-f", "lavfi", "-i", fmt.Sprintf("anullsrc=r=48000:cl=stereo:d=%s", durText),
		"-vf", vf,
		"-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
		"-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
		"-t", durText, "-f", "mp4", spec.Out,
	}
	cmd := exec.CommandContext(ctx, ffmpeg, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("compile title card: %w: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

func buildCompileCardASS(width, height int, duration float64, title string) string {
	side := min(width, height)
	titleSize := max(32, int(math.Round(float64(side)*0.056)))
	margin := max(48, int(math.Round(float64(width)*0.08)))
	var b strings.Builder
	fmt.Fprintf(&b, "[Script Info]\nScriptType: v4.00+\nPlayResX: %d\nPlayResY: %d\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n", width, height)
	b.WriteString("[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n")
	fmt.Fprintf(&b, "Style: CardTitle,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,%d,%d,0,1\n\n",
		mediafont.FamilyName, titleSize, margin, margin)
	b.WriteString("[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
	fmt.Fprintf(&b, "Dialogue: 0,%s,%s,CardTitle,,0,0,0,,{\\fad(200,200)}%s\n", compileASSClock(0), compileASSClock(duration), compileASSEscape(title))
	return b.String()
}

func compileASSClock(seconds float64) string {
	if seconds < 0 {
		seconds = 0
	}
	cs := int64(math.Round(seconds * 100))
	return fmt.Sprintf("%d:%02d:%02d.%02d", cs/360000, cs/6000%60, cs/100%60, cs%100)
}

func compileASSEscape(value string) string {
	return strings.NewReplacer("\\", "＼", "{", "｛", "}", "｝", "\r\n", `\N`, "\n", `\N`, "\r", " ").Replace(strings.TrimSpace(value))
}

func normalizeCompileSegment(ctx context.Context, ffmpeg, ffprobe, srcPath, dstPath string, width, height, fps int) (float64, error) {
	info := probeCompileMedia(ctx, ffprobe, srcPath)
	vf := fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,fps=%d,setsar=1,format=yuv420p", width, height, width, height, fps)
	args := []string{"-y", "-hide_banner", "-v", "error", "-i", srcPath}
	if info.HasAudio {
		args = append(args, "-vf", vf, "-af", "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo")
	} else {
		args = append(args, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v:0", "-map", "1:a:0", "-vf", vf, "-shortest")
	}
	args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
		"-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-f", "mp4", dstPath)
	cmd := exec.CommandContext(ctx, ffmpeg, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return 0, fmt.Errorf("normalize compile segment: %w: %s", err, strings.TrimSpace(string(out)))
	}
	if info.DurationSeconds > 0 {
		return info.DurationSeconds, nil
	}
	probed := probeCompileMedia(ctx, ffprobe, dstPath)
	return probed.DurationSeconds, nil
}

type compileMediaProbe struct {
	Width           int
	Height          int
	HasAudio        bool
	DurationSeconds float64
}

func probeCompileDimensions(ctx context.Context, ffprobe, path string) (int, int) {
	info := probeCompileMedia(ctx, ffprobe, path)
	if info.Width >= 64 && info.Height >= 64 {
		return info.Width, info.Height
	}
	return defaultCompileWidth, defaultCompileHeight
}

func probeCompileMedia(ctx context.Context, ffprobe, path string) compileMediaProbe {
	if ffprobe == "" {
		return compileMediaProbe{HasAudio: true}
	}
	cmd := exec.CommandContext(ctx, ffprobe, "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path)
	out, err := cmd.Output()
	if err != nil {
		return compileMediaProbe{HasAudio: true}
	}
	var parsed struct {
		Streams []struct {
			CodecType string `json:"codec_type"`
			Width     int    `json:"width"`
			Height    int    `json:"height"`
		} `json:"streams"`
		Format struct {
			Duration string `json:"duration"`
		} `json:"format"`
	}
	if json.Unmarshal(out, &parsed) != nil {
		return compileMediaProbe{HasAudio: true}
	}
	var info compileMediaProbe
	for _, s := range parsed.Streams {
		switch s.CodecType {
		case "video":
			if info.Width == 0 {
				info.Width, info.Height = s.Width, s.Height
			}
		case "audio":
			info.HasAudio = true
		}
	}
	if d, err := strconv.ParseFloat(parsed.Format.Duration, 64); err == nil && d > 0 {
		info.DurationSeconds = d
	}
	return info
}
