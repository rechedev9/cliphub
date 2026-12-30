package main

import (
	"net/http"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestImportFaceitDemoTool(t *testing.T) {
	rec := &recorder{seen: map[string]string{}}
	mux := http.NewServeMux()
	rec.handle(mux, "POST /api/faceit/matches/{roomId}/import",
		`{"id":"11111111-1111-4111-8111-111111111111","status":"queued","job_id":"11111111-1111-4111-8111-111111111111"}`)
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) {
		registerFaceitRoomTools(server, s)
	})

	var imported importFaceitDemoOut
	callTool(t, cs, "import_faceit_demo", map[string]any{"room_id": "1-abc12345"}, &imported)
	if imported.JobID != "11111111-1111-4111-8111-111111111111" || imported.Status != "queued" ||
		imported.StudioPath != "/shorts?job=11111111-1111-4111-8111-111111111111" {
		t.Fatalf("imported = %+v", imported)
	}
	if got := rec.get("POST /api/faceit/matches/{roomId}/import"); !strings.Contains(got, "/api/faceit/matches/1-abc12345/import") ||
		!strings.HasPrefix(got, "POST ") {
		t.Fatalf("request = %q", got)
	}
	toolFails(t, cs, "import_faceit_demo", map[string]any{"room_id": "../bad"}, "room_id")
}

func TestImportFaceitDemoToolReportsMissingDownload(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/faceit/matches/{roomId}/import", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{"code":"faceit_demo_not_in_downloads","error":"missing demo","room_url":"https://www.faceit.com/en/cs2/room/1-abc12345"}`))
	})
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) {
		registerFaceitRoomTools(server, s)
	})
	toolFails(t, cs, "import_faceit_demo", map[string]any{"room_id": "1-abc12345"}, "not found in Downloads")
}

func TestFaceitInstructionsPointToTheDownloadsImport(t *testing.T) {
	if !strings.Contains(serverInstructions, "import_faceit_demo") {
		t.Fatal("the server instructions do not name import_faceit_demo")
	}
	if strings.Contains(serverInstructions, "such as demo_url from get_faceit_match") {
		t.Fatal("the server instructions still promise a FACEIT demo_url download")
	}
}
