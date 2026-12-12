package editor

import (
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/killplan"
)

func TestParallaxUsesRetimedEventsAndPreservesCuts(t *testing.T) {
	s := ShortEdit{Preset: PresetParallax, Player: "donk", Map: "de_dust2", Phonk: &PhonkMix{DropSeconds: 1}, OutputFormat: OutputFormatShort9x16, DurationSeconds: 8, Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 6.5, ClutchVs: 1, ClutchResult: killplan.ClutchWon}}, Parts: []ShortPart{{}, {TimelineStartSeconds: 2.1}}}
	p := depthPlan(s)
	if (p.Opening < .819 || p.Opening > .821) || p.Closing <= 6.5 || p.Clutch <= 2.1 || p.Clutch >= 6.5 || len(p.Cuts) != 1 || p.Cuts[0] != 2.1 || p.Player != "DONK" || p.Venue != "DUST II" {
		t.Fatalf("depth timing: %+v", p)
	}
	if strings.Contains(redlineScript(s), "DUST II") {
		t.Fatal("Cinema title duplicates the dimensional title")
	}
	s.Parts[1].TimelineStartSeconds = 5
	if depthPlan(s).Clutch != 0 {
		t.Fatal("clutch title crosses a cut")
	}
	s.Parts = nil
	s.Kills[1].ClutchVs = 2
	if depthPlan(s).Clutch != 0 {
		t.Fatal("false 1v1")
	}
	s.SubtitlesASS = "subtitles.ass"
	if p := depthPlan(s); p.Opening != 0 || p.Closing != 0 || !p.Bottom {
		t.Fatal("subtitles covered")
	}
}

func TestParallaxIntensitySeparatesOutputsNotCapture(t *testing.T) {
	prior := ShortResult{Preset: PresetParallaxSoft, FFmpegCommand: []string{"ffmpeg", "out.mp4"}}
	power := 0.
	for _, name := range []string{PresetParallaxSoft, PresetParallax, PresetParallaxMax} {
		p, ok := PresetByName(name)
		if !ok || p.HUDMode != "deathnotices" || p.FPS != 60 || !cinemaPreset(name) || parallaxPower(name) <= power {
			t.Fatal(name)
		}
		power = parallaxPower(name)
		current := prior
		current.Preset = name
		if artifactProducerContractMatches(prior, current, "video") != (name == prior.Preset) {
			t.Fatal("stale depth pass")
		}
	}
	if parallaxPower(PresetRedlineCinema) != 0 {
		t.Fatal("Cinema should not require depth runtime")
	}
}
