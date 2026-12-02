package job

import (
	"testing"

	"github.com/rechedev9/cliphub/internal/killplan"
)

func TestPlanRetryRefusesARunningJobAndADemoRetryCannotFix(t *testing.T) {
	running := Job{Status: StatusParsing, FailureReason: "parse_timeout: slow"}
	if PlanRetry(running).OK {
		t.Fatal("a parsing job was retryable")
	}
	plan := &killplan.Plan{}
	for _, reason := range []string{
		"demo_incompatible: old build",
		"scan roster: parsing demo: pov_demo: client demo",
		"truncated_demo: cut short",
		"capture_incompatible: HLAE",
		"unplayable_start: tick 0",
		"render failed: audio_silent: game audio is silent",
	} {
		if PlanRetry(Job{Status: StatusFailed, FailureReason: reason, KillPlan: plan}).OK {
			t.Fatalf("retry accepted %q", reason)
		}
	}
}

func TestPlanRetryReanalysesASavedDemoAndRestoresACaptureFailure(t *testing.T) {
	scan := PlanRetry(Job{Status: StatusFailed, FailureReason: "interrupted: the orchestrator restarted mid-scanning"})
	if !scan.OK || scan.Task != RetryScan || scan.Next != StatusQueued {
		t.Fatalf("scan retry = %+v", scan)
	}
	parse := PlanRetry(Job{Status: StatusFailed, FailureReason: "parse_timeout: deadline", TargetSteamID: "76561198000000000"})
	if !parse.OK || parse.Task != RetryParse || parse.Next != StatusScanned {
		t.Fatalf("parse retry = %+v", parse)
	}
	plan := &killplan.Plan{}
	capture := PlanRetry(Job{Status: StatusFailed, FailureReason: "steam_not_running: Steam", TargetSteamID: "76561198000000000", KillPlan: plan})
	if !capture.OK || capture.Task != RetryNone || capture.Next != StatusParsed {
		t.Fatalf("capture retry = %+v, want parsed with no task", capture)
	}
	cancelled := PlanRetry(Job{Status: StatusFailed, FailureReason: "cancelled: the user cancelled work that had stopped making progress", KillPlan: plan})
	if cancelled.Task != RetryNone || cancelled.Next != StatusParsed {
		t.Fatalf("cancelled after analysis = %+v", cancelled)
	}
}
