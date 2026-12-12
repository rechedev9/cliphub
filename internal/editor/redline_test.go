package editor

import (
	"bytes"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestRedlineCutsKeepGeometryAndEscapeTitles(t *testing.T) {
	s := ShortEdit{Preset: PresetRedline, OutputFormat: OutputFormatShort9x16, KillEffect: KillEffectVelocity, Transition: TransitionCut, Player: `a{\pos(1,2)}b`, Map: "de_dust2", DurationSeconds: 4, Parts: []ShortPart{{DurationSeconds: 2}, {DurationSeconds: 2, TimelineStartSeconds: 2}}, Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 3}}}
	preparePhonk(&s, phonkTrack{})
	s.Effects = generatedEditEffects(s)
	f := CompilationFilter(s)
	for _, unwanted := range []string{"chromashift", "eval=frame", "geq=", "shake", "zoompan"} {
		if strings.Contains(f, unwanted) {
			t.Fatalf("found %s in %s", unwanted, f)
		}
	}
	if strings.Count(f, "pseudocolor=") != 1 || !strings.Contains(f, "between(t,1.950,2.040)") {
		t.Fatal(f)
	}
	script := redlineScript(s)
	if strings.Contains(script, `{\POS(1,2)}`) || !strings.Contains(script, "DUST II") || !strings.Contains(script, "/02") {
		t.Fatal("missing or unsafe Redline text")
	}
	s.HookText, s.KillCounter = true, true
	if script = redlineScript(s); strings.Contains(script, "DUST II") || strings.Contains(script, "/02") {
		t.Fatal("duplicated hook or counter")
	}
}

func TestRedlineClosesOnPosterOnlyWhenThereIsTime(t *testing.T) {
	s := ShortEdit{Preset: PresetRedline, OutputFormat: OutputFormatShort9x16, Player: "donk", DurationSeconds: 4, MusicPath: "song", Kills: []KillCue{{TimeSeconds: 1}, {TimeSeconds: 2.5}}, Parts: []ShortPart{{DurationSeconds: 2}, {DurationSeconds: 2, TimelineStartSeconds: 2}}, KillfeedASS: "feed.ass"}
	preparePhonk(&s, phonkTrack{})
	s.redlineASS = "ass=filename=poster.ass"
	f := CompilationFilter(s)
	if strings.Count(f, "poster.ass") != 1 || !strings.Contains(f, "feed.ass") || strings.Index(f, "poster.ass") < strings.Index(f, "feed.ass") {
		t.Fatal("expected a single poster after the centered feed")
	}
	if strings.Count(redlineScript(s), "DONK") != 4 || !strings.Contains(phonkMusicFilter(s), "gte(t,3.6400)") {
		t.Fatal("missing loop")
	}
	s.DurationSeconds = 3.1
	if redlineLoop(s) || strings.Count(redlineScript(s), "DONK") != 2 {
		t.Fatal("closing title covers gameplay")
	}
	s.DurationSeconds, s.Outro = 4, true
	if redlineLoop(s) {
		t.Fatal("overwrote the selected outro")
	}
}

func TestRedlineVelocityKeepsCenterPixels(t *testing.T) {
	mediaTest(t)
	s := ShortEdit{Output: filepath.Join(t.TempDir(), "clip.mp4"), Preset: PresetRedline, OutputFormat: OutputFormatShort9x16, KillEffect: KillEffectVelocity, Transition: TransitionCut, DurationSeconds: 1.6, Kills: []KillCue{{TimeSeconds: .8}}}
	preparePhonk(&s, phonkTrack{})
	s.Effects = generatedEditEffects(s)
	if err := writeRedline(&s); err != nil {
		t.Fatal(err)
	}
	vf := sourceVideoFilter(s) + ",crop=64:64,format=gray"
	cmd := exec.Command(ffmpegForEquivalence(t), "-v", "error", "-f", "lavfi", "-i", "color=black:s=1920x1080:r=120:d=1.6,drawbox=x=958:y=529:w=4:h=22:c=white:t=fill,drawbox=x=949:y=538:w=22:h=4:c=white:t=fill", "-vf", vf, "-f", "rawvideo", "-")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	frames, err := cmd.Output()
	if err != nil {
		t.Fatalf("%v %s", err, stderr.String())
	}
	const size = 64 * 64
	if len(frames) != 96*size || bytes.Equal(frames[:size], bytes.Repeat(frames[:1], size)) {
		t.Fatalf("invalid target, %d frames", len(frames)/size)
	}
	for i := 1; i < 96; i++ {
		if !bytes.Equal(frames[:size], frames[i*size:(i+1)*size]) {
			t.Fatalf("center changed at frame %d", i)
		}
	}
}
