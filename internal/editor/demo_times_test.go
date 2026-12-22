package editor

import (
	"context"
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
)

func demoRows(times DemoTimes) []string {
	var rows []string
	for _, s := range times.Stretches {
		ticks, pov := "none", ""
		if s.StartTick != nil {
			ticks = fmt.Sprintf("%d-%d", *s.StartTick, *s.EndTick)
		}
		if s.Player != nil {
			pov = s.Player.Name
		}
		rows = append(rows, fmt.Sprintf("%s %.3f-%.3f r%d %s %s", s.Kind, s.StartSecond, s.EndSecond, s.Round, ticks, pov))
	}
	return rows
}

func renderedDemoShorts(t *testing.T, compile bool) (recording.RecordingResult, []ShortResult) {
	t.Helper()
	dir := t.TempDir()
	recorded := replayFixture(dir)
	recorded.Plan.Segments[0].Round, recorded.Plan.Segments[1].Round = 4, 9
	recorded.Plan.Segments[0].Kills[1].Victim.SteamID64 = recorded.Plan.Segments[0].VictimReplay.SteamID64
	result, err := Run(context.Background(), Config{
		RecordingResultPath: writeRecordingResult(t, dir, recorded),
		OutputDir:           filepath.Join(dir, "shorts"),
		FFmpegPath:          filepath.Join(dir, "missing-ffmpeg"),
		DryRun:              true,
		CompileSegments:     compile,
		VictimReplay:        true,
	})
	if err != nil {
		t.Fatalf("Run dry-run error = %v", err)
	}
	return recorded, result.Shorts
}

func TestDemoTimesFollowSeveralRoundsAndASlowMotionReplay(t *testing.T) {
	t.Parallel()
	_, shorts := renderedDemoShorts(t, true)
	times, err := BuildDemoTimes(shorts[0], DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"play 0.000-8.000 r4 14157-14669 MartinezSa",
		"victim_replay 8.000-15.000 r4 14258-14482 opponent-two",
		"play 15.000-18.433 r9 22186-22406 MartinezSa",
	}
	if got := demoRows(times); !reflect.DeepEqual(got, want) {
		t.Fatalf("stretches = %q, want %q", got, want)
	}
	if !times.Complete || times.Tickrate != 64 || times.DurationSeconds != 18.433 {
		t.Fatalf("times = %+v", times)
	}
}

func TestDemoTimesOfAVideoRenderedWithoutDemoFacts(t *testing.T) {
	t.Parallel()
	recorded, compiled := renderedDemoShorts(t, true)
	fallback := DemoFactsFromKillPlan(recorded.Plan.ToKillPlan())
	old := compiled[0]
	old.DemoFacts = nil
	times, err := BuildDemoTimes(old, fallback)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"play 0.000-8.000 r4 14157-14669 MartinezSa",
		"victim_replay 8.000-15.000 r0 none ",
		"play 15.000-18.433 r9 22186-22406 MartinezSa",
	}
	if got := demoRows(times); !reflect.DeepEqual(got, want) || times.Complete || len(times.Notes) == 0 {
		t.Fatalf("stretches = %q complete=%v notes=%q, want %q and incomplete", got, times.Complete, times.Notes, want)
	}

	_, singles := renderedDemoShorts(t, false)
	single := singles[1]
	single.DemoFacts = nil
	if _, err := BuildDemoTimes(single, fallback); !errors.Is(err, ErrNoDemoTimes) {
		t.Fatalf("old single-clip error = %v, want ErrNoDemoTimes", err)
	}
	fresh, err := BuildDemoTimes(singles[1], DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	want = []string{
		"play 0.000-3.438 r9 22186-22406 MartinezSa",
		"tail 3.438-5.000 r0 none ",
	}
	if got := demoRows(fresh); !reflect.DeepEqual(got, want) || fresh.Complete || len(fresh.Notes) == 0 {
		t.Fatalf("single clip = %q complete=%v, want %q and incomplete", got, fresh.Complete, want)
	}
}

func TestDemoTimesKeepTheWholeClipWithinCaptureJitter(t *testing.T) {
	t.Parallel()
	short := ShortResult{
		SegmentID: "seg-001", DurationSeconds: 6.04,
		DemoFacts: &DemoFacts{Tickrate: 64, Clips: []DemoClip{{SegmentID: "seg-001", StartTick: 1000, EndTick: 1384}}},
	}
	times, err := BuildDemoTimes(short, DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	if got, want := demoRows(times), []string{"play 0.000-6.040 r0 1000-1384 "}; !reflect.DeepEqual(got, want) || !times.Complete {
		t.Fatalf("stretches = %q complete=%v, want %q", got, times.Complete, want)
	}
}

func TestDemoTimesMarkTeaserGapFreezeAndCoverFrames(t *testing.T) {
	t.Parallel()
	short := ShortResult{
		SegmentID: "demo-compilation", OutputFPS: 60, CoverFirstFrame: true,
		DemoFacts: &DemoFacts{Tickrate: 64, Clips: []DemoClip{{SegmentID: "seg-001", Round: 3, StartTick: 1000, EndTick: 2000}}},
		Parts: []ShortPart{
			{SegmentID: "seg-001-hook", IsHook: true, SourceStartSeconds: 4, DurationSeconds: 2},
			{SegmentID: "seg-001", DurationSeconds: 8, CaptureTickStart: 1000, CaptureTickEnd: 2000, TimelineStartSeconds: 3, HoldAfterSeconds: 1.5},
		},
	}
	times, err := BuildDemoTimes(short, DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"cover 0.000-0.033 r0 none ",
		"teaser 0.033-2.000 r3 1258-1384 ",
		"gap 2.000-3.000 r0 none ",
		"play 3.000-11.000 r3 1000-1512 ",
		"freeze 11.000-12.500 r0 none ",
	}
	if got := demoRows(times); !reflect.DeepEqual(got, want) {
		t.Fatalf("stretches = %q, want %q", got, want)
	}
}

func TestDemoTimesFollowTheVelocityWarp(t *testing.T) {
	t.Parallel()
	short := ShortResult{
		SegmentID: "seg-001", DurationSeconds: 6, KillEffect: KillEffectVelocity, OutputFormat: OutputFormatShort9x16,
		DemoFacts: &DemoFacts{Tickrate: 64, Clips: []DemoClip{{SegmentID: "seg-001", StartTick: 1000, EndTick: 1384, KillSeconds: []float64{3}}}},
	}
	times, err := BuildDemoTimes(short, DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	const radius, source = 0.54, 2.82
	weight := 1 - (3-source)/radius
	shown := source + (source-3)*weight*weight
	wantTick := 1000 + int(math.Round(source*64))
	for _, s := range times.Stretches {
		if *s.StartTick == wantTick {
			if math.Abs(s.StartSecond-shown) > 0.001 {
				t.Fatalf("tick %d starts at %v, want %.3f", wantTick, s.StartSecond, shown)
			}
			return
		}
	}
	t.Fatalf("no stretch starts at tick %d: %q", wantTick, demoRows(times))
}

func TestDemoTimesFollowTheFullDemoTimeline(t *testing.T) {
	t.Parallel()
	item := func(role, reason, ref string, start, end, sourceStart, sourceEnd int, offset int64) recapplan.TimelineItem {
		return recapplan.TimelineItem{Role: role, Reason: reason, SourceRef: ref, StartFrame: int64(start), EndFrame: int64(end), SourceStartTick: sourceStart, SourceEndTick: sourceEnd, SourceOffsetFrames: offset}
	}
	doc := recapplan.Document{
		Input: recapplan.Input{TargetSteamID64: "7656"},
		Clock: recapplan.Clock{TickRate: 64},
		Rounds: []recapplan.Round{
			{ID: "round-1", Number: 1}, {ID: "round-3", Number: 3},
		},
		Timeline: []recapplan.TimelineItem{
			item("bumper", "intro", "a", 0, 300, 0, 0, 0),
			item("round", recapplan.HookReason, "round-3", 300, 420, 9000, 9640, 60),
			item("round", "live/death", "round-1", 420, 1020, 1000, 1640, 0),
			item("bumper", "sponsor", "b", 1020, 1320, 0, 0, 0),
			item("round", "live/death", "round-3", 1320, 1920, 9000, 9640, 0),
		},
	}
	short := ShortResult{
		SegmentID: "demo-compilation",
		Parts: []ShortPart{
			{SegmentID: "round-1", CaptureTickStart: 1000}, {SegmentID: "round-3", CaptureTickStart: 9000},
		},
		FullDemo: &FullDemoRenderEvidence{Effective: doc, CaptureTailPads: []recording.FullDemoTailPad{{SegmentID: "round-1", ClipFrames: 570, WindowFrames: 600, PaddedFrames: 30}}},
	}
	times, err := BuildDemoTimes(short, DemoFactsFromKillPlan(killplan.Plan{
		Target: killplan.Target{SteamID64: "7656", NameInDemo: "pov"},
		Demo:   killplan.Demo{Tickrate: 64},
		Segments: []killplan.Segment{
			{ID: "seg-001", Round: 1},
		},
	}))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"intro 0.000-5.000 r0 none ",
		"teaser 5.000-7.000 r3 9064-9192 pov",
		"play 7.000-16.500 r1 1000-1608 pov",
		"freeze 16.500-17.000 r0 none ",
		"sponsor 17.000-22.000 r0 none ",
		"play 22.000-32.000 r3 9000-9640 pov",
	}
	if got := demoRows(times); !reflect.DeepEqual(got, want) {
		t.Fatalf("stretches = %q, want %q", got, want)
	}
}

func TestDemoTimesNameEachPlayerOfASummary(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	recorded := testRecordingResult(dir)
	recorded.Plan.Segments[1].Observe = &killplan.Target{SteamID64: "76561198000000002", NameInDemo: "teammate"}
	result, err := Run(context.Background(), Config{
		RecordingResultPath: writeRecordingResult(t, dir, recorded),
		OutputDir:           filepath.Join(dir, "shorts"),
		FFmpegPath:          filepath.Join(dir, "missing-ffmpeg"),
		DryRun:              true,
		CompileSegments:     true,
	})
	if err != nil {
		t.Fatalf("Run dry-run error = %v", err)
	}
	times, err := BuildDemoTimes(result.Shorts[0], DemoFacts{})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"play 0.000-8.000 r0 14157-14669 MartinezSa",
		"play 8.000-11.433 r0 22186-22406 teammate",
	}
	if got := demoRows(times); !reflect.DeepEqual(got, want) {
		t.Fatalf("stretches = %q, want %q", got, want)
	}
}
