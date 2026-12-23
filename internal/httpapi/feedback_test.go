package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/feedback"
)

func TestFeedbackSendsDiagnosticsOnlyWhenAsked(t *testing.T) {
	var got feedback.Submission
	status := http.StatusCreated
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = feedback.Submission{}
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Error(err)
		}
		writeJSON(w, status, feedback.Receipt{Reference: "1A2B3C4D"})
	}))
	defer srv.Close()
	client, err := community.NewClient(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	const code = "CH-1A2B-3C4D-5E6F-7A8B-9C0D"
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "telemetry.json"), []byte(`{"supportCode":"`+code+`"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "studio.log"), []byte("open C:\\Users\\ana\\x: denied\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	env := newLibraryTestEnv(t)
	WithCommunity(CommunityDeps{Client: client})(env.h)
	WithFeedback(FeedbackDeps{ProfileDir: dir, StudioVersion: "5.40.0"})(env.h)

	var receipt feedback.Receipt
	env.json(http.MethodPost, "/api/feedback", map[string]any{"kind": "idea", "message": "hola", "log": "no pedido"}, http.StatusCreated, &receipt)
	if receipt.Reference != "1A2B3C4D" || got.StudioVersion != "5.40.0" || got.SupportCode != "" || got.Log != "" {
		t.Fatalf("without diagnostics sent %+v", got)
	}

	var preview feedback.Diagnostics
	env.json(http.MethodGet, "/api/feedback/diagnostics", nil, http.StatusOK, &preview)
	env.json(http.MethodPost, "/api/feedback", map[string]any{"kind": "bug", "message": "falla", "include_diagnostics": true, "log": preview.Log}, http.StatusCreated, &receipt)
	if got.SupportCode != code || got.Log != preview.Log || got.Log != "open [path]: denied" {
		t.Fatalf("with diagnostics sent %+v, previewed %q", got, preview.Log)
	}

	status = http.StatusTooManyRequests
	if rw := env.do(http.MethodPost, "/api/feedback", []byte(`{"kind":"bug","message":"x"}`), "application/json"); rw.Code != http.StatusTooManyRequests {
		t.Fatalf("rate limited = %d %s", rw.Code, rw.Body)
	}
	status = http.StatusInsufficientStorage
	if rw := env.do(http.MethodPost, "/api/feedback", []byte(`{"kind":"bug","message":"x"}`), "application/json"); !strings.Contains(rw.Body.String(), codeInboxFull) {
		t.Fatalf("full inbox = %d %s", rw.Code, rw.Body)
	}
	srv.Close()
	if rw := env.do(http.MethodPost, "/api/feedback", []byte(`{"kind":"bug","message":"x"}`), "application/json"); rw.Code != http.StatusServiceUnavailable {
		t.Fatalf("inbox down = %d %s", rw.Code, rw.Body)
	}
}
