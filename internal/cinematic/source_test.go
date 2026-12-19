package cinematic

import (
	"errors"
	"slices"
	"testing"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
)

func kill(tick int, killer, victim string) killplan.Kill {
	return killplan.Kill{Tick: tick, ClutchVs: 2, Killer: killplan.Player{TeamAtKill: killer}, Victim: killplan.Player{NameInDemo: "v", TeamAtKill: victim}}
}

func TestSourceReadsBajasClutchAndScore(t *testing.T) {
	plan := killplan.Plan{Rounds: []killplan.RoundResult{{Number: 1, Winner: "CT", TargetSide: "CT"}, {Number: 2, Winner: "T", TargetSide: "CT"}, {Number: 3, Winner: "T", TargetSide: "T"}}}
	facts := recapplan.Facts{TickRate: 64, Rounds: []recapplan.RoundFacts{
		{Number: 1, Kills: []killplan.Kill{kill(10, "CT", "CT")}},
		{Number: 2, Kills: []killplan.Kill{kill(100, "CT", "T"), kill(110, "CT", "T")}},
		{Number: 3, Kills: []killplan.Kill{kill(200, "T", "CT"), kill(210, "T", "CT"), kill(220, "T", "T")}},
	}}
	rounds := Rounds(facts, plan)
	if want := []RoundOption{{2, 2}, {3, 2}}; !slices.Equal(rounds, want) {
		t.Fatalf("rounds = %v, want %v without team kills", rounds, want)
	}
	if best := BestRound(rounds); best != 2 {
		t.Fatalf("best round = %d, want the first of a tie", best)
	}
	in, err := InputFor(facts, plan, Options{Round: 3})
	if err != nil {
		t.Fatal(err)
	}
	if r := in.Round; r.OwnScore != 2 || r.RivalScore != 1 || !r.ScoreKnown || !r.Bajas[0].ClutchWon {
		t.Fatalf("round = %+v", r)
	}
	lost, err := InputFor(facts, plan, Options{Round: 2})
	if err != nil || lost.Round.Bajas[0].ClutchWon {
		t.Fatalf("round = %+v, err = %v", lost.Round, err)
	}
	if _, err := InputFor(facts, plan, Options{Round: 1}); !errors.Is(err, ErrNoBajas) {
		t.Fatalf("err = %v", err)
	}
}
