package cinematic

import (
	"math"
	"math/cmplx"

	"github.com/rechedev9/cliphub/internal/rhythm"
)

const (
	tempoSearchSeconds = 0.012
	tempoStepSeconds   = 0.00002
)

var beatParts = [...]float64{1, 2, 4}

func TrackFrom(analysis rhythm.Analysis) *Track {
	track := &Track{DurationSeconds: analysis.DurationSeconds, BeatPeriodSeconds: analysis.BeatPeriodSeconds, BeatTimesSeconds: analysis.BeatTimesSeconds}
	for _, onset := range analysis.StrongOnsets {
		track.Onsets = append(track.Onsets, Onset{TimeSeconds: onset.TimeSeconds, Strength: onset.Strength})
	}
	if len(track.BeatTimesSeconds) == 0 || track.BeatPeriodSeconds <= tempoSearchSeconds || len(track.Onsets) == 0 {
		return track
	}
	best, score := track.BeatPeriodSeconds, 0.0
	steps := int(math.Round(tempoSearchSeconds / tempoStepSeconds))
	for i := -steps; i <= steps; i++ {
		period := track.BeatPeriodSeconds + float64(i)*tempoStepSeconds
		fit := 0.0
		for _, part := range beatParts {
			fit += cmplx.Abs(onsetWave(track.Onsets, period/part))
		}
		if fit > score {
			best, score = period, fit
		}
	}
	if best < 60/maxTempo {
		best *= 2
	}
	phase := beatPhase(track.Onsets, best)
	track.BeatPeriodSeconds, track.BeatTimesSeconds = best, nil
	for at := phase; at < track.DurationSeconds; at += best {
		track.BeatTimesSeconds = append(track.BeatTimesSeconds, at)
	}
	return track
}

func beatPhase(onsets []Onset, period float64) float64 {
	const steps = 256
	best, score := 0.0, math.Inf(-1)
	for i := range steps {
		phase, fit := float64(i)/steps*period, 0.0
		for _, part := range beatParts {
			fit += real(onsetWave(onsets, period/part) * cmplx.Rect(1, -2*math.Pi*phase*part/period))
		}
		if fit > score {
			best, score = phase, fit
		}
	}
	return best
}

func onsetWave(onsets []Onset, period float64) complex128 {
	sum := complex(0, 0)
	for _, onset := range onsets {
		sum += cmplx.Rect(onset.Strength, 2*math.Pi*onset.TimeSeconds/period)
	}
	return sum
}
