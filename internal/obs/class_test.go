package obs

import "testing"

// The reason below is the one the 2026-09-23 incident recorded when a CS2
// update broke HLAE.
func TestClassOfCaptureIncompatible(t *testing.T) {
	const incident = `HLAE hook crashed with a native error dialog ("Error - AfxHookSource2")`
	cases := []struct {
		name    string
		message string
		want    string
	}{
		{name: "incident text", message: incident, want: ClassCaptureIncompatible},
		{
			name:    "wrapped by the record worker",
			message: `C:\Studio\zv-recorder.exe failed: exit status 6: ` + incident + `; the installed HLAE/AfxHookSource2 build is likely incompatible`,
			want:    ClassCaptureIncompatible,
		},
		{
			name:    "a stalled job the user cancelled",
			message: "cancelled: the user cancelled work that had stopped making progress",
			want:    ClassCancelled,
		},
		{
			name:    "restart reason still wins",
			message: "interrupted: orchestrator restarted during recording",
			want:    ClassInterrupted,
		},
		{
			name:    "other capture failures keep their class",
			message: "observer target 5 drifted from 3",
			want:    ClassCaptureFlake,
		},
		{name: "unrelated failure", message: "ffmpeg exited with status 1", want: ""},
		{
			name:    "POV demo wrapped by the scan worker",
			message: "scan roster: parsing demo: pov_demo: the demo was recorded by a player's client, not by GOTV",
			want:    ClassPOVDemo,
		},
		{
			name:    "the record worker's exit 6 reason",
			message: "capture_incompatible: HLAE no longer matches the installed CS2 build",
			want:    ClassCaptureIncompatible,
		},
		{
			name:    "a scan that ran out of time on every attempt",
			message: "parse_timeout: scan roster: parsing demo: context deadline exceeded",
			want:    ClassParseTimeout,
		},
		{
			name:    "truncated demo wrapped by the scan worker",
			message: "scan roster: parsing demo: truncated_demo: the demo file is incomplete: the demo stream ends before the first round",
			want:    ClassTruncatedDemo,
		},
		{
			name:    "capture stalled",
			message: "capture_stalled: cs2.exe kept running but made no capture progress for 5m0s",
			want:    ClassCaptureStalled,
		},
		{
			name:    "capture stalled wrapped",
			message: "recorder failed: capture_stalled: cs2.exe kept running",
			want:    ClassCaptureStalled,
		},
		{
			name:    "steam not running",
			message: "steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)",
			want:    ClassSteamNotRunning,
		},
		{
			name:    "steam not running wrapped",
			message: "zv-recorder.exe failed: exit status 1: error: steam_not_running: CS2 showed Launcher Error",
			want:    ClassSteamNotRunning,
		},
		{
			name:    "cs2 already running",
			message: "recorder failed: cs2.exe is already running; close it before recording",
			want:    ClassCS2Running,
		},
		{
			name:    "cs2 running prefix",
			message: "cs2_running: close cs2.exe before recording",
			want:    ClassCS2Running,
		},
		{
			name:    "invalid picture captured by recorder",
			message: "capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry",
			want:    ClassCapturePictureInvalid,
>>>>>>> feat/m1-capture-reliability
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ClassOf(tc.message); got != tc.want {
				t.Fatalf("ClassOf(%q) = %q, want %q", tc.message, got, tc.want)
			}
		})
	}
}
