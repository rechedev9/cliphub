package parser

import (
	"bytes"
	"context"
	"strconv"
	"testing"

	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

func TestSceneSamplerSmokes(t *testing.T) {
	s := newSceneSampler(7, CinematicSceneOptions{TickRate: 64, TickStart: 1000, TickEnd: 2000})
	s.smokeStart(1, cinematic.Vec{1, 2, 3}, 100)
	s.smokeStart(1, cinematic.Vec{1, 2, 3}, 101)
	s.smokeEnd(1, 900)
	s.smokeStart(1, cinematic.Vec{4, 5, 6}, 950)
	s.smokeStart(2, cinematic.Vec{7, 8, 9}, 1000)
	s.clearSmokes(1200)
	s.smokeStart(3, cinematic.Vec{}, 1300)
	want := []cinematic.Smoke{{At: cinematic.Vec{1, 2, 3}, TickStart: 100, TickEnd: 900}, {At: cinematic.Vec{4, 5, 6}, TickStart: 950, TickEnd: 1200},
		{At: cinematic.Vec{7, 8, 9}, TickStart: 1000, TickEnd: 1200}, {TickStart: 1300, TickEnd: 1300 + 22*64}}
	if len(s.scene.Smokes) != len(want) {
		t.Fatalf("smokes = %+v", s.scene.Smokes)
	}
	for i, smoke := range s.scene.Smokes {
		if smoke != want[i] {
			t.Errorf("smoke %d = %+v, want %+v", i, smoke, want[i])
		}
	}
}

func TestSceneSamplerStopsThePathAtTheDeath(t *testing.T) {
	s := newSceneSampler(7, CinematicSceneOptions{TickRate: 64, TickStart: 1000, TickEnd: 2000})
	s.died(1000)
	if s.scene.DeathTick != 0 {
		t.Fatal("a player who is not alive yet died")
	}
	for _, tick := range []int{1001, 1001, 1002} {
		s.add(cinematic.PathSample{Tick: tick})
	}
	s.died(1003)
	s.died(1004)
	s.add(cinematic.PathSample{Tick: 1500})
	if len(s.scene.Path) != 2 || s.scene.DeathTick != 1003 {
		t.Fatalf("scene = %+v", s.scene)
	}
}

func TestExtractCinematicSceneNeedsAPlayerAndAWindow(t *testing.T) {
	for _, opts := range []CinematicSceneOptions{{SteamID64: "x", TickRate: 64, TickEnd: 9}, {SteamID64: "7", TickEnd: 9}, {SteamID64: "7", TickRate: 64}} {
		if _, err := ExtractCinematicScene(context.Background(), bytes.NewReader(nil), opts); err == nil {
			t.Errorf("options %+v were accepted", opts)
		}
	}
}

func TestExtractCinematicSceneReadsARealDemo(t *testing.T) {
	demo := loadRosterDemo(t)
	p := demoinfocs.NewParser(bytes.NewReader(demo))
	roster, err := RosterScan(p)
	p.Close()
	if err != nil || len(roster.Players) == 0 {
		t.Fatalf("RosterScan = %d players, %v", len(roster.Players), err)
	}
	for _, player := range roster.Players {
		if _, err := strconv.ParseUint(player.SteamID64, 10, 64); err != nil {
			continue
		}
		scene, err := ExtractCinematicScene(context.Background(), bytes.NewReader(demo), CinematicSceneOptions{SteamID64: player.SteamID64, TickRate: 64, TickStart: 20000, TickEnd: 26000})
		if err != nil {
			t.Fatal(err)
		}
		if len(scene.Path) == 0 {
			continue
		}
		for _, sample := range scene.Path {
			if height := sample.Eye[2] - sample.Feet[2]; height < 20 || height > 80 {
				t.Fatalf("eyes %g units over the feet at tick %d", height, sample.Tick)
			}
		}
		return
	}
	t.Fatal("no player has a path")
}
