package editor

import (
	"context"
	"fmt"
	"math"
	"os/exec"
	"strings"
	"time"
)

const cinemaFPS = 12

type cinemaShot struct {
	enter string
	tail  []string
}

func probeCinema(ctx context.Context, ffmpeg string, parts []ShortPart) []cinemaShot {
	shots := make([]cinemaShot, len(parts))
	err := runFullDemoTransitionPool(ctx, len(parts), fullDemoTransitionJobs(len(parts)), func(ctx context.Context, i int) error {
		p := parts[i]
		if p.IsHook || isVictimReplayPart(p) || p.DurationSeconds < 1 || len(p.Kills) == 0 {
			return nil
		}
		probeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		tail := max(.2, p.DurationSeconds-1.25)
		cmd := exec.CommandContext(probeCtx, ffmpeg, "-v", "error", "-threads", "1", "-i", p.Input, "-t", decimal(p.DurationSeconds), "-vf", fmt.Sprintf("fps=12,select='lt(t,0.2)+gte(t,%.4f)',crop=iw*0.52:ih*0.78,scale=96:54,format=gray", tail), "-frames:v", "19", "-fps_mode", "passthrough", "-an", "-f", "rawvideo", "pipe:1")
		frames, err := cmd.Output()
		const size = transitionMotionWidth * transitionMotionHeight
		if err != nil || len(frames) < 5*size || len(frames)%size != 0 {
			return nil
		}
		direction := func(k int) string {
			d, _ := estimateTransitionDirection(frames[(k-1)*size:k*size], frames[k*size:(k+1)*size])
			return d
		}
		shots[i].enter = direction(1)
		if shots[i].enter == "" {
			shots[i].enter = direction(2)
		}
		for k := len(frames)/size - 1; k >= 4; k-- {
			shots[i].tail = append(shots[i].tail, direction(k))
		}
		return nil
	})
	if err != nil {
		return nil
	}
	return shots
}

func cinemaTrim(track phonkTrack, left, right cinemaShot, target, spare, fps, fallback float64) float64 {
	if len(left.tail) == 0 || spare <= 0 || track.DurationSeconds <= 0 {
		return fallback
	}
	peak := 0.0
	for _, hit := range track.StrongOnsets {
		peak = max(peak, hit.Strength)
	}
	best := math.Inf(-1)
	choose := func(at, accent float64) {
		if target < at {
			return
		}
		delta := math.Mod(target-at, track.DurationSeconds)
		if delta > spare {
			return
		}
		score := accent - .23*math.Abs(delta-.62)
		idx := int(math.Round(delta * cinemaFPS))
		if idx < len(left.tail) && left.tail[idx] != "" {
			score += .14
			if right.enter == left.tail[idx] {
				score += .65
			} else if right.enter != "" {
				score -= .23
			}
		}
		if score > best {
			fallback = min(math.Round(delta*fps), math.Floor(spare*fps)) / fps
			best = score
		}
	}
	for _, t := range track.BeatTimesSeconds {
		choose(t, .34)
	}
	if peak > 0 {
		for _, hit := range track.StrongOnsets {
			choose(hit.TimeSeconds, .32+.44*hit.Strength/peak)
		}
	}
	return fallback
}

func cinemaOverlap(s ShortEdit, i int) float64 {
	if !cinemaPreset(s.Preset) || s.Phonk == nil || i < 0 || i+1 >= len(s.Parts) || len(s.VoiceTracks) > 0 || s.RhythmPath != "" || s.Transition != TransitionCut {
		return 0
	}
	a, b := s.Parts[i], s.Parts[i+1]
	if a.IsHook || b.IsHook || isVictimReplayPart(a) || isVictimReplayPart(b) || a.HoldAfterSeconds != 0 || b.GapBeforeSeconds != 0 || a.SourceStartSeconds != 0 || b.DurationSeconds < .35 {
		return 0
	}
	room := a.SourceArtifact.DurationSeconds - compilationPartDuration(s, a)
	if room < .18 {
		return 0
	}
	return .16
}

func cinemaBridges(s ShortEdit, out string) []string {
	var filters []string
	var inputs strings.Builder
	for i, p := range s.Parts {
		d := cinemaOverlap(s, i)
		if d == 0 {
			continue
		}
		name := fmt.Sprintf("room%d", i)
		offset := math.Round(s.Parts[i+1].TimelineStartSeconds * 48000)
		filters = append(filters, fmt.Sprintf("[%d:a]aformat=channel_layouts=stereo,aresample=48000,atrim=start=%.6f:duration=%.3f,asetpts=PTS-STARTPTS,afade=t=out:d=%.3f:curve=qsin,adelay=%.0fS:all=1[%s]", i, compilationPartDuration(s, p), d, d, offset, name))
		inputs.WriteString("[" + name + "]")
	}
	if len(filters) == 0 {
		return nil
	}
	return append(filters, fmt.Sprintf("[cinemadry]%samix=inputs=%d:duration=first:normalize=0:dropout_transition=0[%s]", inputs.String(), len(filters)+1, out))
}

func cinemaMusic(s ShortEdit) string {
	drop := s.Phonk.DropSeconds
	parts := []string{fmt.Sprintf("atrim=start=%.6f", s.Phonk.MusicStartSeconds), "asetpts=PTS-STARTPTS"}
	windows := []string{fmt.Sprintf("lt(t,%.4f)", max(0, drop-.075))}
	times := killTimes(s.Kills, s.DurationSeconds)
	if len(times) > 1 {
		last := times[len(times)-1]
		gap := last - times[len(times)-2]
		if gap > 1.1 {
			start := last - min(.86, gap*.48)
			windows = append(windows, fmt.Sprintf("between(t,%.4f,%.4f)", start, last-.045))
			parts = append(parts, fmt.Sprintf("volume='1-clip((t-%.4f)/0.22,0,1)*clip((%.4f-t)/0.055,0,1)':eval=frame", start, last+.012))
		}
	}
	if cinemaClosing(s) > 0 {
		windows = append(windows, fmt.Sprintf("gt(t,%.4f)", s.DurationSeconds-.32))
	}
	parts = append(parts, "lowpass=f=840:enable='"+strings.Join(windows, "+")+"'")
	if !s.ImpactSound && len(times) > 1 {
		last := times[len(times)-1]
		if last-times[len(times)-2] > 1.1 {
			parts = append(parts, "aformat=channel_layouts=stereo", fmt.Sprintf("aeval='val(ch)+if(between(t,%.5f,%.5f),st(0,t-%.5f);0.45*(1-exp(-360*ld(0)))*exp(-11*ld(0))*sin(2*PI*(78*ld(0)-39*ld(0)*ld(0))),0)':c=same", last, last+.45, last))
		}
	}
	parts = append(parts, fmt.Sprintf("afade=t=out:st=%.4f:d=0.16", max(0, s.DurationSeconds-.17)))
	return strings.Join(parts, ",") + ","
}
