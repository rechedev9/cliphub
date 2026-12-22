package pipeline

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicrender"
)

func TestCinematicPipelineGolden(t *testing.T) {
	plan, err := cinematic.Build(cinematic.Input{
		DemoSHA256: strings.Repeat("a", 64), Map: "de_ancient", Player: "player", TickRate: 64,
		Round:   cinematic.Round{Number: 7, StartTick: 1000, Bajas: []cinematic.Baja{{Tick: 2000, Victim: "one"}, {Tick: 3200, Victim: "two"}}},
		Options: cinematic.Options{Round: 7, Intensity: cinematic.IntensityMedium, Cards: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	commands, _, cards, err := cinematicrender.Commands(cinematicrender.Request{
		Plan: plan, Sources: cinematicrender.Sources{POV: "pov.mp4", External: "external.mp4"}, Out: "cinematic.mp4",
	}, "work", "fonts")
	if err != nil {
		t.Fatal(err)
	}
	out := strings.Builder{}
	for _, command := range commands {
		for _, arg := range command.Args {
			kept := strings.ReplaceAll(arg, `\'`, "\x00")
			slashed := strings.ReplaceAll(filepath.ToSlash(kept), "\x00", `\'`)
			out.WriteString(strings.ReplaceAll(slashed, ";", ";\n") + "\n")
		}
		out.WriteString("\n")
	}
	assertGolden(t, "21-cinematic-ffmpeg-commands.txt", out.String()+cards)
}
