package editor

import (
	"context"
	"fmt"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/mediafont"
	"github.com/rechedev9/cliphub/internal/parallax"
)

func parallaxPower(preset string) float64 {
	switch preset {
	case PresetParallaxSoft:
		return .55
	case PresetParallax:
		return 1
	case PresetParallaxMax:
		return 1.48
	default:
		return 0
	}
}

func cinemaPreset(preset string) bool {
	return preset == PresetRedlineCinema || parallaxPower(preset) > 0
}

func depthPlan(s ShortEdit) parallax.Plan {
	p := parallax.Plan{Power: parallaxPower(s.Preset), Player: strings.ToUpper(strings.Join(strings.Fields(s.Player), " ")), Venue: strings.ToUpper(strings.TrimPrefix(strings.ToLower(s.Map), "de_")), Kills: killTimes(s.Kills, s.DurationSeconds)}
	if s.CoverFirstFrame {
		p.Cover = coverFirstFrameCount
	}
	if s.Intro || s.HookText || openingPlayerCard(s) != "" {
		p.Start = 1.3
	}
	if start, end, ok := statsCardWindow(s); ok {
		p.End = end - start
	}
	if s.Outro {
		p.End = max(p.End, 1.5)
	}
	if p.Venue == "DUST2" {
		p.Venue = "DUST II"
	}
	p.Top = s.Overlays.VerticalHUD != nil || s.Overlays.PlayBadges || s.KillCounter
	p.Bottom = s.SubtitlesASS != "" || s.Outro || closingCardShown(s)
	for i, part := range s.Parts {
		if i > 0 {
			p.Cuts = append(p.Cuts, part.TimelineStartSeconds)
		}
	}
	if s.Phonk != nil && !p.Top && s.SubtitlesASS == "" {
		p.Opening = redlineIntro(s)
		p.Closing = cinemaClosing(s)
	}
	if n := len(p.Kills); n >= 2 && !p.Top && !p.Bottom && p.Kills[n-1]-p.Kills[n-2] > 2.5 {
		last := p.Kills[n-1]
		for _, k := range s.Kills {
			if k.TimeSeconds == last && k.ClutchVs == 1 && k.ClutchResult == killplan.ClutchWon {
				p.Clutch = last - min(2.6, (last-p.Kills[n-2])*.58)
			}
		}
		for _, cut := range p.Cuts {
			if cut > p.Clutch && cut <= last {
				p.Clutch = 0
			}
		}
	}
	return p
}

func renderPlay(ctx context.Context, s ShortEdit, expected float64, progress func(float64)) error {
	cmd := s.FFmpegCommand
	if parallaxPower(s.Preset) == 0 || s.OutputFormat != OutputFormatShort9x16 {
		return runFFmpegAtomicWithProgress(ctx, cmd, "short edit", s.RenderLogPath, s.Output, expected, progress)
	}
	if len(cmd) == 0 || cmd[len(cmd)-1] != s.Output {
		return fmt.Errorf("Parallax: destino de vídeo incorrecto")
	}
	if progress == nil {
		progress = func(float64) {}
	}
	p := depthPlan(s)
	font, err := mediafont.Materialize()
	if err != nil {
		return err
	}
	p.Font = font
	base, cleanup, err := filecommit.Attempt(s.Output)
	if err != nil {
		return err
	}
	defer cleanup()
	intermediate := append([]string(nil), cmd...)
	intermediate[len(cmd)-1] = base
	if err := runFFmpegAtomicWithProgress(ctx, intermediate, "short edit", s.RenderLogPath, base, expected, func(v float64) { progress(.2 * v) }); err != nil {
		return err
	}
	dest, remove, err := filecommit.Attempt(s.Output)
	if err != nil {
		return err
	}
	defer remove()
	fps := outputFPS(s)
	args := []string{cmd[0], "-nostdin", "-y", "-v", "error", "-progress", "pipe:1", "-nostats", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-framerate", strconv.Itoa(fps), "-i", "pipe:0", "-i", base, "-map", "0:v", "-map", "1:a?", "-c:a", "copy"}
	args = appendVideoEncodeArgs(args, s)
	args = append(args, "-pix_fmt", "yuv420p", "-movflags", "+faststart", dest)
	w := &ffmpegProgressWriter{duration: expected, onFraction: func(v float64) { progress(.2 + .8*v) }}
	if err = parallax.Render(ctx, p, filepath.Clean(base), args, w); err != nil {
		if s.RenderLogPath != "" {
			_ = writeLogFile(s.RenderLogPath, err.Error())
		}
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	return filecommit.Commit(dest, s.Output)
}
