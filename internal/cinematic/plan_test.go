package cinematic

import (
	"errors"
	"math"
	"math/rand/v2"
	"reflect"
	"slices"
	"testing"
)

const testRate = 64

func testInput(seconds ...float64) Input {
	round := Round{Number: 18, StartTick: 1000 * testRate, OwnScore: 9, RivalScore: 8, ScoreKnown: true}
	for _, s := range seconds {
		round.Bajas = append(round.Bajas, Baja{Tick: int(math.Round((1000 + s) * testRate)), Victim: "rival"})
	}
	return Input{DemoSHA256: "demo", Map: "de_dust2", Player: "ropz", TickRate: testRate, Round: round,
		Options: Options{Round: 18, Intensity: IntensityMedium, Cards: true}}
}

func testTrack(bpm, duration float64) *Track {
	track := &Track{DurationSeconds: duration, BeatPeriodSeconds: 60 / bpm}
	for at := 0.2; at < duration; at += 60 / bpm {
		track.BeatTimesSeconds = append(track.BeatTimesSeconds, at)
	}
	return track
}

func mustBuild(t *testing.T, in Input) Plan {
	t.Helper()
	plan, err := Build(in)
	if err != nil {
		t.Fatal(err)
	}
	return plan
}

func cameras(plan Plan) []Camera {
	out := []Camera{}
	for _, p := range plan.Planos {
		out = append(out, p.Camera)
	}
	return out
}

func hasNotice(plan Plan, code NoticeCode) bool {
	return slices.ContainsFunc(plan.Notices, func(n Notice) bool { return n.Code == code })
}

func checkInvariants(t *testing.T, in Input, plan Plan) {
	t.Helper()
	if plan.DurationSeconds > MaxSeconds {
		t.Fatalf("duration = %g", plan.DurationSeconds)
	}
	at := 0
	for i, p := range plan.Planos {
		if p.FrameStart != at || p.FrameEnd <= p.FrameStart {
			t.Fatalf("plano %d = [%d,%d), want it to start at %d", i, p.FrameStart, p.FrameEnd, at)
		}
		at = p.FrameEnd
		if p.Curve[0].Frame != p.FrameStart || p.Curve[len(p.Curve)-1].Frame != p.FrameEnd {
			t.Fatalf("plano %d curve does not cover it: %+v", i, p.Curve)
		}
		checkCurve(t, plan, i)
		checkSource(t, plan, p)
	}
	if at != plan.TotalFrames {
		t.Fatalf("planos end at %d of %d", at, plan.TotalFrames)
	}
	ticks := []int{}
	for _, a := range plan.Accents {
		ticks = append(ticks, a.Ticks...)
		shown := slices.ContainsFunc(plan.Planos, func(p Plano) bool {
			return p.Camera == CameraPOV && slices.ContainsFunc(p.Curve, func(k CurveKnot) bool {
				return k.Frame == a.Frame && math.Abs(k.Tick-float64(a.Ticks[0])) < 0.01
			})
		})
		if !shown {
			t.Fatalf("accent %+v is not on its baja in POV", a)
		}
		beat := float64(a.Frame) / (3600 / plan.BPM)
		if math.Abs(beat-math.Round(beat))*3600/plan.BPM > 1 {
			t.Fatalf("accent frame %d is off the beat", a.Frame)
		}
	}
	if len(ticks) != len(in.Round.Bajas) || !slices.IsSorted(ticks) {
		t.Fatalf("accents hold ticks %v for %d bajas", ticks, len(in.Round.Bajas))
	}
}

func checkCurve(t *testing.T, plan Plan, index int) {
	t.Helper()
	p := plan.Planos[index]
	slowest := MinSpeed
	for i := 1; i < len(p.Curve); i++ {
		a, b := p.Curve[i-1], p.Curve[i]
		if a.Frame == plan.Accents[len(plan.Accents)-1].Frame {
			slowest = MinLastSpeed
		}
		frames := float64(b.Frame - a.Frame)
		source := (b.Tick - a.Tick) / testRate * OutputFPS
		if source < slowest*(frames-1)-0.1 || source > MaxSpeed*(frames+1)+0.1 {
			t.Fatalf("plano %d (%s) runs %g source frames in %g", index, p.Camera, source, frames)
		}
		slowest = MinSpeed
	}
}

func checkSource(t *testing.T, plan Plan, p Plano) {
	t.Helper()
	from, to := p.Curve[0].Tick, p.Curve[len(p.Curve)-1].Tick
	if p.Camera == CameraPOV {
		if to > float64(plan.Capture.TickEnd) {
			t.Fatalf("POV reads tick %g past the capture", to)
		}
		return
	}
	for _, s := range plan.Capture.External {
		if s.Camera == p.Camera && from >= float64(s.TickStart)-1 && to <= float64(s.TickEnd)+1 {
			return
		}
	}
	t.Fatalf("%s reads %g to %g outside its camera: %+v", p.Camera, from, to, plan.Capture.External)
}

func TestBuildFollowsTheMontageTemplate(t *testing.T) {
	plan := mustBuild(t, testInput(30, 31.2, 36))
	want := []Camera{CameraFrontal, CameraHombro, CameraPOV, CameraContraplano, CameraHombro, CameraPOV}
	if got := cameras(plan); !slices.Equal(got, want) {
		t.Fatalf("cameras = %v, want %v", got, want)
	}
	last := plan.Accents[2].Frame
	tail := plan.Planos[len(plan.Planos)-1].Curve
	slow := slices.IndexFunc(tail, func(k CurveKnot) bool { return k.Frame == last })
	speed := (tail[slow+1].Tick - tail[slow].Tick) / testRate * OutputFPS / float64(tail[slow+1].Frame-last)
	if math.Abs(speed-MinLastSpeed) > 0.02 {
		t.Fatalf("speed after the last baja = %g", speed)
	}
}

func TestBuildKeepsItsInvariantsOnAnyRound(t *testing.T) {
	random := rand.New(rand.NewPCG(7, 11))
	for run := range 4000 {
		at := random.Float64() * 20
		seconds := []float64{}
		for range 1 + random.IntN(5) {
			seconds = append(seconds, at)
			at += math.Pow(random.Float64(), 3) * 70
		}
		in := testInput(seconds...)
		in.Track = testTrack(90+random.Float64()*90, 31)
		in.Options.SongID = "song"
		if run%3 == 0 {
			in.Round.DeathTick = in.Round.Bajas[len(seconds)-1].Tick + random.IntN(200)
		}
		plan := mustBuild(t, in)
		checkInvariants(t, in, plan)
		if again := mustBuild(t, in); !reflect.DeepEqual(plan, again) {
			t.Fatalf("run %d gives two plans", run)
		}
		if t.Failed() {
			t.Fatalf("round %v", seconds)
		}
	}
}

func TestCaptureDoesNotDependOnTheTrack(t *testing.T) {
	in := testInput(30, 31, 31.1, 45, 52)
	base := mustBuild(t, in).Capture
	for _, bpm := range []float64{92, 128, 175} {
		in.Track, in.Options.SongID = testTrack(bpm, 31), "song"
		if got := mustBuild(t, in).Capture; !reflect.DeepEqual(got, base) {
			t.Fatalf("capture at %g BPM = %+v, want %+v", bpm, got, base)
		}
	}
}

func TestBajasTooCloseShareAnAccent(t *testing.T) {
	plan := mustBuild(t, testInput(30, 30.1, 34))
	if len(plan.Accents) != 2 || len(plan.Accents[0].Ticks) != 2 || plan.Accents[1].Count != 3 || !hasNotice(plan, NoticeSharedAccent) {
		t.Fatalf("accents = %+v, notices = %+v", plan.Accents, plan.Notices)
	}
}

func TestLongRoundLosesGapsAndNoBaja(t *testing.T) {
	in := testInput(10, 60, 100, 160, 230)
	plan := mustBuild(t, in)
	checkInvariants(t, in, plan)
	if !hasNotice(plan, NoticeGapCut) || len(plan.Accents) != 5 {
		t.Fatalf("notices = %+v, accents = %d", plan.Notices, len(plan.Accents))
	}
}

func TestEarlyBajaKeepsPlanosInsideTheRound(t *testing.T) {
	plan := mustBuild(t, testInput(1.5))
	if got := cameras(plan); !slices.Equal(got, []Camera{CameraPOV}) || !hasNotice(plan, NoticeNoEntry) {
		t.Fatalf("cameras = %v, notices = %+v", got, plan.Notices)
	}
}

func TestDeathAfterTheLastBajaEndsOutsideThePOV(t *testing.T) {
	in := testInput(30)
	in.Round.DeathTick = in.Round.Bajas[0].Tick + 20
	plan := mustBuild(t, in)
	last := plan.Planos[len(plan.Planos)-1]
	if last.Camera != CameraContraplano || !hasNotice(plan, NoticeDeath) {
		t.Fatalf("last plano = %+v", last)
	}
}

func TestKillsAfterTheDeathAreLeftOut(t *testing.T) {
	in := testInput(30, 32, 33)
	in.Round.DeathTick = in.Round.Bajas[0].Tick + 32
	plan := mustBuild(t, in)
	if len(plan.Accents) != 1 || !hasNotice(plan, NoticePosthumous) {
		t.Fatalf("accents = %+v, notices = %+v", plan.Accents, plan.Notices)
	}
	for _, p := range plan.Planos {
		if p.Camera == CameraPOV && p.Curve[len(p.Curve)-1].Tick > float64(in.Round.DeathTick) {
			t.Fatalf("POV after the death: %+v", p)
		}
	}
	if title := plan.Cards[1].Title; title != "3K" {
		t.Fatalf("title = %q, want every baja of the round counted", title)
	}
}

func TestTailStopsBeforeTheNextRound(t *testing.T) {
	in := testInput(30)
	in.Round.EndTick = in.Round.Bajas[0].Tick + 30
	plan := mustBuild(t, in)
	last := plan.Planos[len(plan.Planos)-1]
	if last.Camera != CameraContraplano || hasNotice(plan, NoticeDeath) {
		t.Fatalf("last plano = %+v, notices = %+v", last, plan.Notices)
	}
	if last.Curve[len(last.Curve)-1].Tick > float64(in.Round.EndTick) || plan.Capture.TickEnd > in.Round.EndTick {
		t.Fatalf("the video reaches the next round: %+v, capture to %d", last, plan.Capture.TickEnd)
	}
}

func TestMusicPutsAStrongBeatOnTheFirstBaja(t *testing.T) {
	in := testInput(30, 34)
	in.Options.SongID, in.Track = "song", testTrack(120, 31)
	strong := in.Track.BeatTimesSeconds[20]
	in.Track.Onsets = []Onset{{TimeSeconds: strong + 0.01, Strength: 1}, {TimeSeconds: 5.45, Strength: 3}}
	plan := mustBuild(t, in)
	if got := plan.Music.StartSeconds + float64(plan.Accents[0].Frame)/OutputFPS; math.Abs(got-strong) > 0.02 {
		t.Fatalf("first baja at %g of the track, want %g", got, strong)
	}
	if plan.BPM != 120 {
		t.Fatalf("bpm = %g", plan.BPM)
	}
}

func TestMusicLoopsOnWholeBeats(t *testing.T) {
	in := testInput(10, 40, 70, 100)
	in.Options.SongID, in.Track = "song", testTrack(100, 31)
	plan := mustBuild(t, in)
	beats := plan.Music.LoopSeconds / 0.6
	if plan.Music.LoopSeconds <= 0 || math.Abs(beats-math.Round(beats)) > 0.01 || plan.Music.StartSeconds+plan.Music.LoopSeconds > 31 {
		t.Fatalf("music = %+v", plan.Music)
	}
}

func TestTrackWithoutTempoUsesTheDefaultGrid(t *testing.T) {
	in := testInput(30)
	in.Options.SongID, in.Track = "song", &Track{DurationSeconds: 31}
	plan := mustBuild(t, in)
	if plan.BPM != DefaultBPM || !hasNotice(plan, NoticeDefaultTempo) {
		t.Fatalf("bpm = %g, notices = %+v", plan.BPM, plan.Notices)
	}
}

func TestTempoAtTheEdgeOfTheRangeIsKept(t *testing.T) {
	in := testInput(30)
	in.Options.SongID, in.Track = "song", testTrack(89.998, 31)
	if plan := mustBuild(t, in); hasNotice(plan, NoticeDefaultTempo) {
		t.Fatalf("bpm = %g", plan.BPM)
	}
}

func TestClosingCardNamesTheRound(t *testing.T) {
	for _, tc := range []struct {
		name     string
		bajas    []Baja
		title    string
		subtitle string
	}{
		{"ace", []Baja{{Tick: 1}, {Tick: 2}, {Tick: 3}, {Tick: 4}, {Tick: 5, ClutchVs: 2, ClutchWon: true}}, "ACE", "9-8"},
		{"won clutch", []Baja{{Tick: 1, ClutchVs: 3, ClutchWon: true}, {Tick: 2, ClutchVs: 2, ClutchWon: true}}, "1v3", "9-8"},
		{"lost clutch", []Baja{{Tick: 1, ClutchVs: 3}, {Tick: 2}, {Tick: 3}}, "3K", "9-8"},
		{"one baja", []Baja{{Tick: 1}}, "9-8", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := testInput()
			for _, b := range tc.bajas {
				b.Tick = in.Round.StartTick + 1000 + b.Tick*200
				in.Round.Bajas = append(in.Round.Bajas, b)
			}
			plan := mustBuild(t, in)
			if opening := plan.Cards[0]; opening.Title != "ropz" || opening.Subtitle != "Dust2 · Ronda 18" {
				t.Fatalf("opening card = %+v", opening)
			}
			card := plan.Cards[len(plan.Cards)-1]
			if card.Title != tc.title || card.Subtitle != tc.subtitle {
				t.Fatalf("card = %+v", card)
			}
		})
	}
}

func TestBuildRejectsARoundWithoutBajas(t *testing.T) {
	if _, err := Build(testInput()); !errors.Is(err, ErrNoBajas) {
		t.Fatalf("err = %v", err)
	}
}
