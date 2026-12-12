package radaroverlay

import (
	"strings"
	"testing"
)

func TestFullDemoShowsOnlyObservedFlightsAndClipsAtEdits(t *testing.T) {
	l := testLayout(t)
	l.FullDemo = true
	moving := Projectile{ID: 1, Kind: KindFire, X: -1000, Y: 200}
	landed := Projectile{ID: 2, Kind: KindSmoke, X: 10, Y: 10}
	next := moving
	next.X += 150
	seg := Segment{Frames: []Frame{
		{Tick: 64, Projectiles: []Projectile{moving, landed, {ID: 3, Kind: KindHE}}},
		{Tick: 72, Projectiles: []Projectile{landed, next, {ID: 4, Kind: KindHE, X: 25}}},
		{Tick: 100, Projectiles: []Projectile{moving}},
	}}
	spans := []Span{{Segment: seg, StartTick: 68, Until: .5}}
	script, err := Script(l, spans)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(script, `\move(`) != 2 || !strings.Contains(script, "Dialogue: 1,0:00:00.00,0:00:00.06") || !strings.Contains(script, `\fad(0,360)`) {
		t.Fatalf("expected a single trimmed flight and fading trail: %s", script)
	}
	l.FullDemo = false
	if script, err := Script(l, spans); err != nil || script != "" {
		t.Fatalf("flight leaked into a Short: %v %s", err, script)
	}
}

func TestFireSpreadDoesNotReplayEarlierFlamesAfterTrim(t *testing.T) {
	l := testLayout(t)
	l.FullDemo = true
	seg := Segment{Utility: []Utility{{Kind: KindFire, Tick: 0, EndTick: 128, Spread: []FireSpread{
		{Tick: 0, Points: [][3]float64{{-1000, 1000, 0}}},
		{Tick: 64, Points: [][3]float64{{-200, 200, 0}}},
	}}}}
	script, err := Script(l, []Span{{Segment: seg, StartTick: 80, Until: 1}})
	if err != nil {
		t.Fatal(err)
	}
	w := writer{l: l}
	oldX, oldY := w.point(-1000, 1000)
	x, y := w.point(-200, 200)
	r := w.units(fireRadius) * .43
	if strings.Contains(script, circleAt(oldX, oldY, r)) || !strings.Contains(script, circleAt(x, y, r)) || !strings.Contains(script, "Dialogue: 0,0:00:00.00,0:00:00.75") {
		t.Fatal("fire footprint does not match the trimmed window")
	}
}

func TestFullDemoUtilityShapesAndLifetimes(t *testing.T) {
	l := testLayout(t)
	l.FullDemo = true
	seg := Segment{Utility: []Utility{
		{Kind: KindSmoke, Side: "CT", Tick: 1, EndTick: 128},
		{Kind: KindSmoke, Side: "T", Tick: 64, EndTick: 160},
		{Kind: KindFire, Tick: 70, EndTick: 144},
		{Kind: KindFlash, Tick: 96},
		{Kind: KindHE, Tick: 128},
		{Kind: KindSmoke, Tick: 0, EndTick: 64},
	}}
	script, err := Script(l, []Span{{Segment: seg, StartTick: 64, Until: 2}})
	if err != nil {
		t.Fatal(err)
	}
	for _, part := range []string{"Dialogue: 0,0:00:00.00,0:00:01.00", "Dialogue: 0,0:00:00.00,0:00:01.50", "Dialogue: 1,0:00:00.50,0:00:00.95", "Dialogue: 1,0:00:01.00,0:00:01.45", `\1c&HFFE4CA&`, `\1c&HABD7F5&`, `\1c` + inkFire, `\1c` + inkHE, `\1c` + inkFlash} {
		if !strings.Contains(script, part) {
			t.Errorf("missing %q", part)
		}
	}
	if strings.Contains(script, `\1c`+inkSmoke) {
		t.Error("expired smoke survived the trim")
	}
}
