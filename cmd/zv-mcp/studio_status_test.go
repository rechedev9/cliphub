package main

import (
	"net/http"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestStudioStatusReportsAWorkerThatMayOutliveStudio(t *testing.T) {
	risk := "zv-editor.exe may outlive the orchestrator: access denied"
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/capabilities", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"record":{"enabled":true},"render":{"enabled":true},"workers":{"orphan_risk":"` + risk + `"}}`))
	})
	mux.HandleFunc("GET /api/presets", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"default":"short","presets":[{"name":"short"}]}`))
	})
	mux.HandleFunc("GET /api/capture/preflight", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"status":"warning","can_launch_capture":true,"cs2":{"running":false,"updated_since_boot":true},"steam":{"supported":true,"running":true},"hlae":{"version":"2.193.2","hook_dll_present":true},"encoder":{"ready":true,"selected_encoder":"nvenc-h264"},"disk":{"known":true,"free_bytes":10737418240},"findings":[{"code":"cs2_updated_since_boot","severity":"warning","title":"CS2 actualizado","message":"Reinicia Studio"}]}`))
	})
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) { registerTools(server, s) })

	var out statusOut
	callTool(t, cs, "studio_status", map[string]any{}, &out)

	if out.OrphanRisk != risk {
		t.Fatalf("orphan_risk = %q, want %q", out.OrphanRisk, risk)
	}
	if out.Preflight == nil || out.Preflight.Status != "warning" || !out.Preflight.CS2UpdatedSinceBoot || len(out.Preflight.Issues) != 1 || out.Preflight.Issues[0] != "cs2_updated_since_boot" {
		t.Fatalf("preflight = %+v, want warning summary with cs2_updated_since_boot", out.Preflight)
	}
}

func TestCapturePreflightToolForwardsJobIDAndBuildMismatch(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/capture/preflight", func(w http.ResponseWriter, r *http.Request) {
		jobID := r.URL.Query().Get("job_id")
		_, _ = w.Write([]byte(`{"status":"warning","can_launch_capture":true,"demo_compatibility":{"job_id":"` + jobID + `","checked":true,"mismatch":true,"demo_patch_version":14182,"installed_patch_version":"1.41.9.3"},"findings":[{"code":"cs2_build_mismatch","severity":"warning","title":"Otra versión","message":"Aviso no bloqueante"}]}`))
	})
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) { registerTools(server, s) })

	var report struct {
		Status            string `json:"status"`
		CanLaunchCapture  bool   `json:"can_launch_capture"`
		DemoCompatibility *struct {
			JobID    string `json:"job_id"`
			Mismatch bool   `json:"mismatch"`
		} `json:"demo_compatibility"`
	}
	wantJob := "11111111-1111-1111-1111-111111111111"
	callTool(t, cs, "capture_preflight", map[string]any{"job_id": wantJob}, &report)
	if report.Status != "warning" || !report.CanLaunchCapture || report.DemoCompatibility == nil || !report.DemoCompatibility.Mismatch || report.DemoCompatibility.JobID != wantJob {
		t.Fatalf("capture_preflight = %+v", report)
	}
}
