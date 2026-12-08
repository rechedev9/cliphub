package obs

import "strings"

// Stable, queryable error classes. Stage/task names stay on Event.Task;
// Class is the code an operator selects without reading Message.
const (
	ClassMissingPlate           = "missing_plate"
	ClassCaptureFlake           = "capture_flake"
	ClassDemoIncompatible       = "demo_incompatible"
	ClassPOVDemo                = "pov_demo"
	ClassTruncatedDemo          = "truncated_demo"
	ClassUnplayableStart        = "unplayable_start"
	ClassRecordingNotReusable   = "recording_not_reusable"
	ClassInterrupted            = "interrupted"
	ClassTargetNotFound         = "target_not_found"
	ClassCaptureIncompatible    = "capture_incompatible"
	ClassCapturePictureInvalid  = "capture_picture_invalid"
	ClassWorkerJobUnavailable   = "worker_job_unavailable"
	ClassHolderJobUnavailable   = "holder_job_unavailable"
	ClassCancelled              = "cancelled"
	ClassParseTimeout           = "parse_timeout"
	ClassCaptureStalled         = "capture_stalled"
	ClassSteamNotRunning        = "steam_not_running"
	ClassCS2Running             = "cs2_running"
	PrefixCancelled             = "cancelled:"
	PrefixCaptureIncompatible   = "capture_incompatible:"
	PrefixCapturePictureInvalid = "capture_picture_invalid:"
	PrefixParseTimeout          = "parse_timeout:"
	PrefixCaptureStalled        = "capture_stalled:"
	PrefixSteamNotRunning       = "steam_not_running:"
	PrefixCS2Running            = "cs2_running:"
	prefixDemoIncompatible      = "demo_incompatible:"
	prefixPOVDemo               = "pov_demo:"
	prefixTruncatedDemo         = "truncated_demo:"
	prefixUnplayableStart       = "unplayable_start:"
	prefixRecordingNotReusable  = "recording_not_reusable:"
	prefixInterrupted           = "interrupted:"
	phrasePlateMissing          = "plate is missing"
	phraseObserverTarget        = "observer target"
	phraseDriftedFrom           = "drifted from"
	phraseDoesNotMatch          = "does not match"
	phraseTargetNotFound        = "not found in demo"
	phraseOrchestratorRestarted = "orchestrator restarted"
	phraseCS2Running            = "cs2.exe is already running"
	PhraseHLAEHook              = "AfxHookSource2"
)

// ClassOf maps a failure message onto a stable class. Unknown text returns
// empty so callers can fall back to an existing task type rather than invent
// a parallel taxonomy.
func ClassOf(message string) string {
	switch {
	// Parser failures reach the job wrapped by each caller ("scan roster:
	// parsing demo: demo_incompatible: ..."), so the marker may follow a
	// wrap separator instead of opening the message.
	case strings.HasPrefix(message, prefixDemoIncompatible) || strings.Contains(message, ": "+prefixDemoIncompatible):
		return ClassDemoIncompatible
	case strings.HasPrefix(message, prefixPOVDemo) || strings.Contains(message, ": "+prefixPOVDemo):
		return ClassPOVDemo
	case strings.HasPrefix(message, prefixTruncatedDemo) || strings.Contains(message, ": "+prefixTruncatedDemo):
		return ClassTruncatedDemo
	case strings.HasPrefix(message, prefixUnplayableStart):
		return ClassUnplayableStart
	case strings.HasPrefix(message, prefixRecordingNotReusable):
		return ClassRecordingNotReusable
	case strings.HasPrefix(message, PrefixCancelled):
		return ClassCancelled
	case strings.HasPrefix(message, prefixInterrupted) || strings.Contains(message, phraseOrchestratorRestarted):
		return ClassInterrupted
	// The recorder names the HLAE hook module when a CS2 update breaks it.
	case strings.HasPrefix(message, PrefixCaptureIncompatible) || strings.Contains(message, PhraseHLAEHook):
		return ClassCaptureIncompatible
	case strings.HasPrefix(message, PrefixCaptureStalled) || strings.Contains(message, ": "+PrefixCaptureStalled):
		return ClassCaptureStalled
	case strings.HasPrefix(message, PrefixSteamNotRunning) || strings.Contains(message, ": "+PrefixSteamNotRunning):
		return ClassSteamNotRunning
	case strings.HasPrefix(message, PrefixCS2Running) || strings.Contains(message, ": "+PrefixCS2Running) || strings.Contains(message, phraseCS2Running):
		return ClassCS2Running
	case strings.HasPrefix(message, PrefixCapturePictureInvalid) || strings.Contains(message, ": "+PrefixCapturePictureInvalid):
		return ClassCapturePictureInvalid
	case strings.HasPrefix(message, PrefixParseTimeout):
		return ClassParseTimeout
	case strings.Contains(message, phrasePlateMissing):
		return ClassMissingPlate
	case isCaptureFlake(message):
		return ClassCaptureFlake
	case strings.Contains(message, phraseTargetNotFound):
		return ClassTargetNotFound
	default:
		return ""
	}
}

func isCaptureFlake(message string) bool {
	if !strings.Contains(message, phraseObserverTarget) {
		return false
	}
	return strings.Contains(message, phraseDriftedFrom) || strings.Contains(message, phraseDoesNotMatch)
}
