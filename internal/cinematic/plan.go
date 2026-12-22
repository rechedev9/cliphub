package cinematic

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
)

var ErrNoBajas = errors.New("the round has no bajas of this player")

const (
	hombroLeadSeconds       = 2.35
	captureLeadSeconds      = 4.0
	captureTailSeconds      = 2.7
	demoEndMarginSeconds    = 2
	contraplanoWindow       = 1.4
	compressedGapSeconds    = 8.0
	middleSpeed             = 1.5
	contraplanoAfterBeats   = 4
	contraplanoBeats        = 2
	leadBeats               = 2
	tailBeats               = 4
	slowTailBeats           = 2
	minTempo, maxTempo      = 90.0, 180.0
	tempoTolerance          = 1.02
	impactHalfWidthSeconds  = 0.08
	impactSpeed             = MinSpeed
	minMiddleBeatsOfSource  = 0.5
	speedTolerance          = 1e-9
	sharedAccentBeatPortion = MinSpeed
)

type accentGroup struct {
	seconds float64
	last    float64
	bajas   []Baja
}

type span struct {
	camera Camera
	beats  int
	from   float64
	to     float64
	middle bool
	accent int
	notice NoticeCode
}

func Build(in Input) (Plan, error) {
	if in.TickRate <= 0 {
		return Plan{}, fmt.Errorf("tick rate must be positive, got %d", in.TickRate)
	}
	bajas := sortedBajas(in.Round.Bajas)
	all := bajas
	bajas = in.Round.filmable(bajas)
	if len(bajas) == 0 {
		return Plan{}, ErrNoBajas
	}
	period, tempoKnown := beatPeriod(in.Track)
	groups := groupBajas(bajas, in.TickRate, period)
	spans := montage(groups, in, period)
	spans, err := fitBudget(spans, period)
	if err != nil {
		return Plan{}, err
	}
	plan := Plan{
		RulesVersion: RulesVersion, DemoSHA256: in.DemoSHA256, Map: in.Map, Player: in.Player,
		TickRate: in.TickRate, OutputFPS: OutputFPS, CaptureFPS: CaptureFPS, Options: in.Options,
		BPM: round3(60 / period), Planos: []Plano{}, Accents: []Accent{}, Cards: []Card{}, Notices: []Notice{},
		Capture: captureWindow(bajas, in), Cameras: DefaultCameras(),
	}
	if in.Options.SongID != "" && !tempoKnown {
		plan.Notices = append(plan.Notices, Notice{Code: NoticeDefaultTempo})
	}
	if len(bajas) < len(all) {
		plan.Notices = append(plan.Notices, Notice{Code: NoticePosthumous})
	}
	layOut(&plan, spans, groups, period)
	plan.DurationSeconds = round3(float64(plan.TotalFrames) / OutputFPS)
	if in.Options.Cards {
		plan.Cards = cards(plan, in, all, period)
	}
	if in.Options.SongID != "" && in.Track != nil {
		plan.Music = chooseMusic(*in.Track, in.Options.SongID, float64(plan.Accents[0].Frame)/OutputFPS, plan.DurationSeconds)
	}
	return plan, nil
}

func (r Round) filmable(bajas []Baja) []Baja {
	if r.DeathTick <= 0 {
		return bajas
	}
	return slices.DeleteFunc(slices.Clone(bajas), func(b Baja) bool { return b.Tick > r.DeathTick })
}

func sortedBajas(bajas []Baja) []Baja {
	sorted := slices.Clone(bajas)
	slices.SortStableFunc(sorted, func(a, b Baja) int { return a.Tick - b.Tick })
	return sorted
}

func beatPeriod(track *Track) (float64, bool) {
	if track != nil && len(track.BeatTimesSeconds) > 0 && track.BeatPeriodSeconds*tempoTolerance >= 60/maxTempo && track.BeatPeriodSeconds <= 60/minTempo*tempoTolerance {
		return track.BeatPeriodSeconds, true
	}
	return 60 / DefaultBPM, false
}

func groupBajas(bajas []Baja, tickRate int, period float64) []accentGroup {
	groups := []accentGroup{}
	for _, baja := range bajas {
		at := float64(baja.Tick) / float64(tickRate)
		if last := len(groups) - 1; last >= 0 && at-groups[last].seconds < sharedAccentBeatPortion*period {
			groups[last].bajas = append(groups[last].bajas, baja)
			groups[last].last = at
			continue
		}
		groups = append(groups, accentGroup{seconds: at, last: at, bajas: []Baja{baja}})
	}
	return groups
}

func montage(groups []accentGroup, in Input, period float64) []span {
	spans := entry(groups[0].seconds, float64(in.Round.StartTick)/float64(in.TickRate), period)
	for i := 1; i < len(groups); i++ {
		spans = append(spans, between(groups[i-1], groups[i].seconds, betweenOptions{index: i, last: i == len(groups)-1, period: period})...)
	}
	return append(spans, tail(groups[len(groups)-1], in, period)...)
}

func entry(first, roundStart, period float64) []span {
	lead := leadBeats * period
	hombro := first - hombroLeadSeconds
	spans := []span{}
	if hombro-lead >= roundStart {
		spans = append(spans, span{camera: CameraFrontal, beats: leadBeats, from: hombro - lead, to: hombro, accent: -1})
	}
	if hombro >= roundStart {
		spans = append(spans, span{camera: CameraHombro, beats: leadBeats, from: hombro, to: first - lead, accent: -1})
	}
	pov := span{camera: CameraPOV, beats: leadBeats, from: first - lead, to: first}
	if len(spans) < 2 {
		pov.notice = NoticeNoEntry
	}
	return append(spans, pov)
}

type betweenOptions struct {
	index  int
	last   bool
	period float64
}

func between(previous accentGroup, to float64, opts betweenOptions) []span {
	period, index := opts.period, opts.index
	from, seen := previous.seconds, previous.last
	gap := to - seen
	if gap <= contraplanoAfterBeats*period {
		beats := max(1, int(math.Round((to-from)/period)))
		return []span{{camera: CameraPOV, beats: beats, from: from, to: to, accent: index}}
	}
	spans := []span{
		{camera: CameraPOV, beats: 1, from: from, to: from + period, accent: -1},
		{camera: CameraContraplano, beats: contraplanoBeats, from: seen, to: seen + contraplanoBeats*period, accent: -1},
	}
	lead := leadBeats
	middleFrom := seen + contraplanoWindow
	if opts.last && to-float64(lead)*period-middleFrom < minMiddleBeatsOfSource*period {
		lead = 1
	}
	middle := to - float64(lead)*period - middleFrom
	if middle < minMiddleBeatsOfSource*period {
		start := seen + contraplanoBeats*period
		return append(spans, span{camera: CameraPOV, beats: leadBeats, from: start, to: to, accent: index})
	}
	speed := middleSpeed
	if gap > compressedGapSeconds {
		speed = MaxSpeed
	}
	return append(spans,
		span{camera: CameraHombro, beats: beatsAt(middle, speed, period), from: middleFrom, to: middleFrom + middle, middle: true, accent: -1},
		span{camera: CameraPOV, beats: lead, from: to - float64(lead)*period, to: to, accent: index})
}

func tail(group accentGroup, in Input, period float64) []span {
	last := group.seconds
	slow := slowTailBeats * period * MinLastSpeed
	rest := (tailBeats - slowTailBeats) * period
	available := math.Inf(1)
	notice := NoticeCode("")
	if in.Round.EndTick > 0 {
		available = float64(in.Round.EndTick)/float64(in.TickRate) - last
	}
	if in.Round.DeathTick > 0 {
		if death := float64(in.Round.DeathTick)/float64(in.TickRate) - last; death < available {
			available, notice = death, NoticeDeath
		}
	}
	if available >= slow+rest {
		return []span{
			{camera: CameraPOV, beats: slowTailBeats, from: last, to: last + slow, accent: -1},
			{camera: CameraPOV, beats: tailBeats - slowTailBeats, from: last + slow, to: last + slow + rest, accent: -1},
		}
	}
	spans := []span{}
	contraplano := tailBeats
	if available >= slow {
		contraplano -= slowTailBeats
		spans = append(spans, span{camera: CameraPOV, beats: slowTailBeats, from: last, to: last + slow, accent: -1})
	}
	if in.Round.EndTick > 0 {
		room := float64(in.Round.EndTick)/float64(in.TickRate) - group.last
		contraplano = min(contraplano, max(1, int(room/(period*MinSpeed))))
	}
	return append(spans, span{camera: CameraContraplano, beats: contraplano, from: group.last, to: group.last + float64(contraplano)*period*MinSpeed, accent: -1, notice: notice})
}

func beatsAt(source, speed, period float64) int {
	return max(1, int(math.Ceil(source/(speed*period)-speedTolerance)))
}

func fitBudget(spans []span, period float64) ([]span, error) {
	limit := int(math.Floor(MaxSeconds/period + speedTolerance))
	if totalBeats(spans) <= limit {
		return spans, nil
	}
	for i := range spans {
		if spans[i].middle {
			spans[i].beats = beatsAt(spans[i].to-spans[i].from, MaxSpeed, period)
		}
	}
	for over := totalBeats(spans) - limit; over > 0; over-- {
		longest := -1
		for i, s := range spans {
			if s.middle && s.beats > 0 && (longest < 0 || s.beats > spans[longest].beats) {
				longest = i
			}
		}
		if longest < 0 {
			return nil, fmt.Errorf("the round needs %d beats and only %d fit in %g seconds", totalBeats(spans), limit, MaxSeconds)
		}
		spans[longest].beats--
	}
	out := make([]span, 0, len(spans)+1)
	for _, s := range spans {
		out = append(out, cutMiddle(s, period)...)
	}
	return out, nil
}

func cutMiddle(s span, period float64) []span {
	if s.middle && s.beats == 0 {
		s.notice = NoticeGapCut
	}
	reach := float64(s.beats) * period * MaxSpeed
	if !s.middle || s.beats == 0 || s.to-s.from <= reach+speedTolerance {
		return []span{s}
	}
	closing := s.beats / 2
	opening := s.beats - closing
	cut := []span{}
	cut = append(cut, span{camera: s.camera, beats: opening, from: s.from, to: s.from + float64(opening)*period*MaxSpeed, accent: -1, notice: NoticeGapCut})
	if closing > 0 {
		cut = append(cut, span{camera: s.camera, beats: closing, from: s.to - float64(closing)*period*MaxSpeed, to: s.to, accent: -1})
	}
	return cut
}

func totalBeats(spans []span) int {
	total := 0
	for _, s := range spans {
		total += s.beats
	}
	return total
}

func layOut(plan *Plan, spans []span, groups []accentGroup, period float64) {
	beat, count := 0, 0
	rate := float64(plan.TickRate)
	for i, s := range spans {
		start, end := beatFrame(beat, period), beatFrame(beat+s.beats, period)
		beat += s.beats
		if s.notice != "" {
			plan.Notices = append(plan.Notices, Notice{Code: s.notice, Frame: start})
		}
		if s.beats == 0 {
			continue
		}
		leaves := i+1 < len(spans) && s.accent >= 0
		curve := spanCurve(s, start, end, rate, leaves)
		if last := len(plan.Planos) - 1; last >= 0 && plan.Planos[last].Camera == s.camera && sameTick(plan.Planos[last].Curve, curve) {
			plan.Planos[last].FrameEnd = end
			plan.Planos[last].Curve = append(plan.Planos[last].Curve, curve[1:]...)
		} else {
			plan.Planos = append(plan.Planos, Plano{Camera: s.camera, FrameStart: start, FrameEnd: end, Curve: curve})
		}
		if s.accent < 0 {
			continue
		}
		accent := Accent{Frame: end}
		for _, baja := range groups[s.accent].bajas {
			count++
			accent.Ticks = append(accent.Ticks, baja.Tick)
			accent.Victims = append(accent.Victims, baja.Victim)
		}
		accent.Count = count
		plan.Accents = append(plan.Accents, accent)
		if accent.Ticks[len(accent.Ticks)-1] != accent.Ticks[0] {
			plan.Notices = append(plan.Notices, Notice{Code: NoticeSharedAccent, Frame: end})
		}
	}
	plan.TotalFrames = beatFrame(beat, period)
}

func sameTick(left, right []CurveKnot) bool {
	return left[len(left)-1].Tick == right[0].Tick
}

func spanCurve(s span, start, end int, rate float64, impact bool) []CurveKnot {
	knots := []CurveKnot{{Frame: start, Tick: round3(s.from * rate)}}
	width := int(math.Round(impactHalfWidthSeconds * OutputFPS))
	rest := end - start - width
	if impact && rest > 0 {
		before := s.to - impactSpeed*float64(width)/OutputFPS
		speed := (before - s.from) * OutputFPS / float64(rest)
		if speed >= MinSpeed && speed <= MaxSpeed {
			knots = append(knots, CurveKnot{Frame: end - width, Tick: round3(before * rate)})
		}
	}
	return append(knots, CurveKnot{Frame: end, Tick: round3(s.to * rate)})
}

func beatFrame(beat int, period float64) int {
	return int(math.Round(float64(beat) * period * OutputFPS))
}

func captureBounds(first, last int, in Input) (start, end int) {
	start = max(in.Round.StartTick, first-in.ticks(captureLeadSeconds))
	end = last + in.ticks(captureTailSeconds)
	if in.Round.EndTick > last {
		end = min(end, in.Round.EndTick)
	}
	if in.DemoTicks > 0 {
		end = min(end, max(last+1, in.DemoTicks-in.ticks(demoEndMarginSeconds)), in.DemoTicks-1)
	}
	return start, end
}

func (in Input) ticks(seconds float64) int {
	return int(math.Round(seconds * float64(in.TickRate)))
}

func captureWindow(bajas []Baja, in Input) CaptureWindow {
	ticks := in.ticks
	first, last := bajas[0].Tick, bajas[len(bajas)-1].Tick
	start, end := captureBounds(first, last, in)
	window := CaptureWindow{TickStart: start, TickEnd: end, External: []CameraSpan{}}
	add := func(camera Camera, from, to, baja int) {
		if to > from {
			window.External = append(window.External, CameraSpan{Camera: camera, TickStart: from, TickEnd: to, BajaTick: baja})
		}
	}
	hombro := max(start, first-ticks(hombroLeadSeconds))
	add(CameraFrontal, start, hombro, first)
	add(CameraHombro, hombro, first, first)
	for i, baja := range bajas {
		next := end
		if i+1 < len(bajas) {
			next = bajas[i+1].Tick
		}
		contraplano := min(next, baja.Tick+ticks(contraplanoWindow))
		add(CameraContraplano, baja.Tick, contraplano, baja.Tick)
		if i+1 < len(bajas) {
			add(CameraHombro, contraplano, next, next)
		}
	}
	if end > last+ticks(contraplanoWindow) {
		window.External[len(window.External)-1].TickEnd = end
	}
	return window
}

func chooseMusic(track Track, songID string, drop, duration float64) *Music {
	music := &Music{SongID: songID}
	period, known := beatPeriod(&track)
	if !known {
		if track.DurationSeconds > 0 && track.DurationSeconds < duration {
			music.LoopSeconds = round3(track.DurationSeconds)
		}
		return music
	}
	best, found := -1.0, false
	for _, beat := range track.BeatTimesSeconds {
		start := beat - drop
		if start < 0 || start+min(duration, track.DurationSeconds/2) > track.DurationSeconds {
			continue
		}
		strength := 0.0
		for _, onset := range track.Onsets {
			if math.Abs(onset.TimeSeconds-beat) <= period/8 {
				strength = max(strength, onset.Strength)
			}
		}
		if strength > best {
			best, found = strength, true
			music.StartSeconds = round3(start)
		}
	}
	if !found {
		phase := math.Mod(track.BeatTimesSeconds[0]-drop, period)
		if phase < 0 {
			phase += period
		}
		music.StartSeconds = round3(phase)
	}
	if left := track.DurationSeconds - music.StartSeconds; left < duration {
		music.LoopSeconds = round3(math.Floor(left/period) * period)
	}
	return music
}

func cards(plan Plan, in Input, bajas []Baja, period float64) []Card {
	first, last := plan.Accents[0].Frame, plan.Accents[len(plan.Accents)-1].Frame
	out := []Card{{Kind: CardOpening, FrameEnd: first - beatFrame(leadBeats, period), Title: in.Player, Subtitle: fmt.Sprintf("%s · Ronda %d", mapTitle(in.Map), in.Round.Number)}}
	if out[0].FrameEnd <= 0 {
		out[0].FrameEnd = first
	}
	title := closingTitle(bajas)
	score := ""
	if in.Round.ScoreKnown {
		score = fmt.Sprintf("%d-%d", in.Round.OwnScore, in.Round.RivalScore)
	}
	if title == "" {
		title, score = score, ""
	}
	if title != "" {
		out = append(out, Card{Kind: CardClosing, FrameStart: last + beatFrame(1, period), FrameEnd: plan.TotalFrames, Title: title, Subtitle: score})
	}
	return out
}

func mapTitle(raw string) string {
	name := strings.TrimPrefix(strings.TrimPrefix(raw, "de_"), "cs_")
	if name == "" {
		return raw
	}
	return strings.ToUpper(name[:1]) + name[1:]
}

func closingTitle(bajas []Baja) string {
	if len(bajas) == 5 {
		return "ACE"
	}
	clutch := 0
	for _, baja := range bajas {
		if baja.ClutchWon {
			clutch = max(clutch, baja.ClutchVs)
		}
	}
	if clutch > 0 {
		return fmt.Sprintf("1v%d", clutch)
	}
	if len(bajas) >= 3 {
		return fmt.Sprintf("%dK", len(bajas))
	}
	return ""
}

func round3(v float64) float64 {
	return math.Round(v*1000) / 1000
}
