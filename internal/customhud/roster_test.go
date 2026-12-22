package customhud

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/common"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/constants"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/events"
	st "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/sendtables"
)

type pawnEntity struct {
	propertyEntity
	id int
}

func (e pawnEntity) ID() int { return e.id }

type pawnWorld struct{ pawns map[uint64]pawnEntity }

func (w pawnWorld) IngameTick() int                              { return 0 }
func (w pawnWorld) TickRate() float64                            { return 64 }
func (w pawnWorld) FindPlayerByHandle(uint64) *common.Player     { return nil }
func (w pawnWorld) FindPlayerByPawnHandle(uint64) *common.Player { return nil }
func (w pawnWorld) FindWeaponByEntityID(int) *common.Equipment   { return nil }
func (w pawnWorld) FindEntityByHandle(h uint64) st.Entity        { return w.pawns[h] }

func (w pawnWorld) player(id int, steamID uint64, team common.Team, spawned bool) *common.Player {
	pl := common.NewPlayer(w)
	pl.SteamID64, pl.Name, pl.Team, pl.IsConnected = steamID, "player", team, true
	handle := uint64(constants.InvalidEntityHandleSource2)
	if spawned {
		handle = uint64(1000 + id)
		w.pawns[handle] = pawnEntity{id: 100 + id, propertyEntity: propertyEntity{values: map[string]st.PropertyValue{"m_iHealth": {Any: int32(100)}}}}
	}
	pl.Entity = pawnEntity{id: id, propertyEntity: propertyEntity{values: map[string]st.PropertyValue{
		"m_hPawn":        {Any: handle},
		"m_hPlayerPawn":  {Any: handle},
		"m_bPawnIsAlive": {Any: false},
	}}}
	return pl
}

func (w pawnWorld) kill(p *common.Player) {
	handle, _ := p.Entity.PropertyValue("m_hPlayerPawn")
	w.pawns[handle.Handle()].values["m_iHealth"] = st.PropertyValue{Any: int32(0)}
	w.pawns[handle.Handle()].values["m_lifeState"] = st.PropertyValue{Any: uint64(2)}
}

func cardIDs(t *testing.T, theme string, s Snapshot) []string {
	t.Helper()
	r, err := NewRenderer(theme)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, n := range r.Scene(s, ExampleTarget) {
		if rest, ok := strings.CutPrefix(n.ID, "player/"); ok {
			id, _, _ := strings.Cut(rest, "/")
			if !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
	}
	slices.Sort(ids)
	return ids
}

func TestCoachWhoIsAliveOnlyInFreezeTimeIsNotOnTheHUD(t *testing.T) {
	const first uint64 = 76561199000000001
	const coach uint64 = 76561198000000001
	const substitute uint64 = 76561199000000009
	w := pawnWorld{pawns: map[uint64]pawnEntity{}}
	players := []*common.Player{w.player(1, coach, common.TeamCounterTerrorists, true)}
	var real []string
	for i := range 5 {
		steamID := first + uint64(i)
		real = append(real, strconv.FormatUint(steamID, 10))
		players = append(players, w.player(2+i, steamID, common.TeamCounterTerrorists, true))
	}
	frames := []func(*extractionParser){
		func(p *extractionParser) {
			p.state.tick, p.state.freeze = 100, true
			p.dispatch.Dispatch(events.RoundStart{})
		},
		func(p *extractionParser) { p.state.tick, p.state.freeze = 164, false; w.kill(p.state.players[0]) },
		func(p *extractionParser) { p.state.tick = 228; w.kill(p.state.players[5]) },
		func(p *extractionParser) { p.state.tick = 292; p.state.players[4].IsConnected = false },
		func(p *extractionParser) {
			p.state.tick = 356
			p.state.players = append(p.state.players, w.player(8, substitute, common.TeamTerrorists, true))
		},
	}
	p := &extractionParser{state: &extractionState{players: players}, frames: frames}
	d, err := extract(context.Background(), strings.NewReader(""), fmt.Sprintf("%x", sha256.Sum256(nil)), ExampleTarget, 64, func(io.Reader) (demoinfocs.Parser, error) { return p, nil })
	if err != nil {
		t.Fatal(err)
	}
	sub := strconv.FormatUint(substitute, 10)
	for _, tc := range []struct {
		tick  int
		cards []string
		alive int
		slots int
	}{
		{100, real, 5, 5},
		{164, real, 5, 5},
		{228, real, 4, 5},
		{292, []string{real[0], real[1], real[2], real[4]}, 3, 4},
		{356, []string{real[0], real[1], real[2], real[4], sub}, 3, 4},
	} {
		s, ok := d.At(tc.tick)
		if !ok {
			t.Fatalf("tick %d is not covered", tc.tick)
		}
		for _, theme := range []string{"arena", "focus", "tournament"} {
			if got := cardIDs(t, theme, s); !slices.Equal(got, tc.cards) {
				t.Fatalf("%s cards at %d = %v, want %v", theme, tc.tick, got, tc.cards)
			}
		}
		if got := verticalState(&Renderer{}, s); got.CTAlive != tc.alive || got.CTSlots != tc.slots {
			t.Fatalf("vertical CT at %d = %d of %d, want %d of %d", tc.tick, got.CTAlive, got.CTSlots, tc.alive, tc.slots)
		}
	}
	if number, ok := d.TournamentNumber(100, real[4]); !ok || number != 5 {
		t.Fatalf("radar number of the fifth player = %d %v, want 5", number, ok)
	}
	if _, ok := d.TournamentNumber(100, strconv.FormatUint(coach, 10)); ok {
		t.Fatal("the coach has a radar number")
	}
}

func TestStoredTelemetryLosesTheCoachOnDecode(t *testing.T) {
	const coach = "76561198000000001"
	state := Example()
	state.Tick = 1
	for i := range state.Players {
		state.Players[i].Alive = true
	}
	want := slices.Clone(state.Players)
	state.Players = append([]Player{{SteamID: coach, Name: "player", Side: "CT", Known: true}}, state.Players...)
	body, err := json.Marshal(Timeline{Version: TelemetryVersion, DemoSHA256: strings.Repeat("a", 64), TargetSteamID: ExampleTarget, TickRate: 64, EndTick: 128, Snapshots: []Snapshot{state}})
	if err != nil {
		t.Fatal(err)
	}
	d, err := Decode(bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if got := d.Snapshots[0].Players; !reflect.DeepEqual(got, want) {
		t.Fatalf("players = %v, want %v", got, want)
	}
}
