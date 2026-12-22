package cinematicrender

import (
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

const (
	width        = 1920
	height       = 1080
	sampleRate   = 48000
	blendBelow   = 0.5
	externalTone = "lowpass=f=3000,aecho=0.8:0.5:18|31:0.25|0.15"
)

var ErrNoExternal = errors.New("the plan films outside the player and there is no external pasada")

type Sources struct {
	POV      string
	External string
}

type piece struct {
	from, to   float64
	start, end float64
	frames     int
}

func (p *piece) within(last float64) {
	p.start = min(p.from, last)
	p.end = max(p.start+1.0/cinematic.CaptureFPS, min(p.to, last+1.0/cinematic.CaptureFPS))
}

func pieces(plano cinematic.Plano, captureStart, tickRate int) []piece {
	seconds := func(tick float64) float64 { return (tick - float64(captureStart)) / float64(tickRate) }
	out := []piece{}
	for i := 1; i < len(plano.Curve); i++ {
		from, to := plano.Curve[i-1], plano.Curve[i]
		if to.Frame > from.Frame && to.Tick > from.Tick {
			out = append(out, piece{from: seconds(from.Tick), to: seconds(to.Tick), frames: to.Frame - from.Frame})
		}
	}
	return out
}

func (p piece) speed() float64 {
	return (p.to - p.from) * cinematic.OutputFPS / float64(p.frames)
}

func tempo(speed float64) string {
	stages := []string{}
	for speed < 0.5 {
		stages = append(stages, "atempo=0.5")
		speed /= 0.5
	}
	return strings.Join(append(stages, "atempo="+number(speed)), ",")
}

func number(v float64) string {
	return strconv.FormatFloat(v, 'f', 6, 64)
}

func planoArgs(plan cinematic.Plan, sources Sources, index int, out string) ([]string, error) {
	plano := plan.Planos[index]
	outside := plano.Camera != cinematic.CameraPOV
	if outside && sources.External == "" {
		return nil, ErrNoExternal
	}
	parts := pieces(plano, plan.Capture.TickStart, plan.TickRate)
	if len(parts) == 0 {
		return nil, fmt.Errorf("plano %d has no footage", index)
	}
	lastFrame := float64(plan.Capture.TickEnd-plan.Capture.TickStart)/float64(plan.TickRate) - 1.0/cinematic.CaptureFPS
	for i := range parts {
		parts[i].within(lastFrame)
	}
	seek := parts[0].from
	length := parts[len(parts)-1].to - seek + 1
	input := func(path string) []string {
		return []string{"-ss", number(seek), "-t", number(length), "-i", path}
	}
	args := append([]string{"-y", "-hide_banner", "-loglevel", "error"}, input(sources.POV)...)
	video := "0:v"
	if outside {
		args = append(args, input(sources.External)...)
		video = "1:v"
	}
	graph := []string{fmt.Sprintf("[%s]split=%d%s", video, len(parts), labels("v", len(parts))), fmt.Sprintf("[0:a]asplit=%d%s", len(parts), labels("a", len(parts)))}
	joined, total := "", 0
	for i, p := range parts {
		from, to := number(p.start-seek), number(p.end-seek)
		rate := fmt.Sprintf("fps=%d", cinematic.OutputFPS)
		if p.speed() < blendBelow {
			rate = fmt.Sprintf("framerate=fps=%d", cinematic.OutputFPS)
		}
		graph = append(graph, fmt.Sprintf("[v%d]trim=start=%s:end=%s,setpts=(PTS-STARTPTS)/%s,%s,tpad=stop_mode=clone:stop=%d,trim=end_frame=%d,setpts=PTS-STARTPTS,scale=%d:%d,setsar=1,format=yuv420p[pv%d]",
			i, from, to, number(p.speed()), rate, p.frames, p.frames, width, height, i))
		samples := p.frames * sampleRate / cinematic.OutputFPS
		total += samples
		graph = append(graph, fmt.Sprintf("[a%d]atrim=start=%s:end=%s,asetpts=PTS-STARTPTS,aresample=%d,aformat=channel_layouts=stereo,%s,apad=whole_len=%d,atrim=end_sample=%d[pa%d]",
			i, from, to, sampleRate, tempo(p.speed()), samples, samples, i))
		joined += fmt.Sprintf("[pv%d][pa%d]", i, i)
	}
	tone := "anull"
	if outside {
		tone = externalTone
	}
	graph = append(graph, fmt.Sprintf("%sconcat=n=%d:v=1:a=1[v][joined]", joined, len(parts)), fmt.Sprintf("[joined]%s,atrim=end_sample=%d[a]", tone, total))
	return append(args, "-filter_complex", strings.Join(graph, ";"), "-map", "[v]", "-map", "[a]",
		"-r", strconv.Itoa(cinematic.OutputFPS), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-c:a", "pcm_s16le", out), nil
}

func labels(prefix string, count int) string {
	out := ""
	for i := range count {
		out += fmt.Sprintf("[%s%d]", prefix, i)
	}
	return out
}
