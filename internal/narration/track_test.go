package narration

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCaptionPauseStartsNewCue(t *testing.T) {
	words := []TimedWord{{Text: "wait", Start: 0, End: .3}, {Text: "now", Start: 5, End: 5.3}}
	cues := captionCues(words)
	if len(cues) != 2 || cues[0].text != "WAIT" || cues[0].end != .3+captionHold || cues[1].start != 5 || cues[1].text != "NOW" {
		t.Fatalf("unexpected cues across pause: %+v", cues)
	}
	words[1].Start, words[1].End = .4, .7
	if cues := captionCues(words); len(cues) != 1 || cues[0].text != "WAIT NOW" {
		t.Fatalf("adjacent words split: %+v", cues)
	}
}

func TestLoadTrackKeepsAudioBesideTimedWords(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "narration.json")
	const track = `{"engine":"local","voice":"test","speed":1,"audio":"voice.wav","duration_seconds":1.2,"words":[{"text":"¡Qué","start":0,"end":0.2},{"text":"gol!","start":0.2,"end":0.6,"emphasis":true}]}`
	load := func(body string) (Track, error) {
		t.Helper()
		if err := os.WriteFile(path, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		return LoadTrack(path)
	}
	n, err := load(track)
	if err != nil || n.Audio != filepath.Join(dir, "voice.wav") {
		t.Fatalf("load track: %+v, %v", n, err)
	}
	script, err := CaptionsASS(n, CaptionFrame{Width: 1080, Height: 1920, Font: "test", StartSeconds: 0.3, VideoSeconds: 2})
	if err != nil || !strings.Contains(script, "0:00:00.30,0:00:01.15") || !strings.Contains(script, `¡QUÉ {\c&H3FD2FF&}GOL!`) {
		t.Fatalf("missing timed emphasis: %s %v", script, err)
	}
	for _, invalid := range []string{
		strings.Replace(track, "voice.wav", "../outside.wav", 1),
		strings.Replace(track, "voice.wav", `..\\outside.wav`, 1),
		strings.Replace(track, "0.6", "2.3", 1),
		strings.Replace(track, "0.2", "0.3", 1),
		strings.Replace(track, "¡Qué", `Hola\nDialogue: injected`, 1),
	} {
		if _, err := load(invalid); err == nil {
			t.Errorf("accepted invalid narration: %s", invalid)
		}
	}
}
