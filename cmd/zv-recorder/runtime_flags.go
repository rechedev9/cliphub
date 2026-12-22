package main

import (
	"fmt"

	"github.com/rechedev9/cliphub/internal/recording"
)

func applyRuntimeFlags(plan *recording.RecordingPlan, gapTimescale, settleSeconds float64) error {
	if gapTimescale < 0 {
		return fmt.Errorf("--gap-timescale must be non-negative")
	}
	if settleSeconds < 0 {
		return fmt.Errorf("--settle-seconds must be non-negative")
	}
	if gapTimescale > 0 {
		plan.Runtime.PlaybackTimescale = gapTimescale
	}
	if settleSeconds > 0 {
		plan.Runtime.PlaybackSettleSeconds = settleSeconds
	}
	return nil
}
