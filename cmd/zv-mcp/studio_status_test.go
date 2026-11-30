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
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) { registerTools(server, s) })

	var out statusOut
	callTool(t, cs, "studio_status", map[string]any{}, &out)

	if out.OrphanRisk != risk {
		t.Fatalf("orphan_risk = %q, want %q", out.OrphanRisk, risk)
	}
}
