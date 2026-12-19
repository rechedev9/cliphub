package cinematic

import (
	"fmt"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
)

type Proposal struct {
	Rounds []RoundOption `json:"rounds"`
	Plan   Plan          `json:"plan"`
}

type RoundOption struct {
	Round int `json:"round"`
	Bajas int `json:"bajas"`
}

func (i Intensity) Valid() bool {
	return i == IntensitySoft || i == IntensityMedium || i == IntensityStrong
}

func Rounds(facts recapplan.Facts, plan killplan.Plan) []RoundOption {
	rounds := []RoundOption{}
	for _, r := range facts.Rounds {
		if bajas := roundBajas(r, plan); len(bajas) > 0 {
			rounds = append(rounds, RoundOption{Round: r.Number, Bajas: len(bajas)})
		}
	}
	return rounds
}

func BestRound(rounds []RoundOption) int {
	best := RoundOption{}
	for _, r := range rounds {
		if r.Bajas > best.Bajas {
			best = r
		}
	}
	return best.Round
}

func InputFor(facts recapplan.Facts, plan killplan.Plan, opts Options) (Input, error) {
	for _, r := range facts.Rounds {
		if r.Number != opts.Round {
			continue
		}
		round := Round{Number: r.Number, StartTick: r.StartTick, Bajas: roundBajas(r, plan)}
		if len(round.Bajas) == 0 {
			break
		}
		if r.DeathTick != nil {
			round.DeathTick = *r.DeathTick
		}
		round.OwnScore, round.RivalScore, round.ScoreKnown = score(plan.Rounds, r.Number)
		return Input{DemoSHA256: facts.DemoSHA256, Map: plan.Demo.Map, Player: plan.Target.NameInDemo, TickRate: facts.TickRate, Round: round, Options: opts}, nil
	}
	return Input{}, fmt.Errorf("round %d: %w", opts.Round, ErrNoBajas)
}

func roundBajas(r recapplan.RoundFacts, plan killplan.Plan) []Baja {
	winner := ""
	for _, result := range plan.Rounds {
		if result.Number == r.Number {
			winner = result.Winner
		}
	}
	bajas := []Baja{}
	for _, k := range r.Kills {
		if k.Killer.TeamAtKill == k.Victim.TeamAtKill {
			continue
		}
		bajas = append(bajas, Baja{Tick: k.Tick, Victim: k.Victim.NameInDemo, ClutchVs: k.ClutchVs, ClutchWon: k.ClutchVs > 0 && winner != "" && winner == k.Killer.TeamAtKill})
	}
	return bajas
}

func score(results []killplan.RoundResult, round int) (own, rival int, known bool) {
	seen := 0
	for _, r := range results {
		if r.Number > round {
			continue
		}
		if r.Winner == "" || r.TargetSide == "" {
			return 0, 0, false
		}
		seen++
		if r.Winner == r.TargetSide {
			own++
		} else {
			rival++
		}
	}
	return own, rival, seen == round
}
