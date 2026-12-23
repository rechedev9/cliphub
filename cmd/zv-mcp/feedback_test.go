package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestSendFeedbackAsksBeforeItSends(t *testing.T) {
	var sent []tuiclient.FeedbackMessage
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/feedback", func(w http.ResponseWriter, r *http.Request) {
		var message tuiclient.FeedbackMessage
		if err := json.NewDecoder(r.Body).Decode(&message); err != nil {
			t.Error(err)
		}
		sent = append(sent, message)
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"reference":"1A2B3C4D"}`))
	})
	cs := serveTools(t, mux, registerFeedbackTools)

	args := map[string]any{"kind": "bug", "message": "No renderiza", "include_log": true, "contact": strings.Repeat("a", 150)}
	var pending sendFeedbackOut
	callTool(t, cs, "send_feedback", args, &pending)
	if len(sent) != 0 || !pending.NeedsApproval || !strings.Contains(pending.Summary, "No renderiza") || !strings.Contains(pending.Summary, "registros") || !strings.Contains(pending.Summary, strings.Repeat("a", 150)) {
		t.Fatalf("pending = %+v, sent = %+v", pending, sent)
	}
	args["approve"] = pending.ApprovalCode
	var out sendFeedbackOut
	callTool(t, cs, "send_feedback", args, &out)
	if out.Reference != "1A2B3C4D" || len(sent) != 1 || !sent[0].IncludeDiagnostics {
		t.Fatalf("out = %+v, sent = %+v", out, sent)
	}
}
