package editor

import (
	"context"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/rhythm"
)

func TestPhonkKeepsChainsAndAlignsCutsToTrack(t *testing.T) {
	play := ShortPart{DurationSeconds: 3, Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 1.2}}}
	second := play
	second.TimelineStartSeconds = 3
	base := ShortEdit{Preset: PresetPhonkEdit, OutputFormat: OutputFormatShort9x16, OutputFPS: 60, DurationSeconds: 6, CoverTimeSeconds: 4, MusicPath: "song", Transition: TransitionZoomWhip, Parts: []ShortPart{play, second}, Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 1.2}, {TimeSeconds: 4}, {TimeSeconds: 4.2}}}
	s := base
	track := phonkTrack{DurationSeconds: 20, StrongOnsets: []rhythm.Onset{{TimeSeconds: .3, Strength: 10}, {TimeSeconds: 9, Strength: 9}, {TimeSeconds: 11.5, Strength: 6}, {TimeSeconds: 19, Strength: 11}}}
	preparePhonk(&s, track)
	if s.Phonk.MusicStartSeconds != 8 || s.Phonk.DropSeconds != 1 || s.DurationSeconds != 5.5 || s.Parts[0].DurationSeconds != 2.5 || s.Parts[1].TimelineStartSeconds != 2.5 || s.CoverTimeSeconds != 3.5 || math.Abs(s.Kills[3].TimeSeconds-3.7) > .001 || s.Parts[1].Kills[1].TimeSeconds != 1.2 {
		t.Fatalf("bad timeline %+v", s)
	}
	if base.Parts[0].DurationSeconds != 3 || base.Kills[2].TimeSeconds != 4 {
		t.Fatal("modified shared variant")
	}
	s.Effects = generatedEditEffects(s)
	filter := CompilationFilter(s)
	for _, want := range []string{"atrim=start=8.000000", "acompressor=", "between(t,2.4440,2.5660)',chromashift", "geq=lum="} {
		if strings.Count(filter, want) != 1 {
			t.Errorf("expected one %s in %s", want, filter)
		}
	}
	base.MusicPath = ""
	preparePhonk(&base, track)
	if base.DurationSeconds != 6 || base.Phonk.MusicStartSeconds != 0 {
		t.Fatal("retimed without music")
	}
}

func TestPhonkDryRunDoesNotExecuteFFmpeg(t *testing.T) {
	dir := t.TempDir()
	music := filepath.Join(dir, "song.mp3")
	if err := os.WriteFile(music, []byte("not audio"), 0o600); err != nil {
		t.Fatal(err)
	}
	result, err := Run(context.Background(), Config{
		RecordingResultPath: writeRecordingResultFixture(t, dir),
		OutputDir:           filepath.Join(dir, "shorts"),
		FFmpegPath:          filepath.Join(dir, "missing-ffmpeg"),
		Preset:              PresetRedlineCinema,
		MusicPath:           music,
		CompileSegments:     true,
		DryRun:              true,
	})
	if err != nil || len(result.Shorts) != 1 {
		t.Fatalf("dry run: %d shorts, %v", len(result.Shorts), err)
	}
}

func TestPhonkProtectsLastKillAndRoundsToFrames(t *testing.T) {
	track := phonkTrack{DurationSeconds: 3, BeatTimesSeconds: []float64{1.5, 2.123}}
	if got := phonkTailTrim(track, 5.4, .4, 60); got != 17.0/60 {
		t.Fatal(got)
	}
	if got := phonkTailTrim(track, 2.4, .1, 60); got != 0 {
		t.Fatal(got)
	}
}
