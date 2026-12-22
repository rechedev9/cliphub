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
		bajas := roundBajas(facts, r, plan)
		if len(newRound(r, bajas).filmable(bajas)) > 0 {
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
		round := newRound(r, roundBajas(facts, r, plan))
		if len(round.filmable(round.Bajas)) == 0 {
			break
		}
		round.OwnScore, round.RivalScore, round.ScoreKnown = score(plan.Rounds, r.Number)
		return Input{DemoSHA256: facts.DemoSHA256, Map: plan.Demo.Map, Player: plan.Target.NameInDemo, TickRate: facts.TickRate, DemoTicks: plan.Demo.DurationTicks, Round: round, Options: opts}, nil
	}
	return Input{}, fmt.Errorf("round %d: %w", opts.Round, ErrNoBajas)
}

func newRound(r recapplan.RoundFacts, bajas []Baja) Round {
	round := Round{Number: r.Number, StartTick: r.StartTick, EndTick: r.NextStartTick, Bajas: bajas}
	if r.DeathTick != nil {
		round.DeathTick = *r.DeathTick
	}
	return round
}

func roundAt(facts recapplan.Facts, tick int) int {
	number, start := 0, -1
	for _, r := range facts.Rounds {
		if r.StartTick <= tick && r.StartTick > start {
			number, start = r.Number, r.StartTick
		}
	}
	return number
}

func roundBajas(facts recapplan.Facts, r recapplan.RoundFacts, plan killplan.Plan) []Baja {
	winner := ""
	for _, result := range plan.Rounds {
		if result.Number == r.Number {
			winner = result.Winner
		}
	}
	bajas := []Baja{}
	for _, filed := range facts.Rounds {
		for _, k := range filed.Kills {
			if k.Killer.TeamAtKill == k.Victim.TeamAtKill || roundAt(facts, k.Tick) != r.Number {
				continue
			}
			bajas = append(bajas, Baja{Tick: k.Tick, Victim: k.Victim.NameInDemo, ClutchVs: k.ClutchVs, ClutchWon: k.ClutchVs > 0 && winner != "" && winner == k.Killer.TeamAtKill})
		}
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
