package recording

import (
	"encoding/json"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/killplan"
)

func externalShot(camera cinematic.Camera, from, to int, x float64) cinematic.Shot {
	shot := cinematic.Shot{Camera: camera, TickStart: from, TickEnd: to, FOV: 55}
	for tick := from; tick < to+2; tick += 2 {
		shot.Samples = append(shot.Samples, cinematic.CameraSample{x + float64(tick), 10, 20, 5, 170 + float64(tick-from)})
	}
	return shot
}

func pasadaPlan(t *testing.T, kind cinematic.PasadaKind) RecordingPlan {
	t.Helper()
	base := captureLabPlan()
	pasada := cinematic.Pasada{
		Version: cinematic.PasadaVersion, Kind: kind, DemoSHA256: base.DemoSHA256, SteamID64: base.TargetSteamID64, Round: 5, TickRate: 64,
		TickStart: 1000, TickEnd: 1200, LiveEndTick: 1150, FPS: 120,
	}
	if kind == cinematic.PasadaExternal {
		pasada.SampleTicks = 2
		pasada.Shots = []cinematic.Shot{externalShot(cinematic.CameraFrontal, 1000, 1060, 0), externalShot(cinematic.CameraHombro, 1100, 1200, 5000)}
	}
	kills := killplan.NewPlan()
	kills.Demo = killplan.Demo{SHA256: base.DemoSHA256, Tickrate: 64, DurationTicks: 6000}
	kills.Target = killplan.Target{SteamID64: base.TargetSteamID64}
	plan, err := NewPasadaPlan(kills, "demo.dem", "out", DefaultStreamConfig(), pasada)
	if err != nil {
		t.Fatal(err)
	}
	return plan
}

type simulatedView struct {
	Tick float64 `json:"tick"`
	View *struct{ X, RY, FOV float64 }
}

func simulatePasada(t *testing.T, plan RecordingPlan, scenario map[string]any) (views []simulatedView, output string) {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is required for the exact-script Capture Lab integration")
	}
	script, err := GenerateHLAEJavaScriptWithAttestation(plan, "token")
	if err != nil {
		t.Fatal(err)
	}
	scenario["schema_version"], scenario["name"], scenario["target_steamid"] = 1, t.Name(), plan.TargetSteamID64
	scenario["demo_end_tick"], scenario["max_frames"], scenario["frames_per_tick"] = 6000, 20000, 2
	raw, err := json.Marshal(scenario)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	scriptPath, scenarioPath := filepath.Join(dir, "recording.js"), filepath.Join(dir, "scenario.json")
	if err := os.WriteFile(scriptPath, []byte(script), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(scenarioPath, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(node, filepath.Join("..", "..", "scripts", "capturelab", "run.mjs"), "--script", scriptPath, "--scenario", scenarioPath).CombinedOutput()
	if err != nil {
		t.Fatalf("simulator: %v\n%s", err, out)
	}
	var summary struct {
		Views []simulatedView `json:"views"`
	}
	if err := json.Unmarshal(out, &summary); err != nil {
		t.Fatal(err)
	}
	return summary.Views, string(out)
}

func TestExternalPasadaMovesTheCameraBetweenTicks(t *testing.T) {
	plan := pasadaPlan(t, cinematic.PasadaExternal)
	views, _ := simulatePasada(t, plan, map[string]any{"observer_mode": 3, "expect": map[string]any{
		"outcome": "verified", "recorded_segments": []string{"cinematic-r05-external"}, "must_exec": []string{"spec_mode 3", "cl_draw_only_deathnotices 1", "cl_drawhud_force_deathnotices -1", "mirv_streams record fps 120"}, "must_not_exec": []string{"spec_mode 2", "cl_drawhud 0"},
	}})
	if len(views) < 390 {
		t.Fatalf("%d views recorded, want two per tick", len(views))
	}
	for _, v := range views {
		if v.Tick >= 1061 && v.Tick < 1099 {
			if v.View != nil {
				t.Fatalf("the camera moves at tick %g, in a stretch the POV covers", v.Tick)
			}
			continue
		}
		if v.Tick <= 1001 || v.Tick >= 1059 && v.Tick < 1102 || v.Tick >= 1199 {
			continue
		}
		wantX, wantYaw := v.Tick, 170+v.Tick-1000
		if v.Tick >= 1100 {
			wantX, wantYaw = v.Tick+5000, 170+v.Tick-1100
		}
		if v.View == nil || math.Abs(v.View.X-wantX) > 0.51 || math.Abs(math.Remainder(v.View.RY-wantYaw, 360)) > 0.51 || math.Abs(v.View.RY) > 180 || v.View.FOV != 55 {
			t.Fatalf("view at tick %g = %+v, want x %g yaw %g", v.Tick, v.View, wantX, wantYaw)
		}
	}
	for i := 1; i < len(views); i++ {
		if a, b := views[i-1], views[i]; a.View != nil && b.View != nil && b.Tick > 1001 && b.Tick < 1059 && math.Abs(b.View.X-a.View.X-0.5) > 0.01 {
			t.Fatalf("the camera steps %g units between two frames at tick %g", b.View.X-a.View.X, b.Tick)
		}
	}
}

func TestExternalPasadaFailsWhenTheCameraIsNotOutside(t *testing.T) {
	plan := pasadaPlan(t, cinematic.PasadaExternal)
	for name, tc := range map[string]struct {
		scenario map[string]any
		reason   string
	}{
		"view hook never fires": {map[string]any{"observer_mode": 3, "view_hook": false}, "never took over"},
		"still in the eyes":     {map[string]any{"observer_mode": 2}, "does not match"},
	} {
		t.Run(name, func(t *testing.T) {
			tc.scenario["expect"] = map[string]any{"outcome": "failed", "failure_contains": tc.reason}
			simulatePasada(t, plan, tc.scenario)
		})
	}
}

func TestPOVPasadaKeepsRecordingPastTheDeath(t *testing.T) {
	plan := pasadaPlan(t, cinematic.PasadaPOV)
	simulatePasada(t, plan, map[string]any{
		"observer_overrides": []map[string]any{{"from_tick": 1151, "to_tick": 1200, "observed_steamid": nil}},
		"expect":             map[string]any{"outcome": "verified", "recorded_segments": []string{"cinematic-r05-pov"}, "must_exec": []string{"cl_draw_only_deathnotices 1", "spec_mode 2"}},
	})
}

func TestPasadaPlanRefusesAnotherDemoAndChangesTheFingerprint(t *testing.T) {
	plan := pasadaPlan(t, cinematic.PasadaExternal)
	before, err := CaptureInputFingerprint(plan)
	if err != nil {
		t.Fatal(err)
	}
	moved := *plan.Pasada
	moved.Shots = append([]cinematic.Shot{}, moved.Shots...)
	moved.Shots[0] = externalShot(cinematic.CameraFrontal, 1000, 1060, 1)
	plan.Pasada = &moved
	after, err := CaptureInputFingerprint(plan)
	if err != nil || after == before {
		t.Fatalf("a moved camera keeps the fingerprint, err = %v", err)
	}
	moved.DemoSHA256 = strings.Repeat("b", 64)
	if err := plan.Validate(); err == nil {
		t.Fatal("a pasada of another demo is valid")
	}
	moved.DemoSHA256 = plan.DemoSHA256
	moved.Shots[1].TickStart = 1050
	if err := plan.Validate(); err == nil {
		t.Fatal("overlapping shots are valid")
	}
}
