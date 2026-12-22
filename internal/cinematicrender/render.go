package cinematicrender

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/mediafont"
)

const sourceSlackSeconds = 0.25

const StageMixing = "stage: mixing"

var ErrShortSource = errors.New("a pasada video is shorter than its capture")

type Range struct {
	FirstFrame int
	EndFrame   int
}

type Request struct {
	Plan    cinematic.Plan
	Sources Sources
	Music   string
	Out     string
	FFmpeg  string
	FFprobe string
	Encoder string
	Preview *Range
	Stage   func(string)
}

type Command struct {
	Args []string
}

type job struct {
	commands []Command
	list     string
	ass      string
}

func (r Request) window() (window, error) {
	if r.Preview == nil {
		return window{0, r.Plan.TotalFrames}, nil
	}
	w := window{max(0, r.Preview.FirstFrame), min(r.Plan.TotalFrames, r.Preview.EndFrame)}
	if w.end <= w.first {
		return window{}, fmt.Errorf("preview frames %d-%d are outside the %d of the plan", r.Preview.FirstFrame, r.Preview.EndFrame, r.Plan.TotalFrames)
	}
	return w, nil
}

func (r Request) job(work, fonts string) (job, error) {
	if r.Plan.RulesVersion != cinematic.RulesVersion {
		return job{}, fmt.Errorf("the plan has rules version %d and this build renders %d", r.Plan.RulesVersion, cinematic.RulesVersion)
	}
	if r.Sources.POV == "" || r.Out == "" {
		return job{}, errors.New("a Cinemática render needs the POV pasada and an output file")
	}
	if (r.Music == "") != (r.Plan.Music == nil) {
		return job{}, errors.New("the music file and the plan's music must come together")
	}
	frames, err := r.window()
	if err != nil {
		return job{}, err
	}
	out := job{}
	offset, list := -1, strings.Builder{}
	for i, plano := range r.Plan.Planos {
		if plano.FrameEnd <= frames.first || plano.FrameStart >= frames.end {
			continue
		}
		if offset < 0 {
			offset = plano.FrameStart
		}
		file := filepath.Join(work, fmt.Sprintf("plano-%03d.mkv", i))
		args, err := planoArgs(r.Plan, r.Sources, i, file)
		if err != nil {
			return job{}, err
		}
		out.commands = append(out.commands, Command{args})
		fmt.Fprintf(&list, "file '%s'\n", strings.ReplaceAll(filepath.ToSlash(file), "'", `'\''`))
	}
	if offset < 0 {
		return job{}, errors.New("the plan has no planos to render")
	}
	out.list = list.String()
	out.ass = cardScript(r.Plan, offset)
	finish := finishing{list: filepath.Join(work, "planos.txt"), music: r.Music, encoder: r.Encoder, out: r.Out, frames: frames, offset: offset, fonts: fonts, preview: r.Preview != nil}
	if out.ass != "" {
		finish.ass = filepath.Join(work, "cards.ass")
	}
	out.commands = append(out.commands, Command{finishArgs(r.Plan, finish)})
	return out, nil
}

func Commands(r Request, work, fonts string) ([]Command, string, string, error) {
	built, err := r.job(work, fonts)
	return built.commands, built.list, built.ass, err
}

func (r Request) checkSources(ctx context.Context) error {
	captured := float64(r.Plan.Capture.TickEnd-r.Plan.Capture.TickStart) / float64(max(1, r.Plan.TickRate))
	for _, path := range []string{r.Sources.POV, r.Sources.External} {
		if path == "" {
			continue
		}
		output, err := exec.CommandContext(ctx, r.FFprobe, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "csv=p=0", path).Output()
		if err != nil {
			return fmt.Errorf("probe %s: %w", filepath.Base(path), err)
		}
		seconds, err := strconv.ParseFloat(strings.TrimSpace(string(output)), 64)
		if err != nil {
			return fmt.Errorf("probe %s: no video duration", filepath.Base(path))
		}
		if seconds < captured-sourceSlackSeconds {
			return fmt.Errorf("%w: %s has %.2f s and the plan was captured over %.2f s", ErrShortSource, filepath.Base(path), seconds, captured)
		}
	}
	return nil
}

func Render(ctx context.Context, r Request) error {
	if err := r.checkSources(ctx); err != nil {
		return err
	}
	if r.Out != "" {
		out, err := filepath.Abs(r.Out)
		if err != nil {
			return err
		}
		r.Out = out
	}
	work, err := os.MkdirTemp(filepath.Dir(r.Out), ".cinematic-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(work)
	font, err := mediafont.Materialize()
	if err != nil {
		return err
	}
	partial := filepath.Join(work, "video.mp4")
	final := r.Out
	if r.Out != "" {
		r.Out = partial
	}
	commands, list, ass, err := Commands(r, work, filepath.Dir(font))
	if err != nil {
		return err
	}
	for name, body := range map[string]string{"planos.txt": list, "cards.ass": ass} {
		if err := os.WriteFile(filepath.Join(work, name), []byte(body), 0o600); err != nil {
			return err
		}
	}
	for i, command := range commands {
		if r.Stage != nil && i == len(commands)-1 {
			r.Stage(StageMixing)
		}
		output, err := exec.CommandContext(ctx, r.FFmpeg, command.Args...).CombinedOutput()
		if err != nil {
			return fmt.Errorf("ffmpeg: %w: %s", err, strings.TrimSpace(string(output)))
		}
	}
	return os.Rename(partial, final)
}
