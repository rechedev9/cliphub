package rhythm

import "math"

const (
	gridFirstSpan      = 4
	gridTempoTolerance = 1.01
)

type Grid struct {
	PeriodSeconds float64
	BeatSeconds   []float64
}

type gridInput struct {
	envelope   []float64
	sampleRate int
	hop        int
	lag        int
	maxBPM     float64
	maxBeats   int
	duration   float64
}

func fitGrid(in gridInput) Grid {
	if in.lag <= 0 {
		return Grid{}
	}
	lag := float64(in.lag)
	radius := gridFirstSpan + 1
	for span := gridFirstSpan; float64(span)*lag+float64(radius) < float64(len(in.envelope))*0.6; span *= 2 {
		lag = peakLag(in.envelope, int(math.Round(float64(span)*lag)), radius) / float64(span)
		radius = 2
	}
	period := lag * float64(in.hop) / float64(in.sampleRate)
	if 60/period > in.maxBPM*gridTempoTolerance {
		period *= 2
	}
	phase := bestPhase(in.envelope, in.sampleRate, in.hop, period)
	return Grid{PeriodSeconds: period, BeatSeconds: beatTimes(phase, period, in.duration, in.maxBeats)}
}

func peakLag(envelope []float64, center, radius int) float64 {
	best, score := center, math.Inf(-1)
	for lag := max(1, center-radius); lag <= center+radius; lag++ {
		if value := correlation(envelope, lag); value > score {
			best, score = lag, value
		}
	}
	before, after := correlation(envelope, best-1), correlation(envelope, best+1)
	curve := before - 2*score + after
	if curve >= 0 {
		return float64(best)
	}
	return float64(best) + min(0.5, max(-0.5, (before-after)/(2*curve)))
}

func correlation(envelope []float64, lag int) float64 {
	sum := 0.0
	for i := lag; i < len(envelope); i++ {
		sum += envelope[i] * envelope[i-lag]
	}
	return sum / float64(len(envelope)-lag)
}
