package customhud

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

const rosterRate = 64

type rosterState struct {
	tick, round  int
	phase        string
	dead, absent []string
	died         []string
}

func rosterCards(t *testing.T, ids []string, endTick int, states []rosterState) map[int][]string {
	t.Helper()
	deaths := map[string]int{}
	var snapshots []Snapshot
	for _, state := range states {
		s := Snapshot{Tick: state.tick, Round: state.round, Phase: state.phase, TimeRemaining: -1}
		for _, id := range state.died {
			deaths[id]++
		}
		for _, id := range ids {
			p := Player{SteamID: id, Name: "player", Side: "CT", Known: true, Alive: true, Deaths: deaths[id]}
			p.Alive = !slices.Contains(state.dead, id)
			if slices.Contains(state.absent, id) {
				p = Player{SteamID: id, Name: "player", Side: "CT", Inactive: true}
			}
			s.Players = append(s.Players, p)
		}
		snapshots = append(snapshots, s)
	}
	body, err := json.Marshal(Timeline{Version: TelemetryVersion, DemoSHA256: strings.Repeat("a", 64), TargetSteamID: ExampleTarget, TickRate: rosterRate, EndTick: endTick, Snapshots: snapshots})
	if err != nil {
		t.Fatal(err)
	}
	d, err := Decode(bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	cards := map[int][]string{}
	for _, s := range d.Snapshots {
		cards[s.Tick] = []string{}
		for _, p := range s.Players {
			cards[s.Tick] = append(cards[s.Tick], p.SteamID)
		}
	}
	return cards
}

func TestRosterIsDecidedForEachRound(t *testing.T) {
	const other = "76561199000000002"
	both, alone := []string{ExampleTarget, other}, []string{ExampleTarget}
	gone := []string{other}
	for _, tc := range []struct {
		name    string
		endTick int
		states  []rosterState
		want    map[int][]string
	}{
		{"a coach whose death arrives after the round goes live", 600, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 204, round: 1, phase: "live", dead: gone},
		}, map[int][]string{100: alone, 200: alone, 204: alone}},
		{"a player killed in the first moment of his only round", 600, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 204, round: 1, phase: "live", dead: gone, died: gone},
		}, map[int][]string{100: both, 200: both, 204: both}},
		{"a substitute who coaches the next round", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 1, phase: "ended"},
			{tick: 500, round: 2, phase: "freeze"},
			{tick: 600, round: 2, phase: "live", dead: gone},
			{tick: 800, round: 2, phase: "ended", dead: gone},
			{tick: 850, round: 3, phase: "freeze"},
		}, map[int][]string{100: both, 200: both, 400: both, 500: alone, 600: alone, 800: alone, 850: both}},
		{"a player who disconnects in the first moment without dying", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 2, phase: "freeze"},
			{tick: 500, round: 2, phase: "live"},
			{tick: 504, round: 2, phase: "live", absent: gone},
		}, map[int][]string{100: both, 200: both, 400: both, 500: both, 504: both}},
		{"a player who reconnects dead", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 2, phase: "freeze", absent: gone},
			{tick: 500, round: 2, phase: "live", absent: gone},
			{tick: 600, round: 2, phase: "live", dead: gone},
		}, map[int][]string{100: both, 200: both, 400: both, 500: both, 600: both}},
		{"a player who drops in freeze time and reconnects dead", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 2, phase: "freeze"},
			{tick: 450, round: 2, phase: "freeze", absent: gone},
			{tick: 500, round: 2, phase: "live", absent: gone},
			{tick: 600, round: 2, phase: "live", dead: gone},
		}, map[int][]string{400: both, 450: both, 500: both, 600: both}},
		{"a player who drops in the first moment and reconnects dead", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 2, phase: "freeze"},
			{tick: 500, round: 2, phase: "live"},
			{tick: 504, round: 2, phase: "live", absent: gone},
			{tick: 600, round: 2, phase: "live", dead: gone},
		}, map[int][]string{400: both, 500: both, 504: both, 600: both}},
		{"a coach who leaves the server after the round goes live", 900, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 400, round: 2, phase: "freeze"},
			{tick: 500, round: 2, phase: "live", dead: gone},
			{tick: 600, round: 2, phase: "live", absent: gone},
		}, map[int][]string{400: alone, 500: alone, 600: alone}},
		{"the player of the video, dead without a counted death", 600, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live", dead: alone},
		}, map[int][]string{100: both, 200: both}},
		{"a demo cut as the last round goes live", 410, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
			{tick: 200, round: 1, phase: "live"},
			{tick: 300, round: 2, phase: "freeze"},
			{tick: 400, round: 2, phase: "live"},
			{tick: 404, round: 2, phase: "live", dead: gone},
		}, map[int][]string{300: both, 400: both, 404: both}},
		{"a demo cut in freeze time", 200, []rosterState{
			{tick: 100, round: 1, phase: "freeze"},
		}, map[int][]string{100: both}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := rosterCards(t, both, tc.endTick, tc.states)
			for tick, want := range tc.want {
				if !slices.Equal(got[tick], want) {
					t.Errorf("cards at %d = %v, want %v", tick, got[tick], want)
				}
			}
		})
	}
}
