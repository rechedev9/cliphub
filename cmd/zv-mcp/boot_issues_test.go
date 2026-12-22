package main

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func writeBootIssues(t *testing.T, s *studio, body string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(filepath.Dir(s.sessionPath), "boot-issues.json"), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestStudioStatusReportsBootIssues(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/capabilities", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{}`)) })
	mux.HandleFunc("GET /api/presets", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{}`)) })
	var s *studio
	cs := serveTools(t, mux, func(server *mcp.Server, st *studio) {
		s = st
		registerTools(server, st)
	})
	status := func() []bootIssueOut {
		var out statusOut
		callTool(t, cs, "studio_status", map[string]any{}, &out)
		return out.BootIssues
	}

	if got := status(); got != nil {
		t.Fatalf("clean boot: boot_issues = %+v, want none", got)
	}
	writeBootIssues(t, s, `{"version":1,"issues":[{"code":"music_provision_failed","message":"Error: disk full"},{"code":"mcp_copy_failed","message":"EPERM"}]}`)
	want := []bootIssueOut{{Code: "music_provision_failed", Message: "Error: disk full"}, {Code: "mcp_copy_failed", Message: "EPERM"}}
	if got := status(); !reflect.DeepEqual(got, want) {
		t.Fatalf("boot_issues = %+v, want %+v", got, want)
	}
	writeBootIssues(t, s, `{"version":1,`)
	if got := status(); got != nil {
		t.Fatalf("half-written file: boot_issues = %+v, want none", got)
	}
}

func TestAMissingSessionSaysWhenStudioCouldNotPublishIt(t *testing.T) {
	t.Setenv("ORCHESTRATOR_URL", "")
	t.Setenv("CLIPHUB_WEB_ORIGIN", "")
	s := closedStudio(t)
	writeBootIssues(t, s, `{"version":1,"issues":[{"code":"music_provision_failed","message":"disk full"}]}`)
	if _, err := s.config(); !errors.Is(err, errStudioClosed) {
		t.Fatalf("only music failed: got %v, want errStudioClosed", err)
	}

	writeBootIssues(t, s, `{"version":1,"issues":[{"code":"agent_session_write_failed","message":"EPERM: cannot connect"}]}`)
	_, configErr := s.config()
	_, originErr := s.webOrigin()
	for name, err := range map[string]error{"config": configErr, "webOrigin": originErr} {
		if got := toolError(err); !errors.Is(got, errSessionUnpublished) || !strings.Contains(got.Error(), "EPERM") {
			t.Errorf("%s: got %v, want errSessionUnpublished with its cause", name, got)
		}
	}
}
