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

func TestCaptionSitsUnderTheScoreboardAndGivesWayToTheDefusePanel(t *testing.T) {
	banner := false
	ids := func(theme string, state Snapshot) map[string]Node {
		r, err := NewRenderer(theme)
		if err != nil {
			t.Fatal(err)
		}
		r.Options.RoundWinBanner = banner
		nodes := map[string]Node{}
		for _, n := range r.Scene(state, ExampleTarget) {
			nodes[n.ID] = n
		}
		return nodes
	}
	captions := 0
	for _, theme := range Themes() {
		if theme.Caption == "" {
			continue
		}
		captions++
		nodes := ids(theme.ID, Example())
		label, ok := nodes["caption/label"]
		if !ok || label.Text != theme.Caption || label.Y < tourScoreY+tourScoreHeight {
			t.Fatalf("%s caption = %+v, drawn %t", theme.ID, label, ok)
		}
		accent := nodes["caption/accent"]
		if theme.CaptionColor == "" || accent.Color != theme.CaptionColor {
			t.Fatalf("%s caption accent color = %q, theme caption color %q", theme.ID, accent.Color, theme.CaptionColor)
		}
		if accent.X-1 < ctPlateX+plateWidth || accent.X+accent.W+1 > tPlateX {
			t.Fatalf("%s caption %d..%d reaches the streak plates at %d and %d", theme.ID, accent.X, accent.X+accent.W, ctPlateX+plateWidth, tPlateX)
		}
	}
	if captions == 0 {
		t.Fatal("no catalog design carries a caption")
	}
	if _, ok := ids("tournament", Example())["caption/label"]; ok {
		t.Fatal("Tournament drew a caption it does not have")
	}
	state := Example()
	state.Phase, state.Defuse = "defusing", &Defuse{}
	nodes := ids("huasopeek", state)
	if _, ok := nodes["caption/label"]; ok {
		t.Fatal("caption drawn under the defuse panel")
	}
	state = Example()
	state.Phase, state.Winner = "ended", "CT"
	if _, ok := ids("huasopeek", state)["caption/label"]; !ok {
		t.Fatal("caption hidden at round end without a banner to give way to")
	}
	banner = true
	if _, ok := ids("huasopeek", state)["caption/label"]; ok {
		t.Fatal("caption drawn under the round-win banner")
	}
}

func TestPortraitPlateSitsLeftOfTheObservedCardOnlyWithAPortrait(t *testing.T) {
	r, err := NewRenderer("huasopeek")
	if err != nil {
		t.Fatal(err)
	}
	has := func() bool {
		for _, n := range r.Scene(Example(), ExampleTarget) {
			if n.ID == "focus/portrait/plate" {
				return true
			}
		}
		return false
	}
	if has() {
		t.Fatal("portrait plate drawn without a portrait")
	}
	r.Portrait = true
	if !has() {
		t.Fatal("portrait plate missing")
	}
	for _, hide := range []bool{false, true} {
		r.Options.HideLoadout = hide
		x, y, w, h := r.PortraitBox()
		if card := Width/2 - r.tournamentFocusWidth()/2; x+w > card || y < tourPOVY || y+h > tourPOVY+tourPOVHeight {
			t.Fatalf("portrait %d,%d %dx%d leaves its plate beside the card at %d (hide loadout %t)", x, y, w, h, card, hide)
		}
	}
	tournament, err := NewRenderer("tournament")
	if err != nil {
		t.Fatal(err)
	}
	tournament.Portrait = true
	for _, n := range tournament.Scene(Example(), ExampleTarget) {
		if n.ID == "focus/portrait/plate" {
			t.Fatal("Tournament drew a portrait plate it does not take")
		}
	}
}

func TestTournamentRosterDrawsKillsLeftOfDeathsOnBothSides(t *testing.T) {
	for _, theme := range []string{"tournament", "huasopeek", "martinezsa"} {
		r, err := NewRenderer(theme)
		if err != nil {
			t.Fatal(err)
		}
		state := Example()
		nodes := map[string]Node{}
		for _, n := range r.Scene(state, ExampleTarget) {
			nodes[n.ID] = n
		}
		for _, p := range state.Players {
			prefix := "player/" + p.SteamID
			kills, okK := nodes[prefix+"/kills"]
			deaths, okD := nodes[prefix+"/deaths"]
			if !okK || !okD {
				t.Fatalf("%s missing stats for %s (%s)", theme, p.Name, p.Side)
			}
			if kills.X >= deaths.X {
				t.Fatalf("%s %s (%s) drew kills at x=%d to the right of deaths at x=%d", theme, p.Name, p.Side, kills.X, deaths.X)
			}
		}
	}
}
