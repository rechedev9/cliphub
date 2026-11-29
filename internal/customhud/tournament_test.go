package customhud

import (
	"fmt"
	"strings"
	"testing"
)

func TestDamageOnARightAnchoredBarMarksTheHealthLostOnItsLeft(t *testing.T) {
	r, err := NewRenderer("tournament")
	if err != nil {
		t.Fatal(err)
	}
	before, after := Example(), Example()
	before.Tick, after.Tick = 100, 164
	after.Players[8].Health = 60
	id := "player/" + after.Players[8].SteamID + "/bar"
	bar := func(s Snapshot) Node {
		for _, n := range r.Scene(s, ExampleTarget) {
			if n.ID == id {
				return n
			}
		}
		t.Fatalf("missing %s", id)
		return Node{}
	}
	old, current := bar(before), bar(after)
	if current.X <= old.X || current.X+current.W != old.X+old.W {
		t.Fatalf("the right roster bar did not keep its right edge: old %+v, new %+v", old, current)
	}
	timeline := Timeline{Version: TelemetryVersion, DemoSHA256: strings.Repeat("a", 64), TargetSteamID: ExampleTarget, TickRate: 64, EndTick: 400, Snapshots: []Snapshot{before, after}}
	ass, err := r.ASS(timeline, Window{StartTick: 100, Frames: 120})
	if err != nil {
		t.Fatal(err)
	}
	want := fmt.Sprintf("m %d %d l %d %d", old.X, old.Y, current.X, old.Y)
	for _, line := range strings.Split(ass, "\n") {
		if strings.Contains(line, ",damage,") && strings.Contains(line, want) {
			return
		}
	}
	t.Fatalf("no damage cue covers %d..%d on the left of the bar", old.X, current.X)
}

func TestTournamentPlatesDrawAboveTheirEdgeWhateverTheEventOrder(t *testing.T) {
	r, err := NewRenderer("tournament")
	if err != nil {
		t.Fatal(err)
	}
	layers := map[string]int{}
	for _, n := range r.Scene(Example(), ExampleTarget) {
		layers[n.ID] = n.Layer
	}
	plates := 0
	for id, layer := range layers {
		base, ok := strings.CutSuffix(id, "/plate")
		if !ok {
			continue
		}
		if edge, ok := layers[base+"/edge"]; ok {
			plates++
			if edge >= layer {
				t.Fatalf("%s edge on layer %d, plate on layer %d", base, edge, layer)
			}
		}
		if sheen, ok := layers[base+"/sheen"]; ok && sheen <= layer {
			t.Fatalf("%s sheen on layer %d, plate on layer %d", base, sheen, layer)
		}
	}
	if plates < 12 {
		t.Fatalf("only %d tournament plates with an edge", plates)
	}
	for _, id := range []string{"score/ct-points", "score/t-points"} {
		if layers[id+"-glow"] >= layers[id] {
			t.Fatalf("%s glow on layer %d over its digits on layer %d", id, layers[id+"-glow"], layers[id])
		}
	}
}
