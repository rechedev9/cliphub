package editor

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/subtitles"
	"github.com/rechedev9/cliphub/internal/voicecomms"
)

func writeTestJSON(t *testing.T, path string, v any) string {
	t.Helper()
	body, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, body, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestAShortOfOnePlayCarriesTheTeamCommsAndSubtitulos(t *testing.T) {
	dir := t.TempDir()
	recorded := replayFixture(dir)
	play := recorded.Plan.Segments[0]
	voiceDir := filepath.Join(dir, "voice")
	writeTestJSON(t, filepath.Join(voiceDir, "voice-index.json"), voicecomms.Index{Tickrate: 64, Tracks: []voicecomms.Track{{Path: filepath.Join(voiceDir, "mate.ogg")}}})
	phrases := writeTestJSON(t, filepath.Join(dir, "subtitles.json"), subtitles.Track{Phrases: []subtitles.Phrase{
		{ID: "a", Speaker: "mate", Text: "rotamos a B", StartTick: play.TickStart + 64, EndTick: play.TickStart + 192},
	}})
	for _, tc := range []struct {
		name            string
		voice, captions string
		replay          bool
		hook            string
		wantParts       int
	}{
		{name: "voice and subtítulos", voice: voiceDir, captions: phrases, wantParts: 0},
		{name: "only subtítulos", captions: phrases, wantParts: 0},
		{name: "with a victim replay", voice: voiceDir, captions: phrases, replay: true, wantParts: 2},
		{name: "with a best kill hook", voice: voiceDir, captions: phrases, hook: HookModeBestKill, wantParts: 2},
		{name: "neither", wantParts: 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := filepath.Join(t.TempDir(), "shorts")
			if _, err := Run(context.Background(), Config{
				RecordingResultPath: writeRecordingResult(t, dir, recorded), OutputDir: out, FFmpegPath: "missing-ffmpeg", DryRun: true,
				SegmentIDs: []string{play.ID}, VoiceDir: tc.voice, SubtitlesPath: tc.captions, VictimReplay: tc.replay, HookMode: tc.hook,
			}); err != nil {
				t.Fatal(err)
			}
			body, err := os.ReadFile(filepath.Join(out, "edit-manifest.json"))
			if err != nil {
				t.Fatal(err)
			}
			var manifest Manifest
			if err := json.Unmarshal(body, &manifest); err != nil {
				t.Fatal(err)
			}
			short := manifest.Shorts[0]
			if len(manifest.Shorts) != 1 || short.SegmentID != play.ID || len(short.Parts) != tc.wantParts {
				t.Fatalf("%d Shorts, the first %s with %d parts; want one of %s with %d", len(manifest.Shorts), short.SegmentID, len(short.Parts), play.ID, tc.wantParts)
			}
			mixed := strings.Contains(strings.Join(BuildFFmpegCommand("ffmpeg", short), " "), "mate.ogg")
			if mixed != (tc.voice != "") {
				t.Errorf("the render mixes the team voice = %v, want %v", mixed, tc.voice != "")
			}
			if tc.captions == "" {
				if short.SubtitlesASS != "" {
					t.Errorf("subtítulos = %q, want none", short.SubtitlesASS)
				}
				return
			}
			script, err := os.ReadFile(short.SubtitlesASS)
			if err != nil || !strings.Contains(string(script), "Rotamos a B") {
				t.Fatalf("subtítulos script misses the frase (%v):\n%s", err, script)
			}
		})
	}
}

func TestAHorizontalShortOfOnePlayKeepsItsMusicWithTheTeamComms(t *testing.T) {
	dir := t.TempDir()
	recorded := replayFixture(dir)
	voiceDir := filepath.Join(dir, "voice")
	writeTestJSON(t, filepath.Join(voiceDir, "voice-index.json"), voicecomms.Index{Tickrate: 64, Tracks: []voicecomms.Track{{Path: filepath.Join(voiceDir, "mate.ogg")}}})
	music := writeTestJSON(t, filepath.Join(dir, "song.wav"), "song")
	out := filepath.Join(dir, "shorts")
	if _, err := Run(context.Background(), Config{
		RecordingResultPath: writeRecordingResult(t, dir, recorded), OutputDir: out, FFmpegPath: "missing-ffmpeg", DryRun: true,
		SegmentIDs: []string{recorded.Plan.Segments[0].ID}, VoiceDir: voiceDir, MusicPath: music,
		Preset: PresetGameplayPOV60, OutputFormat: OutputFormatLandscape16x9,
	}); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(out, "edit-manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest Manifest
	if err := json.Unmarshal(body, &manifest); err != nil {
		t.Fatal(err)
	}
	command := strings.Join(BuildFFmpegCommand("ffmpeg", manifest.Shorts[0]), " ")
	if !strings.Contains(command, "song.wav") || !strings.Contains(command, "mate.ogg") || strings.Contains(command, "concat-list.txt") {
		t.Fatalf("command misses the song or the team voice, or joins a concat list:\n%s", command)
	}
}

func TestAHorizontalReplayOfOnePlayKeepsTheCommsSilentAndDrawsSubtitulosOnce(t *testing.T) {
	dir := t.TempDir()
	recorded := replayFixture(dir)
	play := recorded.Plan.Segments[0]
	voiceDir := filepath.Join(dir, "voice")
	writeTestJSON(t, filepath.Join(voiceDir, "voice-index.json"), voicecomms.Index{Tickrate: 64, Tracks: []voicecomms.Track{{Path: filepath.Join(voiceDir, "mate.ogg")}}})
	phrases := writeTestJSON(t, filepath.Join(dir, "subtitles.json"), subtitles.Track{Phrases: []subtitles.Phrase{
		{ID: "a", Speaker: "mate", Text: "rotamos a B", StartTick: play.TickStart + 64, EndTick: play.TickStart + 192},
	}})
	out := filepath.Join(dir, "shorts")
	if _, err := Run(context.Background(), Config{
		RecordingResultPath: writeRecordingResult(t, dir, recorded), OutputDir: out, FFmpegPath: "missing-ffmpeg", DryRun: true,
		SegmentIDs: []string{play.ID}, VoiceDir: voiceDir, SubtitlesPath: phrases, VictimReplay: true,
		Preset: PresetGameplayPOV60, OutputFormat: OutputFormatLandscape16x9,
	}); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(out, "edit-manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest Manifest
	if err := json.Unmarshal(body, &manifest); err != nil {
		t.Fatal(err)
	}
	command := strings.Join(BuildFFmpegCommand("ffmpeg", manifest.Shorts[0]), " ")
	if got := strings.Count(command, ":a]atrim=start="); got != 1 {
		t.Errorf("the team voice plays in %d parts, want only the play and not its replay:\n%s", got, command)
	}
	if got := strings.Count(command, ".subtitles.ass"); got != 1 {
		t.Errorf("the subtítulos are drawn %d times, want once:\n%s", got, command)
	}
}
