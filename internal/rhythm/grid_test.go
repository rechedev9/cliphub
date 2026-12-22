package rhythm

import (
	"math"
	"testing"
)

func TestGridStaysOnTheBeatOfSyncopatedTracks(t *testing.T) {
	const rate, seconds = 22050, 31
	for _, bpm := range []float64{90, 95, 96, 128, 133.3, 150, 170, 179} {
		period := 60 / bpm
		samples := make([]float64, rate*seconds)
		hit := func(at, level float64) {
			for i, from := 0, int(at*rate); i < rate/50 && from+i < len(samples); i++ {
				samples[from+i] += level * math.Sin(float64(i)*0.2) * math.Exp(-float64(i)/120)
			}
		}
		for beat := 0; float64(beat)*period < seconds; beat++ {
			at := 0.2 + float64(beat)*period
			hit(at, 0.8)
			if beat%4 == 1 {
				hit(at+0.75*period, 0.7)
			}
			if beat%4 == 2 {
				hit(at+0.5*period, 0.7)
			}
		}
		grid := AnalyzeSamples(samples, rate, samplesConfig{MinBPM: 90, MaxBPM: 180, MaxBeats: 1024}).Grid
		if drift := math.Abs(grid.PeriodSeconds-period) * 60 / period; drift > 0.05 {
			t.Errorf("%g BPM: fitted %.2f, drifts %.3f s in 60 s", bpm, 60/grid.PeriodSeconds, drift)
		}
		if len(grid.BeatSeconds) < int(seconds/period)-2 {
			t.Errorf("%g BPM: %d beats", bpm, len(grid.BeatSeconds))
		}
	}
}

func TestGridHalvesATempoAboveTheRange(t *testing.T) {
	envelope := make([]float64, 2600)
	for i := range envelope {
		envelope[i] = math.Pow(0.5+0.5*math.Cos(2*math.Pi*float64(i)/27), 8)
	}
	grid := fitGrid(gridInput{envelope: envelope, sampleRate: 22050, hop: 256, lag: 28, maxBPM: 180, maxBeats: 1024, duration: 30})
	if want := 2 * 27 * 256.0 / 22050; math.Abs(grid.PeriodSeconds-want) > 0.001 {
		t.Fatalf("period = %g, want %g", grid.PeriodSeconds, want)
	}
}
