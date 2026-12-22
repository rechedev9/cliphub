package editor

import (
	"errors"
	"math"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
)

const (
	DemoStretchPlay         = "play"
	DemoStretchTeaser       = "teaser"
	DemoStretchVictimReplay = "victim_replay"
	DemoStretchFreeze       = "freeze"
	DemoStretchGap          = "gap"
	DemoStretchCover        = "cover"
	DemoStretchTail         = "tail"

	demoHookSuffix = "-hook"

	demoCaptureJitterSeconds = 0.05
)

var ErrNoDemoTimes = errors.New("this video was made before ClipHub saved which demo ticks each clip shows; render it again to export them")

type DemoPlayer struct {
	Name      string `json:"name,omitempty"`
	SteamID64 string `json:"steamid64,omitempty"`
}

type DemoStretch struct {
	Kind        string      `json:"kind"`
	StartSecond float64     `json:"start_second"`
	EndSecond   float64     `json:"end_second"`
	Round       int         `json:"round,omitempty"`
	StartTick   *int        `json:"start_tick"`
	EndTick     *int        `json:"end_tick"`
	Player      *DemoPlayer `json:"pov,omitempty"`
}

type DemoTimes struct {
	SchemaVersion   int           `json:"schema_version"`
	Video           string        `json:"video"`
	Tickrate        int           `json:"tickrate"`
	DurationSeconds float64       `json:"duration_seconds"`
	Complete        bool          `json:"complete"`
	Notes           []string      `json:"notes,omitempty"`
	Stretches       []DemoStretch `json:"stretches"`
}

type DemoFacts struct {
	Tickrate int        `json:"tickrate"`
	Clips    []DemoClip `json:"clips,omitempty"`
}

type DemoClip struct {
	SegmentID     string          `json:"segment_id"`
	Round         int             `json:"round,omitempty"`
	Player        DemoPlayer      `json:"player"`
	PlanStartTick int             `json:"plan_start_tick,omitempty"`
	StartTick     int             `json:"start_tick,omitempty"`
	EndTick       int             `json:"end_tick,omitempty"`
	KillSeconds   []float64       `json:"kill_seconds,omitempty"`
	Replay        *DemoReplayClip `json:"replay,omitempty"`
}

type DemoReplayClip struct {
	Player    DemoPlayer `json:"player"`
	StartTick int        `json:"start_tick"`
	EndTick   int        `json:"end_tick"`
}

func (f DemoFacts) clip(segmentID string) (DemoClip, bool) {
	for _, c := range f.Clips {
		if c.SegmentID == segmentID {
			return c, true
		}
	}
	return DemoClip{}, false
}

func demoBaseSegmentID(id string) string {
	return strings.TrimSuffix(strings.TrimSuffix(id, demoHookSuffix), recording.VictimReplaySuffix)
}

func demoFactsFromRecording(plan recording.RecordingPlan) DemoFacts {
	facts := DemoFacts{Tickrate: plan.Tickrate}
	for _, s := range plan.Segments {
		c := DemoClip{
			SegmentID: s.ID, Round: s.Round, PlanStartTick: s.TickStart,
			Player:    DemoPlayer{Name: plan.ObservedName(s), SteamID64: plan.ObservedSteamID(s)},
			StartTick: recording.EffectiveRecordStartTick(s, plan.Tickrate),
			EndTick:   recording.EffectiveRecordEndTick(s, plan),
		}
		for _, kill := range killCues(s, plan.Tickrate) {
			c.KillSeconds = append(c.KillSeconds, kill.TimeSeconds)
		}
		if r := s.VictimReplay; r != nil {
			c.Replay = &DemoReplayClip{Player: DemoPlayer{SteamID64: r.SteamID64}, StartTick: r.TickStart, EndTick: r.TickEnd}
			for _, kill := range s.Kills {
				if kill.Victim.SteamID64 == r.SteamID64 {
					c.Replay.Player.Name = kill.Victim.NameInDemo
				}
			}
		}
		facts.Clips = append(facts.Clips, c)
	}
	return facts
}

func DemoFactsFromKillPlan(plan killplan.Plan) DemoFacts {
	facts := DemoFacts{Tickrate: plan.Demo.Tickrate}
	for _, s := range plan.Segments {
		pov := plan.SegmentPOV(s)
		facts.Clips = append(facts.Clips, DemoClip{
			SegmentID: s.ID, Round: s.Round, PlanStartTick: s.TickStart,
			Player: DemoPlayer{Name: pov.NameInDemo, SteamID64: pov.SteamID64},
		})
	}
	return facts
}

func (f DemoFacts) forShort(short ShortEdit) *DemoFacts {
	ids := []string{short.SegmentID}
	for _, part := range short.Parts {
		ids = append(ids, demoBaseSegmentID(part.SegmentID))
	}
	out := &DemoFacts{Tickrate: f.Tickrate}
	for _, c := range f.Clips {
		if slices.Contains(ids, c.SegmentID) {
			out.Clips = append(out.Clips, c)
		}
	}
	if len(out.Clips) == 0 {
		return nil
	}
	return out
}

func BuildDemoTimes(short ShortResult, fallback DemoFacts) (DemoTimes, error) {
	out := DemoTimes{SchemaVersion: 1, Video: short.SegmentID, Complete: true}
	facts := fallback
	if short.DemoFacts != nil {
		facts = *short.DemoFacts
	}
	out.Tickrate = facts.Tickrate
	switch {
	case short.FullDemo != nil:
		out.Tickrate = short.FullDemo.Effective.Clock.TickRate
		if out.Tickrate > 0 {
			fullDemoDemoStretches(&out, short, facts)
		}
	case out.Tickrate <= 0:
	case len(short.Parts) > 0:
		partDemoStretches(&out, short, facts)
	default:
		singleClipDemoStretches(&out, short, facts)
	}
	if !slices.ContainsFunc(out.Stretches, func(s DemoStretch) bool { return s.StartTick != nil }) {
		return DemoTimes{}, ErrNoDemoTimes
	}
	if short.CoverFirstFrame && short.FullDemo == nil {
		markDemoCoverFrames(&out, outputFPS(ShortEdit{OutputFPS: short.OutputFPS}))
	}
	out.DurationSeconds = out.Stretches[len(out.Stretches)-1].EndSecond
	return out, nil
}

func (t *DemoTimes) incomplete(note string) {
	t.Complete = false
	if !slices.Contains(t.Notes, note) {
		t.Notes = append(t.Notes, note)
	}
}

type demoSpan struct {
	kind              string
	videoStart        float64
	videoSeconds      float64
	sourceStart       float64
	speed             float64
	startTick         int
	endTick           int
	round             int
	player            DemoPlayer
	velocityKillTimes []float64
}

func (t *DemoTimes) addSpan(span demoSpan) {
	length := span.videoSeconds * span.speed
	played := length
	if span.endTick > 0 {
		window := max(0, float64(span.endTick-span.startTick)/float64(t.Tickrate)-span.sourceStart)
		if length-window > demoCaptureJitterSeconds*span.speed {
			played = window
		}
	}
	points := []float64{0, played}
	windows := velocityWindows(span.velocityKillTimes, length)
	for _, w := range windows {
		for step := -3; step <= 3; step++ {
			points = append(points, w.at+float64(step)*w.radius/3)
		}
	}
	slices.Sort(points)
	warp := func(source float64) float64 {
		for _, w := range windows {
			x := source - w.at
			weight := max(0, 1-math.Abs(x)/w.radius)
			source += x * weight * weight
		}
		return source / span.speed
	}
	tickAt := func(source float64) int {
		tick := span.startTick + int(math.Round((span.sourceStart+source)*float64(t.Tickrate)))
		if span.endTick > 0 {
			tick = min(tick, span.endTick)
		}
		return tick
	}
	from := 0.0
	for _, to := range points {
		if to <= from+1e-6 || to > played+1e-6 {
			continue
		}
		start, end := tickAt(from), tickAt(to)
		stretch := DemoStretch{
			Kind: span.kind, Round: span.round,
			StartSecond: roundMillis(span.videoStart + warp(from)),
			EndSecond:   roundMillis(span.videoStart + warp(to)),
			StartTick:   &start, EndTick: &end,
		}
		if span.player != (DemoPlayer{}) {
			player := span.player
			stretch.Player = &player
		}
		t.Stretches = append(t.Stretches, stretch)
		from = to
	}
	if played < length {
		t.incomplete("some footage runs past the last saved demo tick of its clip")
		t.addSilent(DemoStretchTail, span.videoStart+warp(played), span.videoStart+warp(length))
	}
}

func (t *DemoTimes) addSilent(kind string, start, end float64) {
	if end-start <= 1e-6 {
		return
	}
	t.Stretches = append(t.Stretches, DemoStretch{Kind: kind, StartSecond: roundMillis(start), EndSecond: roundMillis(end)})
}

func velocityKillTimes(short ShortResult, clipSeconds []float64, duration float64) []float64 {
	if short.KillEffect != KillEffectVelocity || short.OutputFormat != OutputFormatShort9x16 {
		return nil
	}
	cues := make([]KillCue, len(clipSeconds))
	for i, at := range clipSeconds {
		cues[i].TimeSeconds = at
	}
	return killTimes(cues, duration)
}

func singleClipDemoStretches(out *DemoTimes, short ShortResult, facts DemoFacts) {
	c, ok := facts.clip(short.SegmentID)
	if !ok || c.EndTick <= 0 || short.DurationSeconds <= 0 {
		return
	}
	out.addSpan(demoSpan{
		kind: DemoStretchPlay, videoSeconds: short.DurationSeconds, speed: 1,
		startTick: c.StartTick, endTick: c.EndTick, round: c.Round, player: c.Player,
		velocityKillTimes: velocityKillTimes(short, c.KillSeconds, short.DurationSeconds),
	})
}

func partDemoStretches(out *DemoTimes, short ShortResult, facts DemoFacts) {
	edit := ShortEdit{Parts: short.Parts, OutputFPS: short.OutputFPS, Tickrate: facts.Tickrate}
	fps := float64(outputFPS(edit))
	layout := compilationLayout(edit)
	for i, part := range short.Parts {
		slot := layout[i]
		partStart := float64(slot.startFrame) / fps
		seconds := float64(slot.frames) / fps
		out.addSilent(DemoStretchGap, float64(slot.startFrame-slot.gapFrames)/fps, partStart)

		base := demoBaseSegmentID(part.SegmentID)
		c, known := facts.clip(base)
		main := part
		for _, other := range short.Parts {
			if other.SegmentID == base {
				main = other
			}
		}
		if known && main.TickStart > 0 && c.PlanStartTick != main.TickStart {
			c, known = DemoClip{}, false
		}
		span := demoSpan{
			kind: DemoStretchPlay, videoStart: partStart, videoSeconds: seconds,
			sourceStart: part.SourceStartSeconds, speed: 1, round: c.Round, player: c.Player,
		}
		if part.Speed > 0 {
			span.speed = part.Speed
		}
		switch {
		case isVictimReplayPart(part):
			span.kind, span.player = DemoStretchVictimReplay, DemoPlayer{}
			if c.Replay != nil {
				span.startTick, span.endTick, span.player = c.Replay.StartTick, c.Replay.EndTick, c.Replay.Player
			}
		case main.CaptureTickEnd > 0:
			span.startTick, span.endTick = main.CaptureTickStart, main.CaptureTickEnd
		default:
			span.startTick, span.endTick = c.StartTick, c.EndTick
		}
		if part.IsHook {
			span.kind = DemoStretchTeaser
		} else if !isVictimReplayPart(part) && !isSlowMotion(part) {
			killSeconds := make([]float64, len(part.Kills))
			for k, kill := range part.Kills {
				killSeconds[k] = kill.TimeSeconds
			}
			span.velocityKillTimes = velocityKillTimes(short, killSeconds, seconds)
		}
		if span.player == (DemoPlayer{}) && !isVictimReplayPart(part) {
			span.player.Name = part.Player
		}
		if span.endTick > 0 {
			if !known {
				out.incomplete("some clips have no saved round or player")
			}
			out.addSpan(span)
		} else {
			out.incomplete("some clips were rendered without their demo ticks")
			out.addSilent(span.kind, partStart, partStart+seconds)
		}
		out.addSilent(DemoStretchFreeze, partStart+seconds, partStart+seconds+float64(slot.holdFrames)/fps)
	}
}

func fullDemoDemoStretches(out *DemoTimes, short ShortResult, facts DemoFacts) {
	doc := short.FullDemo.Effective
	const fps = float64(recapplan.OutputFPS)
	cursor := int64(0)
	for _, item := range doc.Timeline {
		out.addSilent(DemoStretchGap, float64(cursor)/fps, float64(item.StartFrame)/fps)
		cursor = item.EndFrame
		start, end := float64(item.StartFrame)/fps, float64(item.EndFrame)/fps
		if item.Role != "round" {
			out.addSilent(item.Reason, start, end)
			continue
		}
		frames := item.EndFrame - item.StartFrame
		startTick := item.SourceStartTick + int(math.Round(float64(item.SourceOffsetFrames)*float64(out.Tickrate)/fps))
		var captureStart int
		for _, part := range short.Parts {
			if part.SegmentID == item.SourceRef {
				captureStart = part.CaptureTickStart
			}
		}
		var padded int64
		for _, pad := range short.FullDemo.CaptureTailPads {
			offset, err := recapplan.TickFrames(item.SourceStartTick-captureStart, out.Tickrate)
			if err == nil && captureStart > 0 && pad.SegmentID == item.SourceRef {
				padded = min(frames, max(0, offset+item.SourceOffsetFrames+frames-pad.ClipFrames))
			}
		}
		span := demoSpan{
			kind: DemoStretchPlay, videoStart: start, videoSeconds: float64(frames-padded) / fps, speed: 1,
			startTick: startTick, endTick: item.SourceEndTick,
		}
		if item.IsHook() {
			span.kind = DemoStretchTeaser
		}
		for _, round := range doc.Rounds {
			if round.ID == item.SourceRef {
				span.round = round.Number
			}
		}
		c, known := facts.clip(item.SourceRef)
		if known && c.Player.SteamID64 == doc.Input.TargetSteamID64 {
			span.player = c.Player
		} else {
			span.player = DemoPlayer{SteamID64: doc.Input.TargetSteamID64}
			for _, other := range facts.Clips {
				if other.Player.SteamID64 == doc.Input.TargetSteamID64 {
					span.player = other.Player
					break
				}
			}
		}
		out.addSpan(span)
		out.addSilent(DemoStretchFreeze, end-float64(padded)/fps, end)
	}
}

func markDemoCoverFrames(out *DemoTimes, fps int) {
	until := roundMillis(float64(coverFirstFrameCount) / float64(fps))
	cover := []DemoStretch{{Kind: DemoStretchCover, EndSecond: until}}
	for _, s := range out.Stretches {
		if s.EndSecond <= until {
			continue
		}
		if s.StartSecond < until {
			if s.StartTick != nil {
				tick := *s.StartTick + int(math.Round(float64(*s.EndTick-*s.StartTick)*(until-s.StartSecond)/(s.EndSecond-s.StartSecond)))
				s.StartTick = &tick
			}
			s.StartSecond = until
		}
		cover = append(cover, s)
	}
	out.Stretches = cover
}
