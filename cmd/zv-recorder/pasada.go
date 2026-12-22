package main

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recording"
)

func pasadaPlan(path string, kp killplan.Plan, demoPath, outDir string, stream recording.StreamConfig) (recording.RecordingPlan, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return recording.RecordingPlan{}, fmt.Errorf("read pasada: %w", err)
	}
	var pasada cinematic.Pasada
	if err := json.Unmarshal(raw, &pasada); err != nil {
		return recording.RecordingPlan{}, fmt.Errorf("decode pasada: %w", err)
	}
	return recording.NewPasadaPlan(kp, demoPath, outDir, stream, pasada)
}
