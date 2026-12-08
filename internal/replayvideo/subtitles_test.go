package replayvideo

import (
	"strings"
	"testing"
)

func TestBuildASSAndArgsWithOverlays(t *testing.T) {
	p := Plan{
		FPS:      30,
		Width:    720,
		Height:   720,
		Speed:    1,
		Title:    "Mirage B Execute",
		Note:     "Flash {ct} + smoke\nfast",
		Segments: []Segment{{Frames: 150, Title: "Ronda 4", Note: "Comentario de ronda"}},
		Subtitles: []SubtitleCue{
			{Speaker: "Ana", Slot: 0, Text: "Vamos B", StartSeconds: 0.5, EndSeconds: 2.0},
			{Speaker: "Luis", Slot: 1, Text: "Humo ventana", StartSeconds: 1.5, EndSeconds: 3.5},
		},
		Out:      "out.mp4",
		ASSFile:  "out.mp4.ass",
		FontsDir: "fonts",
	}
	if !p.HasOverlays() {
		t.Fatal("expected HasOverlays true")
	}
	script, err := BuildASS(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"Style: Banner,",
		"Style: Note,",
		"Style: Subtitle,",
		"Ronda 4",
		"Comentario de ronda",
		"Ana:{\\c&HFFFFFF&} Vamos B",
		"Luis:{\\c&HFFFFFF&} Humo ventana",
	} {
		if !strings.Contains(script, want) {
			t.Fatalf("ASS lacks %q:\n%s", want, script)
		}
	}

	cmd, err := Args(p)
	if err != nil {
		t.Fatal(err)
	}
	line := strings.Join(cmd.Args, " ")
	if !strings.Contains(line, "-vf ass=filename=") {
		t.Fatalf("Args without voice lacks -vf ass:\n%s", line)
	}

	p.Tracks = []Track{{Path: "a.ogg", DurationMS: 600_000}}
	p.Sync = Sync{Tickrate: 64, OffsetMS: 0}
	p.Segments[0].Voice = &Range{FromTick: 0, ToTick: 320}
	cmdVoice, err := Args(p)
	if err != nil || !cmdVoice.Voice {
		t.Fatalf("Args with voice err=%v voice=%v", err, cmdVoice.Voice)
	}
	voiceLine := strings.Join(cmdVoice.Args, " ")
	if !strings.Contains(voiceLine, "[0:v]ass=filename=") || !strings.Contains(voiceLine, "-map [vout] -map [aout]") {
		t.Fatalf("Args with voice lacks ASS in filter_complex:\n%s", voiceLine)
	}
}
