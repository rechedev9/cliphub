package parser

import (
	"bytes"
	"context"
	"testing"

	"github.com/golang/geo/r3"
	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/common"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/sendtables"

	"github.com/rechedev9/cliphub/internal/radaroverlay"
)

func TestExtractRadarTrackRefusesAnUncalibratedMapAndEmptyOptions(t *testing.T) {
	window := []radaroverlay.Window{{ID: "a", TickEnd: 10}}
	for name, opts := range map[string]RadarTrackOptions{
		"no calibration": {TickRate: 64, Map: "de_unknown", Windows: window},
		"no tick rate":   {Map: "de_mirage", Windows: window},
		"no windows":     {TickRate: 64, Map: "de_mirage"},
	} {
		if _, err := ExtractRadarTrack(context.Background(), bytes.NewReader(nil), opts); err == nil {
			t.Errorf("%s: ExtractRadarTrack accepted the options", name)
		}
	}
}

func TestRadarSamplerKeepsTheRoundDeathsAndTheUtilityOfEachWindow(t *testing.T) {
	s := newRadarSampler(RadarTrackOptions{TickRate: 64, Map: "de_mirage", Windows: []radaroverlay.Window{
		{ID: "a", TickStart: 10000, TickEnd: 11000},
	}})
	if s.step != 4 || s.lastTick != 11000 {
		t.Fatalf("sampler step %d last %d, want 4 and 11000", s.step, s.lastTick)
	}
	s.deaths = []radaroverlay.Death{
		{Slot: 1, Tick: 8000},              // Last round: cleared below.
		{Slot: 2, Tick: 9500},              // This round, before the play: shows from its start.
		{Slot: 3, Tick: 10500},             // During the play.
		{Slot: 4, Tick: 12000},             // After the play.
		{Slot: 5, Tick: 7000, Until: 9000}, // An older round.
	}
	s.utility = []radaroverlay.Utility{
		{Kind: radaroverlay.KindSmoke, Tick: 9000},                 // Still burning when the play starts.
		{Kind: radaroverlay.KindSmoke, Tick: 8000, EndTick: 9800},  // Gone before it.
		{Kind: radaroverlay.KindFlash, Tick: 9000},                 // A flash before the play shows nothing.
		{Kind: radaroverlay.KindHE, Tick: 10200},                   // During it.
		{Kind: radaroverlay.KindFire, Tick: 10800, EndTick: 11200}, // Lit during it.
		{Kind: radaroverlay.KindSmoke, Tick: 11500},                // After it.
	}
	s.openSmokes[7] = 0
	s.roundStart(8500)
	if s.deaths[0].Until != 8500 || s.utility[0].EndTick != 8500 || len(s.openSmokes) != 0 {
		t.Fatalf("round start left %+v / %+v open", s.deaths[0], s.utility[0])
	}
	// The round restarted at 8500: undo it for the rest of the case, which is one round.
	s.deaths[1].Until, s.deaths[2].Until, s.deaths[3].Until = 0, 0, 0
	s.utility[0].EndTick = 0
	seg := s.segments()[0]
	var slots []int
	for _, d := range seg.Deaths {
		slots = append(slots, d.Slot)
	}
	if len(slots) != 2 || slots[0] != 2 || slots[1] != 3 {
		t.Errorf("death slots = %v, want the round's deaths up to the play's end [2 3]", slots)
	}
	var kinds []string
	for _, u := range seg.Utility {
		kinds = append(kinds, u.Kind)
	}
	if len(kinds) != 3 || kinds[0] != radaroverlay.KindSmoke || kinds[1] != radaroverlay.KindHE || kinds[2] != radaroverlay.KindFire {
		t.Errorf("utility = %v, want the burning smoke, the HE and the fire", kinds)
	}
}

type radarEntity struct {
	sendtables.Entity
	serial int
	pos    r3.Vector
}

func (e radarEntity) ID() int             { return 21 }
func (e radarEntity) SerialNum() int      { return e.serial }
func (e radarEntity) Position() r3.Vector { return e.pos }

func TestRadarProjectilesDistinguishReusedEntitiesAndSkipMissingPositions(t *testing.T) {
	sample := func(serial int) radaroverlay.Projectile {
		g := &common.Equipment{Type: common.EqIncendiary}
		got := radarProjectiles(map[int]*common.GrenadeProjectile{
			1: nil, 2: {Entity: radarEntity{}, WeaponInstance: g},
			21: {Entity: radarEntity{serial: serial, pos: r3.Vector{X: 1.123, Y: 2, Z: 3}}, WeaponInstance: g},
		})
		if len(got) != 1 || got[0].Kind != radaroverlay.KindFire || got[0].X != 1.1 {
			t.Fatalf("projectiles: %+v", got)
		}
		return got[0]
	}
	if sample(2) != sample(2) || sample(2).ID == sample(3).ID {
		t.Fatal("projectile identity must stay stable until an entity is reused")
	}
}

func TestRadarFireRecordsChangesAndEndsWithLastFlame(t *testing.T) {
	for _, full := range []bool{false, true} {
		s := newRadarSampler(RadarTrackOptions{FullDemo: full, TickRate: 64})
		s.utility = []radaroverlay.Utility{{Kind: radaroverlay.KindFire, Tick: 100}}
		s.openFires[8] = 0
		first := common.Fire{Vector: r3.Vector{X: 120, Y: 200}, IsBurning: true}
		second := common.Fire{Vector: r3.Vector{X: 148, Y: 210}, IsBurning: true}
		s.observeFire(8, 0, 100, []common.Fire{first})
		s.observeFire(8, 0, 101, []common.Fire{first})
		s.observeFire(8, 0, 103, []common.Fire{first, second})
		first.IsBurning = false
		s.observeFire(8, 0, 110, []common.Fire{first, second})
		s.observeFire(8, 0, 116, nil)
		if s.utility[0].EndTick != 0 {
			t.Fatal("missing samples extinguished active flames")
		}
		second.IsBurning = false
		s.observeFire(8, 0, 120, []common.Fire{first, second})
		u := s.utility[0]
		if u.EndTick != 120 || len(s.openFires) != 0 {
			t.Fatalf("fire did not stop at the last flame: %+v", u)
		}
		if full {
			if len(u.Spread) != 3 || u.Spread[1].Tick != 103 || len(u.Spread[1].Points) != 2 || len(u.Spread[2].Points) != 1 || u.Spread[2].Points[0][0] != 148 {
				t.Fatalf("wrong fire history: %+v", u.Spread)
			}
		} else if len(u.Spread) != 0 {
			t.Fatal("Short acquired fire history")
		}
	}
}

func TestExtractRadarTrackReadsARealDemo(t *testing.T) {
	demo := loadRosterDemo(t)
	p := demoinfocs.NewParser(bytes.NewReader(demo))
	roster, err := RosterScan(p)
	p.Close()
	if err != nil || len(roster.Players) == 0 {
		t.Fatalf("RosterScan = %d players, %v", len(roster.Players), err)
	}
	window := radaroverlay.Window{ID: "seg-001", POVSteamID64: roster.Players[0].SteamID64, TickStart: 20000, TickEnd: 20640}
	track, err := ExtractRadarTrack(context.Background(), bytes.NewReader(demo), RadarTrackOptions{
		DemoSHA256: "sha", TickRate: 64, Map: roster.Match.Map, Windows: []radaroverlay.Window{window},
	})
	if err != nil {
		t.Fatalf("ExtractRadarTrack error = %v", err)
	}
	seg := track.Segments[0]
	if len(seg.Frames) < 150 || seg.Frames[0].Tick < window.TickStart || seg.Frames[len(seg.Frames)-1].Tick > window.TickEnd {
		t.Fatalf("frames = %d, want about %d samples a second inside the window", len(seg.Frames), radaroverlay.SamplesPerSecond)
	}
	players := 0
	for _, f := range seg.Frames {
		players += len(f.Players)
		for _, pl := range f.Players {
			if px, py := track.Calibration.WorldToPixel(pl.X, pl.Y); px < -64 || py < -64 || px > 1088 || py > 1088 {
				t.Fatalf("player %d at radar pixel (%.0f, %.0f), outside the map", pl.Slot, px, py)
			}
		}
	}
	if players == 0 {
		t.Error("no player was sampled in the window")
	}
}
