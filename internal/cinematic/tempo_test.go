package cinematic

import (
	"math"
	"testing"

	"github.com/rechedev9/cliphub/internal/rhythm"
)

func TestTempoDoesNotDriftFromTheTrack(t *testing.T) {
	const hop = 256.0 / 22050
	quantize := func(seconds float64) float64 { return math.Round(seconds/hop) * hop }
	for _, bpm := range []float64{91.3, 128, 150, 170, 179} {
		period, phase := 60/bpm, 0.31
		analysis := rhythm.Analysis{DurationSeconds: 31, BeatPeriodSeconds: math.Round(quantize(period)*1000) / 1000, BeatTimesSeconds: []float64{phase}}
		for at, i := phase, 0; at < 31; at, i = at+period/2, i+1 {
			strength := 1.0
			if i%2 == 1 {
				strength = 0.6
			}
			analysis.StrongOnsets = append(analysis.StrongOnsets, rhythm.Onset{TimeSeconds: quantize(at), Strength: strength})
		}
		track := TrackFrom(analysis)
		last := len(track.BeatTimesSeconds) - 1
		if off := math.Abs(track.BeatTimesSeconds[last] - phase - float64(last)*period); off > 0.02 {
			t.Errorf("%g BPM: beat %d is %.3f s off", bpm, last, off)
		}
		if drift := math.Abs(track.BeatPeriodSeconds-period) * MaxSeconds / period; drift > 0.04 {
			t.Errorf("%g BPM drifts %.3f s in a full video", bpm, drift)
		}
	}
}

func TestTrackWithoutOnsetsKeepsItsAnalysis(t *testing.T) {
	track := TrackFrom(rhythm.Analysis{DurationSeconds: 10, BeatPeriodSeconds: 0.5, BeatTimesSeconds: []float64{0.1, 0.6}})
	if track.BeatPeriodSeconds != 0.5 || len(track.BeatTimesSeconds) != 2 {
		t.Fatalf("track = %+v", track)
	}
}

func TestTempoAboveTheRangeIsHalved(t *testing.T) {
	analysis := rhythm.Analysis{DurationSeconds: 31, BeatPeriodSeconds: 0.325, BeatTimesSeconds: []float64{0}}
	for at := 0.1; at < 31; at += 0.318 {
		analysis.StrongOnsets = append(analysis.StrongOnsets, rhythm.Onset{TimeSeconds: at, Strength: 1})
	}
	period, known := beatPeriod(TrackFrom(analysis))
	if !known || math.Abs(period-0.636) > 0.001 {
		t.Fatalf("period = %g, known = %t", period, known)
	}
}
