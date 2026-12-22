package recording

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/killplan"
)

//go:embed external_camera_runtime.js
var externalCameraRuntime string

type cameraShot struct {
	From    int                      `json:"from"`
	To      int                      `json:"to"`
	FOV     float64                  `json:"fov"`
	Samples []cinematic.CameraSample `json:"samples"`
}

func NewPasadaPlan(plan killplan.Plan, demoPath, outputDir string, stream StreamConfig, pasada cinematic.Pasada) (RecordingPlan, error) {
	if err := pasada.Validate(); err != nil {
		return RecordingPlan{}, err
	}
	stream.FPS = pasada.FPS
	stream.PortraitSafeKillfeed, stream.VictimReplay = false, false
	stream.HUDMode = HUDModeDeathnotices
	if pasada.Kind == cinematic.PasadaExternal {
		stream.HUDMode = HUDModeClean
	}
	plan.Segments = []killplan.Segment{{ID: pasada.ID(), Round: pasada.Round, TickStart: pasada.TickStart, TickEnd: pasada.TickEnd, LiveEndTick: pasada.LiveEndTick}}
	out, err := NewPlanFromKillPlan(plan, demoPath, outputDir, stream)
	if err != nil {
		return RecordingPlan{}, err
	}
	out.Segments[0].ExactWindow = true
	out.Pasada = &pasada
	return out, out.Validate()
}

func (p RecordingPlan) validatePasada() error {
	if p.Pasada == nil {
		return nil
	}
	if p.FullDemo != nil || p.Stream.VictimReplay || len(p.Segments) != 1 {
		return errors.New("a pasada records one window of its own")
	}
	if err := p.Pasada.Validate(); err != nil {
		return err
	}
	s := p.Segments[0]
	if s.ID != p.Pasada.ID() || !s.ExactWindow || s.TickStart != p.Pasada.TickStart || s.TickEnd != p.Pasada.TickEnd || p.Stream.FPS != p.Pasada.FPS {
		return fmt.Errorf("segment %s does not match its pasada", s.ID)
	}
	if p.Pasada.DemoSHA256 != p.DemoSHA256 || p.Pasada.SteamID64 != p.TargetSteamID64 || p.Pasada.TickRate != p.Tickrate {
		return errors.New("the pasada belongs to another demo or player")
	}
	return nil
}

func (p RecordingPlan) externalPasada() bool {
	return p.Pasada != nil && p.Pasada.Kind == cinematic.PasadaExternal
}

func (p RecordingPlan) specModeCommand() string {
	if p.externalPasada() {
		return "spec_mode 3"
	}
	return "spec_mode 2"
}

func (p RecordingPlan) externalObserverCheck() string {
	if !p.externalPasada() {
		return ""
	}
	return "            if (localPawn.getObserverMode() !== 3) return null;\n"
}

func (p RecordingPlan) externalRecordEndCheck() string {
	if !p.externalPasada() {
		return ""
	}
	return "                if (externalFrames === 0) {\n" +
		"                    failCapture(\"the external camera never took over the view\");\n" +
		"                    return;\n" +
		"                }\n"
}

func (p RecordingPlan) unregisterRuntime() string {
	if !p.externalPasada() {
		return "mirv.events.clientFrameStageNotify.off(id)"
	}
	return "{ mirv.events.cViewRenderSetupView.off(externalView); mirv.events.clientFrameStageNotify.off(id); }"
}

func (p RecordingPlan) externalCameraRuntime(windows []captureWindow) (string, error) {
	if !p.externalPasada() {
		return "", nil
	}
	shots := make([]cameraShot, 0, len(p.Pasada.Shots))
	for _, shot := range p.Pasada.Shots {
		shots = append(shots, cameraShot{From: shot.TickStart, To: shot.TickEnd, FOV: shot.FOV, Samples: shot.Samples})
	}
	encoded, err := json.Marshal(shots)
	if err != nil {
		return "", err
	}
	window := windows[0]
	return fmt.Sprintf("    const externalShots = %s;\n", encoded) +
		fmt.Sprintf("    const externalTickRate = %d;\n    const externalSampleTicks = %d;\n", p.Tickrate, p.Pasada.SampleTicks) +
		fmt.Sprintf("    const externalFrom = %d;\n    const externalFirst = %d;\n    const externalTo = %d;\n", max(1, window.RecordStart-p.Tickrate), window.RecordStart, window.RecordEnd) +
		externalCameraRuntime, nil
}
