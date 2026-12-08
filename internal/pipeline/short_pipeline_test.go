// Package pipeline holds the one deterministic end-to-end check of the Short
// data flow: parsed demo events to kill plan, moments, capture contract,
// simulated capture and the dry-run editor plan, each step pinned by a golden
// file. Run `go test ./internal/pipeline -update` to rewrite the goldens, then
// review their diff.
package pipeline

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/subtitles"
)

var update = flag.Bool("update", false, "rewrite the golden files in testdata/")

const (
	topMoments  = 3
	demoSHA256  = "0000000000000000000000000000000000000000000000000000000000000001"
	workToken   = "$WORK"
	goldenDir   = "testdata"
	fixtureFile = "mirage-parsed.json"
)

var fixedClock = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

type parsedFixture struct {
	Map           string              `json:"map"`
	Tickrate      int                 `json:"tickrate"`
	DurationTicks int                 `json:"duration_ticks"`
	Target        fixturePlayer       `json:"target"`
	RoundStarts   []parser.RoundStart `json:"round_starts"`
	RoundEnds     []parser.RoundEnd   `json:"round_ends"`
	Kills         []fixtureKill       `json:"kills"`
	// Teammate is a second CT player of the same match for the multi-POV case.
	Teammate struct {
		Target fixturePlayer `json:"target"`
		Kills  []fixtureKill `json:"kills"`
	} `json:"teammate"`
}

type fixturePlayer struct {
	SteamID64   string `json:"steamid64"`
	NameInDemo  string `json:"name_in_demo"`
	TeamAtStart string `json:"team_at_start"`
}

type fixtureKill struct {
	Tick       int             `json:"tick"`
	Round      int             `json:"round"`
	Weapon     string          `json:"weapon"`
	Headshot   bool            `json:"headshot"`
	Wallbang   bool            `json:"wallbang"`
	KillerTeam string          `json:"killer_team"`
	Victim     killplan.Player `json:"victim"`
	KillerPos  [3]float64      `json:"killer_pos"`
	VictimPos  [3]float64      `json:"victim_pos"`
}

// TestShortPipelineGolden walks one Short through every stage that runs
// without CS2, HLAE, network or a video encode.
func TestShortPipelineGolden(t *testing.T) {
	work := t.TempDir()
	fixture := readFixture(t)

	plan := buildKillPlan(t, fixture)
	assertGolden(t, "01-killplan.json", normalizedJSON(t, work, plan))

	ranked := moments.Rank(plan)
	assertGolden(t, "02-moments.json", normalizedJSON(t, work, ranked))
	ids := make([]string, 0, topMoments)
	for _, moment := range ranked[:min(topMoments, len(ranked))] {
		ids = append(ids, moment.SegmentID)
	}
	selected, err := killplan.Select(plan, ids)
	if err != nil {
		t.Fatalf("select top moments: %v", err)
	}
	selectedPath := filepath.Join(work, "selected-plan.json")
	writeJSON(t, selectedPath, selected)

	demoPath := filepath.Join(work, "match.dem")
	recordingDir := filepath.Join(work, "recording")
	// The Short asks for the victim replay, so capture adds a second, rewound pass.
	stream := recording.DefaultStreamConfig()
	stream.VictimReplay = true
	recPlan, err := recording.NewPlanFromKillPlan(selected, demoPath, recordingDir, stream)
	if err != nil {
		t.Fatalf("recording plan: %v", err)
	}
	script, err := recording.GenerateHLAEJavaScript(recPlan)
	if err != nil {
		t.Fatalf("HLAE script: %v", err)
	}
	assertGolden(t, "03-recording-plan.json", normalizedJSON(t, work, recPlan))
	assertGolden(t, "04-recording.js", normalizePaths(script, work))

	capture := simulateCapture(t, work, script, fixture.Target.SteamID64, recPlan)
	assertGolden(t, "05-capture.json", normalizedJSON(t, work, capture))

	resultPath := writeRecordingResult(t, recPlan)
	studioEdit := renderplan.DefaultEditRequest()
	result, err := editor.Run(context.Background(), editor.Config{
		RecordingResultPath: resultPath,
		KillPlanPath:        selectedPath,
		OutputDir:           filepath.Join(work, "render"),
		PublishDir:          filepath.Join(work, "publish"),
		FFmpegPath:          "ffmpeg",
		FFprobePath:         "ffprobe",
		OutputFormat:        studioEdit.Format,
		KillEffect:          studioEdit.KillEffect,
		Transition:          studioEdit.Transition,
		VictimReplay:        true,
		DryRun:              true,
	})
	if err != nil {
		t.Fatalf("editor dry run: %v", err)
	}
	if len(result.Shorts) != len(ids) {
		t.Fatalf("editor planned %d shorts, want %d", len(result.Shorts), len(ids))
	}
	var manifest editor.Manifest
	readJSON(t, filepath.Join(work, "render", "edit-manifest.json"), &manifest)
	manifestGolden := normalizedJSON(t, work, manifest)
	assertGolden(t, "06-edit-manifest.json", manifestGolden)
	var normalized editor.Manifest
	if err := json.Unmarshal([]byte(manifestGolden), &normalized); err != nil {
		t.Fatalf("decode normalized manifest: %v", err)
	}
	assertGolden(t, "07-ffmpeg-commands.txt", formatCommands(normalized))
}

func readFixture(t *testing.T) parsedFixture {
	t.Helper()
	var fixture parsedFixture
	readJSON(t, filepath.Join(goldenDir, fixtureFile), &fixture)
	return fixture
}

// buildKillPlan replays the parsed events through the same Collector the demo
// parser feeds, so segmentation and filtering run as in production.
func buildKillPlan(t *testing.T, fixture parsedFixture) killplan.Plan {
	t.Helper()
	return buildPlan(t, fixture, nil, parser.SegmentModeKills)
}

func buildPlan(t *testing.T, fixture parsedFixture, deaths []parser.TargetDeath, mode parser.SegmentMode) killplan.Plan {
	t.Helper()
	collector := parser.NewCollector(fixture.Target.SteamID64, rules.Default())
	collector.RecordTargetIdentity(fixture.Target.NameInDemo, fixture.Target.TeamAtStart)
	for _, start := range fixture.RoundStarts {
		collector.RecordRoundStart(start)
	}
	for _, kill := range fixture.Kills {
		collector.RecordKill(parser.RawKill{
			Tick:     kill.Tick,
			Round:    kill.Round,
			Weapon:   kill.Weapon,
			Headshot: kill.Headshot,
			Wallbang: kill.Wallbang,
			Killer: killplan.Player{
				SteamID64:  fixture.Target.SteamID64,
				NameInDemo: fixture.Target.NameInDemo,
				TeamAtKill: kill.KillerTeam,
			},
			Victim:    kill.Victim,
			KillerPos: kill.KillerPos,
			VictimPos: kill.VictimPos,
		})
	}
	for _, death := range deaths {
		collector.RecordTargetDeath(death)
	}
	for _, end := range fixture.RoundEnds {
		collector.RecordRoundEnd(end)
	}
	plan, err := collector.BuildPlan(parser.PlanMeta{
		DemoPath:      "match.dem",
		SHA256:        demoSHA256,
		Map:           fixture.Map,
		Tickrate:      fixture.Tickrate,
		DurationTicks: fixture.DurationTicks,
	}, mode)
	if err != nil {
		t.Fatalf("build %s plan: %v", mode, err)
	}
	plan.GeneratedAt = fixedClock
	return plan
}

// fixtureDeaths are target deaths placed in the fixture's rounds: one with no
// kill before it, one right after a kill, one late in a round.
func fixtureDeaths(fixture parsedFixture) []parser.TargetDeath {
	opponent := func(n int) killplan.Player {
		return killplan.Player{SteamID64: fmt.Sprintf("7656119800000000%d", n), NameInDemo: fmt.Sprintf("opponent-%d", n), TeamAtKill: "T"}
	}
	victim := killplan.Player{SteamID64: fixture.Target.SteamID64, NameInDemo: fixture.Target.NameInDemo, TeamAtKill: fixture.Target.TeamAtStart}
	return []parser.TargetDeath{
		{Round: 1, Tick: 6500, Killer: opponent(3), Victim: victim, Weapon: "glock", Headshot: true},
		{Round: 3, Tick: 17900, Killer: opponent(4), Victim: victim, Weapon: "ak47"},
		{Round: 8, Tick: 46000, Killer: opponent(5), Victim: victim, Weapon: "awp"},
	}
}

// TestDeathReelPipelineGolden walks a death reel: the death plan, its capture
// contract and simulated capture, and the dry-run editor plan.
func TestDeathReelPipelineGolden(t *testing.T) {
	work := t.TempDir()
	fixture := readFixture(t)
	plan := buildPlan(t, fixture, fixtureDeaths(fixture), parser.SegmentModeDeaths)
	doc := moments.BuildDeaths(uuid.Nil, plan)
	doc.GeneratedAt = fixedClock
	assertGolden(t, "08-death-moments.json", normalizedJSON(t, work, doc))
	planPath := filepath.Join(work, "death-plan.json")
	writeJSON(t, planPath, plan)

	recPlan, err := recording.NewPlanFromKillPlan(plan, filepath.Join(work, "match.dem"), filepath.Join(work, "recording"), recording.DefaultStreamConfig())
	if err != nil {
		t.Fatalf("recording plan: %v", err)
	}
	script, err := recording.GenerateHLAEJavaScript(recPlan)
	if err != nil {
		t.Fatalf("HLAE script: %v", err)
	}
	assertGolden(t, "09-death-recording-plan.json", normalizedJSON(t, work, recPlan))
	capture := simulateCapture(t, work, script, fixture.Target.SteamID64, recPlan)
	assertGolden(t, "10-death-capture.json", normalizedJSON(t, work, capture))

	edit := renderplan.NormalizeEditRequest(renderplan.EditRequest{DeathReel: true, KillCounter: true, HookText: true})
	if _, err := editor.Run(context.Background(), editor.Config{
		RecordingResultPath: writeRecordingResult(t, recPlan),
		KillPlanPath:        planPath,
		OutputDir:           filepath.Join(work, "render"),
		PublishDir:          filepath.Join(work, "publish"),
		FFmpegPath:          "ffmpeg",
		FFprobePath:         "ffprobe",
		OutputFormat:        edit.Format,
		KillEffect:          edit.KillEffect,
		Transition:          edit.Transition,
		HookText:            edit.HookText,
		KillCounter:         edit.KillCounter,
		DryRun:              true,
	}); err != nil {
		t.Fatalf("editor dry run: %v", err)
	}
	var manifest editor.Manifest
	readJSON(t, filepath.Join(work, "render", "edit-manifest.json"), &manifest)
	if len(manifest.Shorts) != len(plan.Segments) {
		t.Fatalf("editor planned %d clips, want one per death (%d)", len(manifest.Shorts), len(plan.Segments))
	}
	assertGolden(t, "11-death-edit-manifest.json", normalizedJSON(t, work, manifest))
}

// TestMultiPOVShortPipelineGolden walks a Short that mixes two teammates of
// one demo: the merged plan, a clash-free pick, one capture that switches POV
// per window, and the compiled edit in 9:16 and 16:9.
func TestMultiPOVShortPipelineGolden(t *testing.T) {
	work := t.TempDir()
	// The player tags draw text, so the font lands under $WORK, not the user's cache.
	t.Setenv("LocalAppData", filepath.Join(work, "cache"))
	t.Setenv("XDG_CACHE_HOME", filepath.Join(work, "cache"))
	fixture := readFixture(t)
	teammate := fixture
	teammate.Target, teammate.Kills = fixture.Teammate.Target, fixture.Teammate.Kills
	plan, err := killplan.MergePOVs([]killplan.Plan{buildKillPlan(t, fixture), buildKillPlan(t, teammate)})
	if err != nil {
		t.Fatalf("merge POVs: %v", err)
	}
	ranked := moments.Rank(plan)
	assertGolden(t, "12-multi-pov-moments.json", normalizedJSON(t, work, ranked))
	ids := clashFreePick(plan, ranked, 4)
	selected, err := killplan.Select(plan, ids)
	if err != nil {
		t.Fatalf("select plays: %v", err)
	}
	if !selected.IsMultiPOV() {
		t.Fatalf("pick %v films one player; the fixture should yield both", ids)
	}
	selectedPath := filepath.Join(work, "selected-plan.json")
	writeJSON(t, selectedPath, selected)

	stream := recording.DefaultStreamConfig()
	stream.VictimReplay, stream.PortraitSafeKillfeed = true, true
	recPlan, err := recording.NewPlanFromKillPlan(selected, filepath.Join(work, "match.dem"), filepath.Join(work, "recording"), stream)
	if err != nil {
		t.Fatalf("recording plan: %v", err)
	}
	script, err := recording.GenerateHLAEJavaScript(recPlan)
	if err != nil {
		t.Fatalf("HLAE script: %v", err)
	}
	assertGolden(t, "13-multi-pov-recording-plan.json", normalizedJSON(t, work, recPlan))
	capture := simulateCapture(t, work, script, fixture.Target.SteamID64, recPlan)
	assertGolden(t, "14-multi-pov-capture.json", normalizedJSON(t, work, capture))

	resultPath := writeRecordingResult(t, recPlan)
	subtitlesPath := writeSubtitleTrack(t, work, recPlan, fixture)
	for _, format := range []struct{ name, output, preset string }{
		{"15-multi-pov-short", editor.OutputFormatShort9x16, ""},
		{"16-multi-pov-landscape", editor.OutputFormatLandscape16x9, editor.PresetGameplayPOV60},
	} {
		outDir := filepath.Join(work, "render-"+format.name)
		if _, err := editor.Run(context.Background(), editor.Config{
			RecordingResultPath: resultPath,
			KillPlanPath:        selectedPath,
			OutputDir:           outDir,
			PublishDir:          filepath.Join(work, "publish"),
			FFmpegPath:          "ffmpeg",
			FFprobePath:         "ffprobe",
			Preset:              format.preset,
			OutputFormat:        format.output,
			KillCounter:         true,
			CompileSegments:     true,
			SegmentIDs:          ids,
			VictimReplay:        true,
			SubtitlesPath:       subtitlesPath,
			DryRun:              true,
		}); err != nil {
			t.Fatalf("%s editor dry run: %v", format.name, err)
		}
		var manifest editor.Manifest
		readJSON(t, filepath.Join(outDir, "edit-manifest.json"), &manifest)
		manifestGolden := normalizedJSON(t, work, manifest)
		var normalized editor.Manifest
		if err := json.Unmarshal([]byte(manifestGolden), &normalized); err != nil {
			t.Fatalf("decode normalized manifest: %v", err)
		}
		assertGolden(t, format.name+"-manifest.json", manifestGolden)
		assertGolden(t, format.name+"-ffmpeg-commands.txt", formatCommands(normalized))
		if len(manifest.Shorts) != 1 || manifest.Shorts[0].SubtitlesASS == "" {
			t.Fatalf("%s drew no subtitles", format.name)
		}
		script, err := os.ReadFile(manifest.Shorts[0].SubtitlesASS)
		if err != nil {
			t.Fatal(err)
		}
		assertGolden(t, format.name+"-subtitles.ass", string(script))
	}
}

// writeSubtitleTrack stands in for a demo's fixed transcript: a phrase of each player inside
// the first two captured plays, one the video hides and one said outside every play.
func writeSubtitleTrack(t *testing.T, work string, plan recording.RecordingPlan, fixture parsedFixture) string {
	t.Helper()
	var starts []int
	for _, segment := range plan.Segments {
		if len(starts) < 2 && !segment.ReplayOnly {
			starts = append(starts, recording.EffectiveRecordStartTick(segment, plan.Tickrate))
		}
	}
	if len(starts) < 2 {
		t.Fatal("the multi-POV capture has fewer than two plays")
	}
	rate := plan.Tickrate
	call := "dos en B, uno con AWP en la ventana y otro rotando por medio"
	spoken := [][2]int{{0, 20}, {20, 30}, {30, 60}, {80, 100}, {100, 120}, {120, 150}, {160, 170}, {170, 180}, {180, 220}, {225, 235}, {235, 255}, {255, 280}, {280, 290}, {290, 300}}
	var words []subtitles.PhraseWord
	for i, word := range strings.Fields(call) {
		words = append(words, subtitles.PhraseWord{Text: word, StartTick: starts[0] + rate + spoken[i][0]*rate/100, EndTick: starts[0] + rate + spoken[i][1]*rate/100})
	}
	track := subtitles.Track{Hidden: []string{"hidden"}, Phrases: []subtitles.Phrase{
		{ID: "before", Speaker: fixture.Teammate.Target.NameInDemo, Text: "eco esta ronda", StartTick: 1, EndTick: rate},
		{ID: "call", Speaker: fixture.Target.NameInDemo, Slot: 2, Text: call, StartTick: starts[0] + rate, EndTick: starts[0] + 4*rate, Words: words},
		{ID: "with", Speaker: fixture.Teammate.Target.NameInDemo, Text: "voy contigo por rampa", StartTick: starts[0] + 3*rate/2, EndTick: starts[0] + 7*rate/2},
		{ID: "third", Speaker: "third", Slot: 1, Text: "cuidado con el de sitio", StartTick: starts[0] + 2*rate, EndTick: starts[0] + 4*rate},
		{ID: "fourth", Speaker: "fourth", Slot: 4, Text: "tengo humo para ventana", StartTick: starts[0] + 5*rate/2, EndTick: starts[0] + 5*rate},
		{ID: "hidden", Speaker: fixture.Target.NameInDemo, Slot: 2, Text: "esto no sale", StartTick: starts[0] + 4*rate, EndTick: starts[0] + 5*rate},
		{ID: "reply", Speaker: fixture.Teammate.Target.NameInDemo, Text: "voy con flash por la derecha y entro contigo", StartTick: starts[1] + rate/2, EndTick: starts[1] + 3*rate},
		{ID: "cover", Speaker: fixture.Target.NameInDemo, Slot: 2, Text: "vale, te cubro desde atrás", StartTick: starts[1] + rate, EndTick: starts[1] + 3*rate},
	}}
	path := filepath.Join(work, "subtitles.json")
	writeJSON(t, path, track)
	return path
}

// TestSummaryPipelineGolden walks the 16:9 summary of one player: every play of the match in match order, each
// starting 5 s before its first kill, so the two round 5 plays that then overlap are captured and cut as one.
func TestSummaryPipelineGolden(t *testing.T) {
	work := t.TempDir()
	fixture := readFixture(t)
	analysed := buildKillPlan(t, fixture)
	plan := parser.WithPreRoll(analysed, 5, fixture.RoundStarts)
	if len(plan.Segments) != len(analysed.Segments)-1 {
		t.Fatalf("summary has %d plays from %d; the fixture should merge one pair", len(plan.Segments), len(analysed.Segments))
	}
	ids := make([]string, 0, len(plan.Segments))
	for _, s := range plan.Segments {
		ids = append(ids, s.ID)
	}
	planPath := filepath.Join(work, "summary-plan.json")
	writeJSON(t, planPath, plan)

	// HUD completo: the capture keeps CS2's own HUD.
	recPlan, err := recording.NewPlanFromKillPlan(plan, filepath.Join(work, "match.dem"), filepath.Join(work, "recording"), recording.DefaultStreamConfig())
	if err != nil {
		t.Fatalf("recording plan: %v", err)
	}
	script, err := recording.GenerateHLAEJavaScript(recPlan)
	if err != nil {
		t.Fatalf("HLAE script: %v", err)
	}
	assertGolden(t, "17-summary-recording-plan.json", normalizedJSON(t, work, recPlan))
	capture := simulateCapture(t, work, script, fixture.Target.SteamID64, recPlan)
	assertGolden(t, "18-summary-capture.json", normalizedJSON(t, work, capture))

	outDir := filepath.Join(work, "render")
	if _, err := editor.Run(context.Background(), editor.Config{
		RecordingResultPath: writeRecordingResult(t, recPlan),
		KillPlanPath:        planPath,
		OutputDir:           outDir,
		PublishDir:          filepath.Join(work, "publish"),
		FFmpegPath:          "ffmpeg",
		FFprobePath:         "ffprobe",
		Preset:              editor.PresetGameplayPOV60,
		OutputFormat:        editor.OutputFormatLandscape16x9,
		CompileSegments:     true,
		SegmentIDs:          ids,
		DryRun:              true,
	}); err != nil {
		t.Fatalf("editor dry run: %v", err)
	}
	var manifest editor.Manifest
	readJSON(t, filepath.Join(outDir, "edit-manifest.json"), &manifest)
	manifestGolden := normalizedJSON(t, work, manifest)
	var normalized editor.Manifest
	if err := json.Unmarshal([]byte(manifestGolden), &normalized); err != nil {
		t.Fatalf("decode normalized manifest: %v", err)
	}
	assertGolden(t, "19-summary-manifest.json", manifestGolden)
	assertGolden(t, "19-summary-ffmpeg-commands.txt", formatCommands(normalized))
}

// clashFreePick takes the best moments that one capture can film, the way the
// Studio auto pick does: a play that clashes with an earlier pick is skipped.
func clashFreePick(plan killplan.Plan, ranked []moments.Moment, limit int) []string {
	byID := map[string]killplan.Segment{}
	for _, s := range plan.Segments {
		byID[s.ID] = s
	}
	var ids []string
	for _, m := range ranked {
		if len(ids) == limit {
			break
		}
		if !slices.ContainsFunc(ids, func(id string) bool { return plan.POVClash(byID[id], byID[m.SegmentID]) }) {
			ids = append(ids, m.SegmentID)
		}
	}
	return ids
}

type captureView struct {
	Outcome          string   `json:"outcome"`
	RecordedSegments []string `json:"recorded_segments"`
	RecordOperations any      `json:"record_operations"`
	ExecutedCommands []string `json:"executed_commands"`
	FailureMessages  []string `json:"failure_messages"`
}

// simulateCapture runs the generated HLAE script in the Capture Lab MIRV
// simulator (scripts/capturelab), the same harness the recording tests use.
func simulateCapture(t *testing.T, work, script, target string, plan recording.RecordingPlan) captureView {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil {
		t.Fatal("node is required for the Capture Lab simulator step")
	}
	scriptPath := filepath.Join(work, "recording.js")
	if err := os.WriteFile(scriptPath, []byte(script), 0o600); err != nil {
		t.Fatal(err)
	}
	scenarioPath := filepath.Join(work, "scenario.json")
	victims := []string{}
	for _, segment := range plan.CaptureSegments() {
		for _, id := range []string{segment.POVSteamID64, plan.ObservedSteamID(segment)} {
			if id != "" && id != target && !slices.Contains(victims, id) {
				victims = append(victims, id)
			}
		}
	}
	writeJSON(t, scenarioPath, map[string]any{
		"schema_version": 1,
		"name":           "short-pipeline",
		"target_steamid": target,
		"players":        victims,
		"tick_step":      1,
		"max_frames":     200000,
		"expect": map[string]any{
			"outcome":           "verified",
			"recorded_segments": captureOrderSegmentIDs(plan),
			"soft_quit":         true,
		},
	})
	runner := filepath.Join(repoRoot(t), "scripts", "capturelab", "run.mjs")
	command := exec.Command(node, runner, "--script", scriptPath, "--scenario", scenarioPath)
	command.Dir = repoRoot(t)
	output, err := command.Output()
	if err != nil {
		var stderr []byte
		if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
			stderr = exitErr.Stderr
		}
		t.Fatalf("capture simulator: %v\nstdout:\n%s\nstderr:\n%s", err, output, stderr)
	}
	var view captureView
	if err := json.Unmarshal(output, &view); err != nil {
		t.Fatalf("decode capture summary: %v\n%s", err, output)
	}
	return view
}

// captureOrderSegmentIDs lists the unique segment IDs in capture order (the
// main pass by tick, then the victim replays), not the editorial order.
func captureOrderSegmentIDs(plan recording.RecordingPlan) []string {
	seen := map[string]bool{}
	var ids []string
	for _, segment := range plan.CaptureSegments() {
		if segment.ID == "" || seen[segment.ID] {
			continue
		}
		seen[segment.ID] = true
		ids = append(ids, segment.ID)
	}
	return ids
}

// writeRecordingResult stands in for the recorder's capture: one artifact per
// planned segment, sized like a real HLAE take, with no media on disk.
func writeRecordingResult(t *testing.T, plan recording.RecordingPlan) string {
	t.Helper()
	captures := plan.CaptureSegments()
	artifacts := make([]recording.RecordingArtifact, 0, len(captures))
	for _, segment := range captures {
		start := recording.EffectiveRecordStartTick(segment, plan.Tickrate)
		end := recording.EffectiveRecordEndTick(segment, plan)
		artifacts = append(artifacts, recording.RecordingArtifact{
			SegmentID:       segment.ID,
			Role:            "segment",
			Type:            "video",
			Path:            filepath.Join(plan.OutputDir, "segments", segment.ID+".mp4"),
			SizeBytes:       1,
			DurationSeconds: float64(end-start) / float64(plan.Tickrate),
			FrameRate:       fmt.Sprintf("%d/1", plan.Stream.FPS),
			Codec:           "h264",
			Width:           plan.Stream.Width,
			Height:          plan.Stream.Height,
			SampleRate:      48000,
			Channels:        2,
		})
	}
	path := filepath.Join(plan.OutputDir, "recording-result.json")
	writeJSON(t, path, recording.RecordingResult{
		Plan:        plan,
		Script:      filepath.Join(plan.OutputDir, "recording.js"),
		Artifacts:   artifacts,
		CaptureMode: recording.CaptureModeFake,
	})
	return path
}

// formatCommands prints each FFmpeg command one argument per line, with the
// filter graph split per chain, so a golden diff points at the changed filter.
func formatCommands(manifest editor.Manifest) string {
	var b strings.Builder
	for _, short := range manifest.Shorts {
		fmt.Fprintf(&b, "# %s\n", short.SegmentID)
		for i, arg := range short.FFmpegCommand {
			if i > 0 && slices.Contains([]string{"-filter_complex", "-vf", "-af"}, short.FFmpegCommand[i-1]) {
				for _, chain := range strings.Split(arg, ";") {
					for _, filter := range splitFilters(chain) {
						fmt.Fprintf(&b, "    %s\n", filter)
					}
				}
				continue
			}
			fmt.Fprintf(&b, "  %s\n", arg)
		}
		b.WriteString("\n")
	}
	return b.String()
}

// splitFilters splits a filter chain at the commas FFmpeg treats as filter
// separators: not escaped and not inside single quotes.
func splitFilters(chain string) []string {
	var filters []string
	quoted, start := false, 0
	for i := 0; i < len(chain); i++ {
		switch chain[i] {
		case '\\':
			i++
		case '\'':
			quoted = !quoted
		case ',':
			if !quoted {
				filters = append(filters, chain[start:i])
				start = i + 1
			}
		}
	}
	return append(filters, chain[start:])
}

// normalizedJSON encodes value with the temp dir and path separators
// normalized. JSON escapes `\` like JavaScript does, so one normalizer serves both.
func normalizedJSON(t *testing.T, work string, value any) string {
	t.Helper()
	encoded, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Fatalf("encode golden value: %v", err)
	}
	return normalizePaths(string(encoded), work) + "\n"
}

// assertGolden compares got with testdata/<name>, or rewrites it under -update.
func assertGolden(t *testing.T, name, got string) {
	t.Helper()
	path := filepath.Join(goldenDir, name)
	if *update {
		if err := os.WriteFile(path, []byte(got), 0o600); err != nil {
			t.Fatal(err)
		}
		return
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read golden %s: %v (run with -update to create it)", path, err)
	}
	want := strings.ReplaceAll(string(raw), "\r\n", "\n")
	if got == want {
		return
	}
	t.Errorf("%s differs from the pipeline output (review the diff, then rerun with -update if intended):\n%s", path, lineDiff(want, got))
}

// normalizePaths rewrites the temp dir to $WORK in escaped text (JSON or JS
// source) and folds the separators of the path after it to "/", so Windows and
// Linux produce the same golden. There `\\` is one separator and `\"` ends the
// string.
func normalizePaths(text, work string) string {
	slash := filepath.ToSlash(work)
	text = strings.NewReplacer(
		strings.ReplaceAll(work, `\`, `\\`), workToken,
		strings.Replace(slash, ":", `\\\\:`, 1), workToken,
		strings.Replace(slash, ":", `\\:`, 1), workToken,
		slash, workToken,
	).Replace(text)
	var out strings.Builder
	for {
		i := strings.Index(text, workToken)
		if i < 0 {
			out.WriteString(text)
			return out.String()
		}
		out.WriteString(text[:i+len(workToken)])
		text = text[i+len(workToken):]
		end := 0
	tail:
		for end < len(text) {
			c := text[end]
			// JSON spells FFmpeg's escaped quote \' as \\'.
			escapedQuote := c == '\\' && end+1 < len(text) && (text[end+1] == '"' || text[end+1] == '\'') || strings.HasPrefix(text[end:], `\\'`)
			switch {
			case strings.IndexByte("\"' \n,;:|", c) >= 0 || escapedQuote:
				break tail
			case c == '\\' && end+1 < len(text) && text[end+1] == '\\':
				out.WriteByte('/')
				end += 2
			case c == '\\':
				out.WriteByte('/')
				end++
			default:
				out.WriteByte(c)
				end++
			}
		}
		text = text[end:]
	}
}

// lineDiff aligns the lines on their longest common subsequence and lists only
// the removed (-) and added (+) ones, so an inserted line does not shift the
// rest. Goldens are a few hundred lines, so the quadratic table is cheap.
func lineDiff(want, got string) string {
	const maxShown = 40
	a := strings.Split(want, "\n")
	b := strings.Split(got, "\n")
	// lcs[i][j] is the common subsequence length of a[i:] and b[j:].
	lcs := make([][]int, len(a)+1)
	for i := range lcs {
		lcs[i] = make([]int, len(b)+1)
	}
	for i := len(a) - 1; i >= 0; i-- {
		for j := len(b) - 1; j >= 0; j-- {
			if a[i] == b[j] {
				lcs[i][j] = lcs[i+1][j+1] + 1
			} else {
				lcs[i][j] = max(lcs[i+1][j], lcs[i][j+1])
			}
		}
	}
	var out bytes.Buffer
	shown := 0
	emit := func(sign, source string, line int, text string) {
		if shown < maxShown {
			fmt.Fprintf(&out, "  %s %s:%d  %s\n", sign, source, line, text)
		}
		shown++
	}
	i, j := 0, 0
	for i < len(a) || j < len(b) {
		switch {
		case i < len(a) && j < len(b) && a[i] == b[j]:
			i++
			j++
		case i < len(a) && (j == len(b) || lcs[i+1][j] >= lcs[i][j+1]):
			emit("-", "golden", i+1, a[i])
			i++
		default:
			emit("+", "got", j+1, b[j])
			j++
		}
	}
	if shown > maxShown {
		fmt.Fprintf(&out, "  ... %d more changed lines\n", shown-maxShown)
	}
	return out.String()
}

func writeJSON(t *testing.T, path string, value any) {
	t.Helper()
	encoded, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, encoded, 0o600); err != nil {
		t.Fatal(err)
	}
}

func readJSON(t *testing.T, path string, into any) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, into); err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
}

// repoRoot relies on go test running in the package directory, which holds
// under -trimpath too, unlike runtime.Caller paths.
func repoRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatalf("locate repo root: %v", err)
	}
	return root
}

func TestShortPipelineHookVariantsAndBestKill(t *testing.T) {
	work := t.TempDir()
	fixture := readFixture(t)
	plan := buildKillPlan(t, fixture)
	ranked := moments.Rank(plan)
	ids := make([]string, 0, topMoments)
	for _, moment := range ranked[:min(topMoments, len(ranked))] {
		ids = append(ids, moment.SegmentID)
	}
	selected, err := killplan.Select(plan, ids)
	if err != nil {
		t.Fatalf("select top moments: %v", err)
	}
	selectedPath := filepath.Join(work, "selected-plan.json")
	writeJSON(t, selectedPath, selected)
	recPlan, err := recording.NewPlanFromKillPlan(selected, filepath.Join(work, "match.dem"), filepath.Join(work, "recording"), recording.DefaultStreamConfig())
	if err != nil {
		t.Fatalf("recording plan: %v", err)
	}
	script, err := recording.GenerateHLAEJavaScript(recPlan)
	if err != nil {
		t.Fatalf("HLAE script: %v", err)
	}
	simulateCapture(t, work, script, fixture.Target.SteamID64, recPlan)
	resultPath := writeRecordingResult(t, recPlan)

	edit := renderplan.NormalizeEditRequest(renderplan.EditRequest{
		HookVariants: []string{renderplan.HookModeNone, renderplan.HookModeBestKill, renderplan.HookModeText},
	})
	res, err := editor.Run(context.Background(), editor.Config{
		RecordingResultPath: resultPath,
		KillPlanPath:        selectedPath,
		OutputDir:           filepath.Join(work, "render"),
		PublishDir:          filepath.Join(work, "publish"),
		FFmpegPath:          "ffmpeg",
		FFprobePath:         "ffprobe",
		OutputFormat:        edit.Format,
		KillEffect:          edit.KillEffect,
		Transition:          edit.Transition,
		HookVariants:        edit.HookVariants,
		DryRun:              true,
	})
	if err != nil {
		t.Fatalf("editor hook_variants dry run: %v", err)
	}
	if len(res.Shorts) != 3 {
		t.Fatalf("shorts = %d, want 3", len(res.Shorts))
	}
	if res.Shorts[0].SegmentID != "hook-none" || res.Shorts[1].SegmentID != "hook-best_kill" || res.Shorts[2].SegmentID != "hook-text" {
		t.Fatalf("segment ids = %q, %q, %q", res.Shorts[0].SegmentID, res.Shorts[1].SegmentID, res.Shorts[2].SegmentID)
	}
	if len(res.Shorts[1].Parts) != len(ids)+1 || !res.Shorts[1].Parts[0].IsHook {
		t.Fatalf("best_kill parts = %+v, want %d parts with leading hook", res.Shorts[1].Parts, len(ids)+1)
	}
	if !res.Shorts[2].HookText || res.Shorts[0].HookText || res.Shorts[1].HookText {
		t.Fatalf("hook text flags = %v, %v, %v, want false, false, true", res.Shorts[0].HookText, res.Shorts[1].HookText, res.Shorts[2].HookText)
	}
}
