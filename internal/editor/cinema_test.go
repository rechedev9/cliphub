package editor

import (
	"os/exec"
	"strings"
	"testing"
)

func TestCinemaFavorsMotionMatchesOnBeat(t *testing.T) {
	a := phonkTrack{DurationSeconds: 10, BeatTimesSeconds: []float64{2.25, 2.5}}
	left := cinemaShot{tail: make([]string, 12)}
	left.tail[6] = "left"
	left.tail[9] = "right"
	for direction, want := range map[string]float64{"right": .75, "left": .50} {
		if got := cinemaTrim(a, left, cinemaShot{enter: direction}, 13, 1, 60, 0); got != want {
			t.Fatalf("%s cut %.2f", direction, got)
		}
	}
	if got := cinemaTrim(a, left, cinemaShot{enter: "right"}, 13, .52, 60, 0); got != .5 {
		t.Fatal("cut too close to last action")
	}
}

func TestCinemaAudioTailRespectsFootageAndVoices(t *testing.T) {
	s := ShortEdit{Preset: PresetRedlineCinema, Phonk: &PhonkMix{}, Transition: TransitionCut, Parts: []ShortPart{{DurationSeconds: 2}, {DurationSeconds: 2, TimelineStartSeconds: 2}}}
	if cinemaOverlap(s, 0) != 0 {
		t.Fatal("no audio available past cut")
	}
	s.Parts[0].SourceArtifact.DurationSeconds = 2.5
	f := CompilationFilter(s)
	if !strings.Contains(f, "adelay=96000S") || !strings.Contains(f, "[cinemadry][room0]amix=") {
		t.Fatal(f)
	}
	s.VoiceTracks = []string{"team"}
	if cinemaOverlap(s, 0) != 0 {
		t.Fatal("dialogue overlap")
	}
}

func TestCinemaMaskAndFinale(t *testing.T) {
	s := ShortEdit{Preset: PresetRedlineCinema, Phonk: &PhonkMix{DropSeconds: 1}, DurationSeconds: 8, Transition: TransitionCut, Player: "donk", Map: "de_dust2", Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 6.5}}, KillEffect: KillEffectVelocity}
	script := redlineScript(s)
	if !strings.Contains(script, `\iclip(m `) || strings.Count(script, "DUST II") != 2 {
		t.Fatal("missing moving title or loop")
	}
	if len(generatedKillEffects(s)) > 0 || !strings.Contains(cinemaMusic(s), "between(t,") {
		t.Fatal("expected fixed geometry and a music break")
	}
	if strings.Contains(script, "CLUTCH") {
		t.Fatal("unearned clutch label")
	}
	s.Kills[1].ClutchVs = 1
	s.Kills[1].ClutchResult = "won"
	if !strings.Contains(redlineScript(s), "CLUTCH") {
		t.Fatal("missing 1v1 result")
	}
	s.ImpactSound = true
	if strings.Contains(cinemaMusic(s), "aeval=") {
		t.Fatal("duplicated bass hit")
	}
	s.Outro = true
	if strings.Count(redlineScript(s), "DUST II") != 1 {
		t.Fatal("duplicated outro")
	}
}

func TestCinemaFinaleRendersOverAMonoTrack(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	s := ShortEdit{Preset: PresetRedlineCinema, Phonk: &PhonkMix{DropSeconds: 1}, DurationSeconds: 4, Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 3}}}
	filter := strings.TrimSuffix(cinemaMusic(s), ",")
	if out, err := exec.Command(ffmpeg, "-v", "error", "-f", "lavfi", "-i", "sine=f=220:d=4", "-af", filter, "-f", "null", "-").CombinedOutput(); err != nil {
		t.Fatalf("render mono track: %v: %s", err, out)
	}
}
