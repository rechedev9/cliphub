package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/moments"
)

func TestRatePlayAndPersonalFieldsInMCPTools(t *testing.T) {
	jobID := "6f1c2a9e-3b7d-4c8a-9e21-5d4b3a2f1e0c"
	var gotRating int
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("PUT /api/jobs/"+jobID+"/moments/seg-001/feedback", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Rating int `json:"rating"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		gotRating = body.Rating
		_ = json.NewEncoder(w).Encode(moments.PlayFeedback{
			SegmentID:   "seg-001",
			Rating:      body.Rating,
			ReasonCodes: []string{"awp", "headshot"},
		})
	})
	mux.HandleFunc("GET /api/jobs/"+jobID+"/moments", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"schema_version":"1.0","moments":[{"segment_id":"seg-001","round":3,"score":0.62,"personal_score":0.74,"user_rating":1,"duration_seconds":8,"reason_codes":["awp","headshot"],"events":{"kills":2,"headshots":1}}]}`))
	})
	mux.HandleFunc("GET /api/jobs/"+jobID+"/auto-pov", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"target_seconds":60,"total_seconds":8,"segment_ids":["seg-001"],"plays":[{"segment_id":"seg-001","round":3,"score":0.62,"personal_score":0.74,"user_rating":1,"duration_seconds":8,"reason_codes":["awp"],"events":{"kills":2},"interest":0.8}],"players":[{"steamid64":"76561198000000000","name":"p","plays":1,"seconds":8}]}`))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	s := closedStudio(t)
	t.Setenv("ORCHESTRATOR_URL", srv.URL)
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	registerTools(server, s)
	cs := connectWith(t, server, nil)
	ctx := context.Background()

	rateRes, err := cs.CallTool(ctx, &mcp.CallToolParams{
		Name:      "rate_play",
		Arguments: map[string]any{"job_id": jobID, "segment_id": "seg-001", "rating": 1},
	})
	if err != nil || rateRes.IsError {
		t.Fatalf("rate_play failed: %v %+v", err, rateRes)
	}
	if gotRating != 1 {
		t.Fatalf("gotRating = %d, want 1", gotRating)
	}

	badRes, err := cs.CallTool(ctx, &mcp.CallToolParams{
		Name:      "rate_play",
		Arguments: map[string]any{"job_id": jobID, "segment_id": "death-001", "rating": 1},
	})
	if err == nil && !badRes.IsError {
		t.Fatal("expected error for death segment")
	}

	momRes, err := cs.CallTool(ctx, &mcp.CallToolParams{
		Name:      "list_moments",
		Arguments: map[string]any{"id": jobID},
	})
	if err != nil || momRes.IsError {
		t.Fatalf("list_moments failed: %v %+v", err, momRes)
	}
	momOut, _ := momRes.StructuredContent.(map[string]any)
	items, _ := momOut["moments"].([]any)
	first, _ := items[0].(map[string]any)
	if first["personal_score"] != 0.74 || first["user_rating"] != float64(1) {
		t.Fatalf("list_moments personal fields = %+v", first)
	}

	povRes, err := cs.CallTool(ctx, &mcp.CallToolParams{
		Name:      "auto_pov_summary",
		Arguments: map[string]any{"job_id": jobID},
	})
	if err != nil || povRes.IsError {
		t.Fatalf("auto_pov_summary failed: %v %+v", err, povRes)
	}
	povOut, _ := povRes.StructuredContent.(map[string]any)
	plays, _ := povOut["plays"].([]any)
	p0, _ := plays[0].(map[string]any)
	if p0["personal_score"] != 0.74 || p0["user_rating"] != float64(1) {
		t.Fatalf("auto_pov_summary personal fields = %+v", p0)
	}
}
