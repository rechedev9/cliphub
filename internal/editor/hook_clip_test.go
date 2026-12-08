package editor

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recording"
)

func writeHookTestRecording(t *testing.T, dir string) (string, string) {
	t.Helper()
	clip1 := filepath.Join(dir, "seg-001.mp4")
	clip2 := filepath.Join(dir, "seg-002.mp4")
	if err := os.WriteFile(clip1, []byte("clip1"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(clip2, []byte("clip2"), 0o600); err != nil {
		t.Fatal(err)
	}
	plan := recording.RecordingPlan{
		DemoMap:          "de_mirage",
		Tickrate:         64,
		TargetSteamID64:  "76561198000000001",
		TargetNameInDemo: "reche",
		Stream:           recording.DefaultStreamConfig(),
		Segments: []recording.RecordingSegment{
			{
				ID:        "seg-001",
				Round:     1,
				TickStart: 1000,
				TickEnd:   1512,
				Kills: []killplan.Kill{
					{Tick: 1320, Weapon: "ak47"},
				},
			},
			{
				ID:        "seg-002",
				Round:     4,
				TickStart: 2000,
				TickEnd:   2640,
				Kills: []killplan.Kill{
					{Tick: 2256, Weapon: "awp"},
					{Tick: 2448, Weapon: "awp", Headshot: true, NoScope: true},
				},
			},
		},
	}
	kpPath := filepath.Join(dir, "killplan.json")
	kpBytes, err := json.Marshal(plan.ToKillPlan())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(kpPath, kpBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	rec := recording.RecordingResult{
		Plan: plan,
		Artifacts: []recording.RecordingArtifact{
			{SegmentID: "seg-001", Role: "segment", Type: "video", Path: clip1, DurationSeconds: 8},
			{SegmentID: "seg-002", Role: "segment", Type: "video", Path: clip2, DurationSeconds: 10},
		},
	}
	recPath := filepath.Join(dir, "recording-result.json")
	recBytes, err := json.Marshal(rec)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(recPath, recBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	return recPath, kpPath
}

func TestBestKillHookPrependsTeaserAndShiftsTimeline(t *testing.T) {
	dir := t.TempDir()
	recPath, kpPath := writeHookTestRecording(t, dir)
	res, err := Run(context.Background(), Config{
		RecordingResultPath: recPath,
		KillPlanPath:        kpPath,
		OutputDir:           filepath.Join(dir, "out"),
		PublishDir:          filepath.Join(dir, "pub"),
		CompileSegments:     true,
		HookMode:            HookModeBestKill,
		HookText:            true,
		DryRun:              true,
	})
	if err != nil {
		t.Fatalf("Run best_kill error = %v", err)
	}
	if len(res.Shorts) != 1 {
		t.Fatalf("shorts = %d, want 1", len(res.Shorts))
	}
	short := res.Shorts[0]
	if short.HookMode != HookModeBestKill || short.HookText {
		t.Fatalf("hook metadata = mode %q text %v, want best_kill / false", short.HookMode, short.HookText)
	}
	if len(short.Parts) != 3 {
		t.Fatalf("parts = %d, want 3 (hook + 2 segments)", len(short.Parts))
	}
	hook := short.Parts[0]
	if !hook.IsHook || hook.SegmentID != "seg-002-hook" {
		t.Fatalf("hook part = %+v, want IsHook on seg-002-hook", hook)
	}
	if hook.SourceStartSeconds <= 0 || hook.DurationSeconds < 1.5 || hook.DurationSeconds > 2.5 {
		t.Fatalf("hook window = start %.3f dur %.3f, want start>0 and dur in [1.5, 2.5]", hook.SourceStartSeconds, hook.DurationSeconds)
	}
	if short.Parts[1].TimelineStartSeconds != hook.DurationSeconds {
		t.Fatalf("part[1] TimelineStartSeconds = %.3f, want %.3f", short.Parts[1].TimelineStartSeconds, hook.DurationSeconds)
	}
	cmd := strings.Join(short.FFmpegCommand, " ")
	if !strings.Contains(cmd, "-ss ") || !strings.Contains(cmd, "-t 2.000") {
		t.Fatalf("ffmpeg command missing cold-open -ss/-t trim: %s", cmd)
	}
	for _, e := range short.Effects {
		if e.Type == EffectText && e.Source == "edit-request" && e.StartSeconds == 0 {
			t.Fatalf("best_kill emitted text hook effect: %+v", e)
		}
	}
}

func TestBestKillHookWorksForSingleSegmentShort(t *testing.T) {
	dir := t.TempDir()
	recPath, kpPath := writeHookTestRecording(t, dir)
	res, err := Run(context.Background(), Config{
		RecordingResultPath: recPath,
		KillPlanPath:        kpPath,
		OutputDir:           filepath.Join(dir, "out"),
		PublishDir:          filepath.Join(dir, "pub"),
		SegmentIDs:          []string{"seg-002"},
		HookMode:            HookModeBestKill,
		DryRun:              true,
	})
	if err != nil {
		t.Fatalf("Run single-segment best_kill error = %v", err)
	}
	if len(res.Shorts) != 1 || len(res.Shorts[0].Parts) != 2 {
		t.Fatalf("single-segment best_kill parts = %d, want 2", len(res.Shorts[0].Parts))
	}
	if !res.Shorts[0].Parts[0].IsHook || res.Shorts[0].Parts[1].SegmentID != "seg-002" {
		t.Fatalf("unexpected parts = %+v", res.Shorts[0].Parts)
	}
}

func TestHookVariantsProducesDistinctOutputsInOneManifest(t *testing.T) {
	dir := t.TempDir()
	recPath, kpPath := writeHookTestRecording(t, dir)
	variants := []string{HookModeNone, HookModeBestKill, HookModeText}
	res, err := Run(context.Background(), Config{
		RecordingResultPath: recPath,
		KillPlanPath:        kpPath,
		OutputDir:           filepath.Join(dir, "out"),
		PublishDir:          filepath.Join(dir, "pub"),
		HookVariants:        variants,
		DryRun:              true,
	})
	if err != nil {
		t.Fatalf("Run hook_variants error = %v", err)
	}
	if !slices.Equal(res.HookVariants, variants) {
		t.Fatalf("result HookVariants = %v, want %v", res.HookVariants, variants)
	}
	if len(res.Shorts) != 3 {
		t.Fatalf("shorts = %d, want 3", len(res.Shorts))
	}
	wantIDs := []string{"hook-none", "hook-best_kill", "hook-text"}
	seenOutputs := map[string]bool{}
	for i, s := range res.Shorts {
		if s.SegmentID != wantIDs[i] || s.HookMode != variants[i] {
			t.Fatalf("short[%d] = segment %q hook_mode %q, want %q / %q", i, s.SegmentID, s.HookMode, wantIDs[i], variants[i])
		}
		if seenOutputs[s.Output] || seenOutputs[s.PublishPath] {
			t.Fatalf("duplicate output path on short[%d]: %q / %q", i, s.Output, s.PublishPath)
		}
		seenOutputs[s.Output] = true
		seenOutputs[s.PublishPath] = true
		if s.HookText != (variants[i] == HookModeText) {
			t.Fatalf("short[%d] HookText = %v, want %v", i, s.HookText, variants[i] == HookModeText)
		}
	}
	if len(res.Shorts[1].Parts) != 3 || !res.Shorts[1].Parts[0].IsHook {
		t.Fatalf("best_kill variant parts = %+v, want leading hook part", res.Shorts[1].Parts)
	}
	if len(res.Shorts[0].Parts) != 2 || res.Shorts[0].Parts[0].IsHook {
		t.Fatalf("none variant should have 2 parts without hook: %+v", res.Shorts[0].Parts)
	}
	if res.Shorts[1].DurationSeconds <= res.Shorts[0].DurationSeconds {
		t.Fatalf("best_kill duration %.3f should exceed none duration %.3f", res.Shorts[1].DurationSeconds, res.Shorts[0].DurationSeconds)
	}
	var pack PackManifest
	packBytes, err := os.ReadFile(filepath.Join(dir, "pub", "pack-manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(packBytes, &pack); err != nil {
		t.Fatal(err)
	}
	if len(pack.Items) != 3 || pack.Items[1].HookMode != HookModeBestKill {
		t.Fatalf("pack items = %+v, want 3 items with hook_mode", pack.Items)
	}
}
