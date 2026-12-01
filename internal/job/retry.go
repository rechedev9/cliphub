package job

import (
	"strings"

	"github.com/rechedev9/cliphub/internal/obs"
)

type RetryTask string

const (
	RetryNone  RetryTask = ""
	RetryScan  RetryTask = "scan"
	RetryParse RetryTask = "parse"
)

type RetryPlan struct {
	OK   bool
	Next Status
	Task RetryTask
}

func PlanRetry(j Job) RetryPlan {
	if j.Status != StatusFailed || retryCannotHelp(j.FailureReason) {
		return RetryPlan{}
	}
	if analysisFailed(j) || j.KillPlan == nil {
		if j.TargetSteamID != "" {
			return RetryPlan{OK: true, Next: StatusScanned, Task: RetryParse}
		}
		return RetryPlan{OK: true, Next: StatusQueued, Task: RetryScan}
	}
	return RetryPlan{OK: true, Next: StatusParsed, Task: RetryNone}
}

func retryCannotHelp(reason string) bool {
	switch obs.ClassOf(reason) {
	case obs.ClassDemoIncompatible, obs.ClassPOVDemo, obs.ClassTruncatedDemo, obs.ClassCaptureIncompatible, obs.ClassUnplayableStart:
		return true
	}
	return strings.Contains(reason, "audio_silent:")
}

func analysisFailed(j Job) bool {
	reason := j.FailureReason
	if obs.ClassOf(reason) == obs.ClassParseTimeout {
		return true
	}
	if strings.Contains(reason, "scan roster:") || strings.Contains(reason, "parsing demo:") {
		return true
	}
	if obs.ClassOf(reason) == obs.ClassCancelled {
		return j.KillPlan == nil
	}
	if obs.ClassOf(reason) != obs.ClassInterrupted && !strings.Contains(reason, "orchestrator restarted") {
		return false
	}
	if strings.Contains(reason, "mid-recording") || strings.Contains(reason, "mid-composing") || strings.Contains(reason, "before render") || strings.Contains(reason, "guided generation") {
		return false
	}
	return strings.Contains(reason, "mid-queued") || strings.Contains(reason, "mid-scanning") || strings.Contains(reason, "mid-parsing") || strings.Contains(reason, "before queued")
}
