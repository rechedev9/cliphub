package telemetry

import (
	"strings"
	"testing"
	"time"
)

func TestValidateBatch(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	valid := Event{
		SchemaVersion: SchemaVersion,
		ID:            "b838ff59-f6a1-49fc-b11d-7478550238d1",
		OccurredAt:    now,
		Kind:          KindError,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     "a20a070d-c99f-4744-a613-5759d6ecc74c",
		Release:       "2.4.35",
		Component:     "orchestrator",
		Name:          "pipeline.error",
		Stage:         "render",
		Class:         "render:variant",
		OS:            "win32",
		Arch:          "x64",
	}
	tests := []struct {
		name    string
		mutate  func(*Event)
		wantErr string
	}{
		{name: "valid"},
		{name: "updater failure", mutate: func(event *Event) {
			event.Component = "electron"
			event.Name = "update.failed"
			event.Stage = "update"
			event.Class = "checksum"
			event.Message = "GET https://github.com/private?token=secret: HTTP 403"
		}},
		{name: "invalid update phase", mutate: func(event *Event) {
			event.Component = "electron"
			event.Name = "update.failed"
			event.Stage = "update"
			event.Class = "user-specific-phase"
		}, wantErr: "allowlisted"},
		{name: "update refused by the install guard", mutate: electronError("update.failed", "update", "guard")},
		{name: "install that did not complete", mutate: electronError("update.failed", "update", "install")},
		{name: "close with unreadable work", mutate: electronError("close.work_unreadable", "shutdown", "orchestrator_unreachable")},
		{name: "blocked boot retry", mutate: electronError("desktop.boot_retry_blocked", "boot", "retry_blocked")},
		{name: "orphan orchestrator at boot", mutate: electronError("desktop.boot_orphan_found", "boot", "orphan_orchestrator")},
		{name: "orphan close failed", mutate: electronError("desktop.orphan_close_failed", "boot", "orphan_close_failed")},
		{name: "music provision failed", mutate: electronError("music.provision_failed", "boot", "music_provision_failed")},
		{name: "agent session write failed", mutate: electronError("agent.session_write_failed", "boot", "agent_session_write_failed")},
		{name: "assistant MCP copy failed", mutate: electronError("agent.mcp_copy_failed", "boot", "mcp_copy_failed")},
		{name: "music provision wrong stage", mutate: electronError("music.provision_failed", "runtime", "music_provision_failed"), wantErr: "allowlisted"},
		{name: "boot retry blocked under another stage", mutate: electronError("desktop.boot_retry_blocked", "update", "retry_blocked"), wantErr: "allowlisted"},
		{name: "worker outside the kill-on-close job", mutate: func(event *Event) { event.Stage = "worker"; event.Class = "worker_job_unavailable" }},
		{name: "orchestrator outside Studio's job", mutate: func(event *Event) { event.Stage = "worker"; event.Class = "holder_job_unavailable" }},
		{name: "user cancelled stalled work", mutate: func(event *Event) { event.Stage = "worker"; event.Class = "cancelled" }},
		{name: "POV demo scan failure", mutate: func(event *Event) { event.Stage = "worker"; event.Class = "pov_demo" }},
		{name: "invalid job correlation", mutate: func(event *Event) { event.JobID = "player-name" }, wantErr: "job_id"},
		{name: "span message", mutate: func(event *Event) { event.Kind = KindSpan; event.Class = ""; event.Message = "not a performance field" }, wantErr: "span diagnostics"},
		{name: "wrong schema", mutate: func(event *Event) { event.SchemaVersion = 2 }, wantErr: "schema_version"},
		{name: "bad support code", mutate: func(event *Event) { event.SupportCode = "person" }, wantErr: "support_code"},
		{name: "missing class", mutate: func(event *Event) { event.Class = "" }, wantErr: "class"},
		{name: "future", mutate: func(event *Event) { event.OccurredAt = now.Add(6 * time.Minute) }, wantErr: "future"},
		{name: "span without duration", mutate: func(event *Event) { event.Kind = KindSpan; event.Class = "" }, wantErr: "duration_ms"},
		{name: "client fingerprint", mutate: func(event *Event) { event.Fingerprint = strings.Repeat("a", 64) }, wantErr: "server generated"},
		{name: "steam id label", mutate: func(event *Event) { event.Component = "76561198000000000" }, wantErr: "allowlisted"},
		{name: "path label", mutate: func(event *Event) { event.Name = "C:/Users/Luis/demo.dem" }, wantErr: "allowlisted"},
		{name: "prompt label", mutate: func(event *Event) {
			event.Component = "renderer"
			event.Name = "route.error"
			event.Stage = "renderer"
			event.Class = "make_all_kills_viral"
		}, wantErr: "allowlisted"},
		{name: "unknown pipeline stage", mutate: func(event *Event) { event.Stage = "C:/Users/Luis" }, wantErr: "allowlisted"},
		{name: "error outcome", mutate: func(event *Event) { event.Outcome = "ok" }, wantErr: "outcome must be empty"},
		{name: "unstable release label", mutate: func(event *Event) { event.Release = "Luis-build" }, wantErr: "release"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			event := valid
			if tt.mutate != nil {
				tt.mutate(&event)
			}
			events, err := ValidateBatch(Batch{Events: []Event{event}}, now)
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("ValidateBatch: %v", err)
				}
				if got := events[0].Fingerprint; len(got) != 64 {
					t.Fatalf("server fingerprint = %q", got)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("ValidateBatch error = %v, want containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestValidateBatchKeepsTheCriticalFlowPipelineClasses(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	for _, class := range []string{"worker_job_unavailable", "holder_job_unavailable", "cancelled", "parse_timeout"} {
		event := Event{
			SchemaVersion: SchemaVersion, ID: "b838ff59-f6a1-49fc-b11d-7478550238d1", OccurredAt: now, Kind: KindError,
			SupportCode: "CH-ABCD-1234-5678-90AB-CDEF", SessionID: "a20a070d-c99f-4744-a613-5759d6ecc74c", Release: "2.4.35",
			Component: "orchestrator", Name: "pipeline.error", Stage: "worker", Class: class, OS: "win32", Arch: "x64",
		}
		events, err := ValidateBatch(Batch{Events: []Event{event}}, now)
		if err != nil {
			t.Fatalf("%s: %v", class, err)
		}
		if events[0].Class != class {
			t.Errorf("class %q was stored as %q", class, events[0].Class)
		}
	}
}

func electronError(name, stage, class string) func(*Event) {
	return func(event *Event) {
		event.Component = "electron"
		event.Name = name
		event.Stage = stage
		event.Class = class
	}
}

func TestCanonicalFingerprintUsesOnlyBoundedLabels(t *testing.T) {
	t.Parallel()
	event := Event{
		Kind: "error", Release: "2.4.35", Component: "renderer",
		Name: "route.error", Stage: "renderer", Class: "exception",
	}
	first := canonicalFingerprint(event)
	second := canonicalFingerprint(event)
	if first != second || len(first) != 64 {
		t.Fatalf("fingerprints = %q and %q", first, second)
	}
	// Per-occurrence and per-user fields must not split one error group.
	occurrence := event
	occurrence.ID = "b838ff59-f6a1-49fc-b11d-7478550238d1"
	occurrence.OccurredAt = time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	occurrence.SupportCode = "CH-ABCD-1234-5678-90AB-CDEF"
	occurrence.SessionID = "a20a070d-c99f-4744-a613-5759d6ecc74c"
	occurrence.JobID = "8a46e7a4-d86a-4512-bc41-dc270a296461"
	occurrence.Message = "encoder failed opening C:/Users/Luis/demo.dem"
	occurrence.DurationMS = 1200
	if got := canonicalFingerprint(occurrence); got != first {
		t.Fatalf("occurrence fields changed the fingerprint: %q, want %q", got, first)
	}
	event.Class = "process_gone"
	if first == canonicalFingerprint(event) {
		t.Fatal("different canonical labels produced the same fingerprint")
	}
}

func TestValidateEventCodeFilesStreamPreviewMediaErrors(t *testing.T) {
	t.Parallel()
	preview := Event{Kind: KindError, Component: "renderer", Name: "stream_preview.error", Stage: "renderer", Class: "media_error"}
	if err := validateEventCode(preview); err != nil {
		t.Fatalf("stream preview media error rejected: %v", err)
	}
	// Only its own class: a preview error must not pass as a renderer exception.
	preview.Class = "exception"
	if err := validateEventCode(preview); err == nil {
		t.Fatal("stream_preview.error accepted with the exception class")
	}
}

func TestValidateBatchFilesANewPipelineClassAsUnknown(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	known := Event{
		SchemaVersion: SchemaVersion,
		ID:            "b838ff59-f6a1-49fc-b11d-7478550238d1",
		OccurredAt:    now,
		Kind:          KindError,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     "a20a070d-c99f-4744-a613-5759d6ecc74c",
		Release:       "2.4.35",
		Component:     "orchestrator",
		Name:          "pipeline.error",
		Stage:         "tactical",
		Class:         "demo_incompatible",
		OS:            "win32",
		Arch:          "x64",
	}
	newer := known
	newer.ID = "8a46e7a4-d86a-4512-bc41-dc270a296461"
	newer.Class = "class_from_a_newer_studio"
	events, err := ValidateBatch(Batch{Events: []Event{known, newer}}, now)
	if err != nil {
		t.Fatalf("ValidateBatch dropped the batch: %v", err)
	}
	if events[0].Class != "demo_incompatible" {
		t.Fatalf("known class = %q", events[0].Class)
	}
	if events[1].Class != "unknown" {
		t.Fatalf("new class stored as %q, want unknown", events[1].Class)
	}
	filed := newer
	filed.Class = "unknown"
	if events[1].Fingerprint != canonicalFingerprint(filed) {
		t.Fatal("the fingerprint still carries the raw class")
	}
	// Only the class is lenient: a name outside the contract still rejects the batch.
	newer.Name = "pipeline.new_error"
	if _, err := ValidateBatch(Batch{Events: []Event{known, newer}}, now); err == nil {
		t.Fatal("an unknown orchestrator error name was accepted")
	}
}

func TestValidateBatchFunnelEvents(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	base := Event{
		SchemaVersion: SchemaVersion,
		ID:            "b838ff59-f6a1-49fc-b11d-7478550238d1",
		OccurredAt:    now,
		Kind:          KindFunnel,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     "a20a070d-c99f-4744-a613-5759d6ecc74c",
		Release:       "2.4.35",
		Component:     "orchestrator",
		Name:          "funnel.demo_imported",
		Stage:         "funnel",
		OS:            "win32",
		Arch:          "x64",
		Outcome:       "ok",
	}
	for _, name := range []string{
		"funnel.demo_imported",
		"funnel.job_created",
		"funnel.capture_completed",
		"funnel.render_completed",
		"funnel.video_exported",
		"funnel.publish_prepared",
	} {
		ev := base
		ev.Name = name
		if _, err := ValidateBatch(Batch{Events: []Event{ev}}, now); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	noOutcome := base
	noOutcome.Component = "renderer"
	noOutcome.Name = "funnel.video_exported"
	noOutcome.Outcome = ""
	if _, err := ValidateBatch(Batch{Events: []Event{noOutcome}}, now); err != nil {
		t.Fatalf("funnel without outcome: %v", err)
	}
	for _, tc := range []struct {
		name    string
		mutate  func(*Event)
		wantErr string
	}{
		{name: "unknown funnel name", mutate: func(e *Event) { e.Name = "funnel.secret_demo" }, wantErr: "allowlisted"},
		{name: "wrong funnel stage", mutate: func(e *Event) { e.Stage = "worker" }, wantErr: "allowlisted"},
		{name: "funnel with message", mutate: func(e *Event) { e.Message = "C:/demo.dem" }, wantErr: "funnel diagnostics"},
		{name: "funnel with job id", mutate: func(e *Event) { e.JobID = "a20a070d-c99f-4744-a613-5759d6ecc74c" }, wantErr: "funnel diagnostics"},
		{name: "funnel with class", mutate: func(e *Event) { e.Class = "extra" }, wantErr: "funnel class"},
		{name: "funnel with duration", mutate: func(e *Event) { e.DurationMS = 10 }, wantErr: "funnel duration_ms"},
		{name: "funnel invalid outcome", mutate: func(e *Event) { e.Outcome = "player_name" }, wantErr: "funnel outcome"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ev := base
			tc.mutate(&ev)
			_, err := ValidateBatch(Batch{Events: []Event{ev}}, now)
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("ValidateBatch error = %v, want containing %q", err, tc.wantErr)
			}
		})
	}
}
