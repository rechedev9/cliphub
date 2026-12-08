package workers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/rules"
)

// observedRecorderError is the real multi-line recorder failure seen when CS2
// cannot replay a demo recorded on an older build.
const observedRecorderError = `C:\...\zv-recorder.exe failed: exit status 1: 2026/07/19 13:44:07 windowed capture: patched c:\program files (x86)\steam\userdata\50084006\730\local\cfg\cs2_video.txt (fullscreen/borderless off for this run)
error: cs2 demo playback failed with NETWORK_DISCONNECT_MESSAGE_PARSE_ERROR; check console log "..."`

// steamExitRecorderError is a CS2 that quit after SteamAPI_Init failed, as the
// recorder reports it with the console tail.
const steamExitRecorderError = `zv-recorder.exe failed: exit status 1: cs2 console: SteamAPI_Init failed. Cannot create IPC pipe to Steam client process. Steam is probably not running.
cs2 exit: cs2.exe exit code 0x00000064 after 20.1s; no Windows crash report
error: capture POV verification failed: CS2 exited without the completed POV verification marker (cs2.exe exit code 0x00000064 after 20.1s; no Windows crash report); check CS2 console log "..."`

// launcherDialogRecorderError is the recorder closing CS2's "Launcher Error" dialog
// after the Steamworks SDK could not reach the signed-in Steam client.
const launcherDialogRecorderError = `zv-recorder.exe failed: exit status 1: error: steam_not_running: CS2 showed "Launcher Error" before starting the demo: FATAL ERROR: Failed to initialize the Steamworks SDK. ConnectToGlobalUser failed.`

func TestRecordFailureReason(t *testing.T) {
	segment := recording.RecordingArtifact{SegmentID: "seg-001", Role: "segment", Type: "video", Path: "segments/seg-001.mp4"}
	requested16 := make([]string, 16)
	for i := range requested16 {
		requested16[i] = "seg"
	}

	cases := []struct {
		name      string
		err       error
		result    recording.RecordingResult
		requested []string
		want      string
	}{
		{
			name:      "incompatible demo with captured segments",
			err:       errors.New(observedRecorderError),
			result:    recording.RecordingResult{Artifacts: []recording.RecordingArtifact{segment}},
			requested: requested16,
			want:      "demo_incompatible: cs2 cannot replay this demo (it was recorded on an older cs2 build); captured 1/16 segments before the failure",
		},
		{
			name:      "incompatible demo with no captured segments",
			err:       errors.New(observedRecorderError),
			result:    recording.RecordingResult{},
			requested: requested16,
			want:      "demo_incompatible: cs2 cannot replay this demo (it was recorded on an older cs2 build)",
		},
		{
			name:      "unplayable start prefix wins over last error line",
			err:       errors.New("zv-recorder.exe failed: exit status 8: error: unplayable_start: CS2 crashed rewinding playdemo to tick 0; check CS2 console log \"c:\\\\game\\\\csgo\\\\console.log\""),
			requested: []string{"seg-001"},
			want:      "unplayable_start: CS2 crashed rewinding playdemo to tick 0",
		},
		{
			name:      "playback-ended demo is incompatible and not retryable",
			err:       errors.New("zv-recorder.exe failed: exit status 1: error: capture POV verification failed: demo playback ended before every protected segment completed; check CS2 console log \"c:\\\\game\\\\csgo\\\\console.log\""),
			requested: []string{"seg-001"},
			want:      "demo_incompatible: cs2 cannot replay this demo to the end (playback stops before every protected segment completes)",
		},
		{
			name:      "stalled capture keeps the recorder's capture_stalled line",
			err:       errors.New("zv-recorder.exe failed: exit status 1: cs2 console: map loaded\ncs2 stall: no activity for 300s\nerror: capture_stalled: cs2.exe kept running but made no capture progress for 5m0s"),
			requested: []string{"seg-001"},
			want:      "capture_stalled: cs2.exe kept running but made no capture progress for 5m0s",
		},
		{
			name:      "invalid picture keeps the recorder's capture_picture_invalid line",
			err:       errors.New("zv-recorder.exe failed: exit status 1: error: capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry"),
			requested: []string{"seg-001", "seg-002"},
			want:      "capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry",
		},
		{
			name:      "steam not running outranks the missing attestation",
			err:       errors.New(steamExitRecorderError),
			requested: []string{"seg-001"},
			want:      "steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)",
		},
		{
			name:      "steam not running seen only in the structured result",
			err:       errors.New("exit status 1"),
			result:    recording.RecordingResult{Error: "SteamAPI_Init failed. Cannot create IPC pipe to Steam client process. Steam is probably not running."},
			requested: []string{"seg-001"},
			want:      "steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)",
		},
		{
			name:      "the recorder's Steamworks launcher dialog is a missing Steam",
			err:       errors.New(launcherDialogRecorderError),
			requested: []string{"seg-001"},
			want:      "steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)",
		},
		{
			name:      "recorder exit 6 is a CS2 update that broke HLAE",
			err:       fmt.Errorf("zv-recorder.exe failed: %w: error: something odd", exitCodeError(6)),
			requested: []string{"seg-001"},
			want:      "capture_incompatible: HLAE no longer matches the installed CS2 build",
		},
		{
			name:      "the HLAE hook dialog text without its exit code",
			err:       errors.New(`zv-recorder.exe failed: exit status 1: error: HLAE hook crashed with a native error dialog ("Error - AfxHookSource2") instead of capturing`),
			requested: []string{"seg-001"},
			want:      "capture_incompatible: HLAE no longer matches the installed CS2 build",
		},
		{
			name:      "generic failure uses last error line",
			err:       errors.New("zv-recorder.exe failed: exit status 1: some noise\nerror: first problem\nmore noise\nerror: hlae launch failed"),
			requested: []string{"seg-001"},
			want:      "recorder failed: hlae launch failed",
		},
		{
			name:      "no marker and no error line passes through unchanged",
			err:       errors.New("zv-recorder.exe failed: exit status 1: unexpected log noise only"),
			requested: []string{"seg-001"},
			want:      "zv-recorder.exe failed: exit status 1: unexpected log noise only",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := recordFailureReason(tc.err, tc.result, tc.requested); got != tc.want {
				t.Fatalf("recordFailureReason() = %q, want %q", got, tc.want)
			}
		})
	}
}

type exitCodeError int

func (e exitCodeError) Error() string { return fmt.Sprintf("exit status %d", int(e)) }

func (e exitCodeError) ExitCode() int { return int(e) }

func TestNewRecordFailureUnwrapsOriginal(t *testing.T) {
	orig := errors.New(observedRecorderError)
	failure := newRecordFailure(orig, recording.RecordingResult{}, []string{"seg-001"})

	if got := failure.Error(); !strings.HasPrefix(got, demoIncompatiblePrefix) {
		t.Fatalf("Error() = %q, want prefix %q", got, demoIncompatiblePrefix)
	}
	if !errors.Is(failure, orig) {
		t.Fatalf("errors.Is(failure, orig) = false, want the original error reachable via Unwrap")
	}
}

func TestRecordWorkerFailsWithConciseIncompatibleReason(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	id := uuid.New()
	plan := minimalKillPlan()
	repo.jobs[id] = &job.Job{
		ID:       id,
		Status:   job.StatusParsed,
		DemoPath: "demos/test.dem",
		Rules:    rules.Default(),
		KillPlan: &plan,
	}
	_ = store.Put("demos/test.dem", bytes.NewReader([]byte("demo")))

	runner := &fakeRunner{fn: func(_ context.Context, _ string, args ...string) ([]byte, error) {
		outDir := argValue(args, "--out")
		scriptPath := filepath.Join(outDir, "recording.js")
		segmentPath := filepath.Join(outDir, "segments", "seg-001.mp4")
		if err := os.MkdirAll(filepath.Dir(segmentPath), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(scriptPath, []byte("script"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(segmentPath, []byte("clip"), 0o644); err != nil {
			t.Fatal(err)
		}
		result := recordingResultWithSegment(scriptPath, segmentPath)
		if err := writeJSONFile(filepath.Join(outDir, "recording-result.json"), result); err != nil {
			t.Fatal(err)
		}
		return []byte(observedRecorderError), errors.New(observedRecorderError)
	}}
	w := NewRecordWorker(repo, store, RecordWorkerConfig{
		WorkDir:      t.TempDir(),
		RecorderPath: "zv-recorder",
		HLAEPath:     "HLAE.exe",
		CS2Path:      "cs2.exe",
	})
	w.runner = runner

	err := w.HandleRecordDemo(context.Background(), recordTask(t, id))
	if err == nil {
		t.Fatal("HandleRecordDemo error = nil, want failure")
	}

	got := repo.jobs[id]
	if got.Status != job.StatusFailed {
		t.Fatalf("Status = %s, want failed", got.Status)
	}
	if !strings.HasPrefix(got.FailureReason, demoIncompatiblePrefix) {
		t.Fatalf("FailureReason = %q, want prefix %q", got.FailureReason, demoIncompatiblePrefix)
	}
}

func TestRetryableCaptureCrash(t *testing.T) {
	tests := []struct {
		name   string
		runErr error
		result recording.RecordingResult
		want   bool
	}{
		{
			name:   "native CS2 exit is transient",
			runErr: errors.New("recorder failed: capture POV verification failed: " + missingCaptureAttestationMarker),
			want:   true,
		},
		{
			name:   "structured result carries native exit",
			runErr: errors.New("exit status 1"),
			result: recording.RecordingResult{Error: missingCaptureAttestationMarker},
			want:   true,
		},
		{
			name:   "observer drift is deterministic",
			runErr: errors.New("observer target drifted during seg-001"),
		},
		{
			name:   "incompatible demo is deterministic",
			runErr: errors.New(networkDisconnectMarker),
		},
		{
			name:   "unplayable start is deterministic",
			runErr: errors.New(unplayableStartPrefix + " " + missingCaptureAttestationMarker),
		},
		{
			name:   "steam not running is not a crash a relaunch can fix",
			runErr: errors.New(steamExitRecorderError),
		},
		{
			name:   "steam not running in the structured result",
			runErr: errors.New("exit status 1"),
			result: recording.RecordingResult{Error: missingCaptureAttestationMarker + "\ncs2 console: " + steamNotRunningMarker},
		},
		{
			name:   "steam launcher dialog is not relaunched",
			runErr: errors.New(launcherDialogRecorderError + "\n" + missingCaptureAttestationMarker),
		},
		{
			name:   "stalled capture is not relaunched",
			runErr: errors.New("error: " + captureStalledPrefix + " cs2.exe kept running but made no capture progress for 5m0s\n" + missingCaptureAttestationMarker),
		},
		{
			name: "success is not retried",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := retryableCaptureCrash(tt.runErr, tt.result); got != tt.want {
				t.Fatalf("retryableCaptureCrash() = %v, want %v", got, tt.want)
			}
		})
	}
}
