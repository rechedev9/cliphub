package cinematic

import "github.com/rechedev9/cliphub/internal/rhythm"

func TrackFrom(analysis rhythm.Analysis) *Track {
	track := &Track{DurationSeconds: analysis.DurationSeconds, BeatPeriodSeconds: analysis.Grid.PeriodSeconds, BeatTimesSeconds: analysis.Grid.BeatSeconds}
	for _, onset := range analysis.StrongOnsets {
		track.Onsets = append(track.Onsets, Onset{TimeSeconds: onset.TimeSeconds, Strength: onset.Strength})
	}
	return track
}
