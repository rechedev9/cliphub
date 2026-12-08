package main

import (
	"bytes"
	"context"
	"encoding/json"
	"image/gif"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/radarmap"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestGifTicksCountFromLiveOrFromThePlant(t *testing.T) {
	round := tuiclient.TacticalRoundFrames{Round: tacticalplan.Round{Number: 3, TickFreezeEnd: 1000, TickEnd: 9000}}
	from, to, err := gifTicks(replayGIFIn{Round: 3, FromSecond: 10, ToSecond: 20}, round, 64)
	if err != nil || from != 1640 || to != 2280 {
		t.Fatalf("live tramo = %d..%d, %v", from, to, err)
	}
	from, to, err = gifTicks(replayGIFIn{Round: 3, FromSecond: 100}, round, 64)
	if err != nil || from != 7400 || to != 9000 {
		t.Fatalf("open end runs to the round end: %d..%d, %v", from, to, err)
	}
	if _, _, err := gifTicks(replayGIFIn{Round: 3, FromPlant: true}, round, 64); err == nil || !strings.Contains(err.Error(), "no plant") {
		t.Fatalf("a round without a plant: %v", err)
	}
	round.Round.Bomb = &tacticalplan.Bomb{PlantTick: 6000}
	from, to, err = gifTicks(replayGIFIn{Round: 3, FromPlant: true, ToSecond: 200}, round, 64)
	if err != nil || from != 6000 || to != 9000 {
		t.Fatalf("plant tramo = %d..%d, %v", from, to, err)
	}
	if _, _, err := gifTicks(replayGIFIn{Round: 3, FromSecond: 200}, round, 64); err == nil {
		t.Fatal("a tramo past the round end should fail")
	}
}

func TestExportPlayGIFStartsTacticalAndWritesValidGIF(t *testing.T) {
	const jobID = "11111111-1111-1111-1111-111111111111"
	cal, ok := radarmap.Lookup("de_mirage")
	if !ok {
		t.Fatal("missing de_mirage calibration")
	}
	started := false
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /api/jobs/"+jobID+"/moments", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(tuiclient.MomentsDocument{
			JobID: jobID,
			Moments: []tuiclient.Moment{{
				ID:              "m-1",
				SegmentID:       "seg-001",
				Round:           4,
				TickStart:       1000,
				TickEnd:         1128,
				DurationSeconds: 2,
			}},
		})
	})
	mux.HandleFunc("GET /api/jobs/"+jobID+"/tactical/status", func(w http.ResponseWriter, _ *http.Request) {
		state := artifacts.TacticalStateNone
		if started {
			state = artifacts.TacticalStateReady
		}
		_ = json.NewEncoder(w).Encode(artifacts.TacticalStatus{
			State:         state,
			SchemaVersion: tacticalplan.SchemaVersion,
			SampleHZ:      8,
		})
	})
	mux.HandleFunc("POST /api/jobs/"+jobID+"/tactical", func(w http.ResponseWriter, _ *http.Request) {
		started = true
		w.WriteHeader(http.StatusAccepted)
		_ = json.NewEncoder(w).Encode(artifacts.TacticalStatus{
			State:         artifacts.TacticalStateReady,
			SchemaVersion: tacticalplan.SchemaVersion,
			SampleHZ:      8,
		})
	})
	mux.HandleFunc("GET /api/jobs/"+jobID+"/tactical", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(tacticalplan.Document{
			SchemaVersion: tacticalplan.SchemaVersion,
			Demo:          tacticalplan.Demo{Map: "de_mirage", Tickrate: 64},
			Geometry:      tacticalplan.MapGeometry{Map: "de_mirage", Calibration: cal},
		})
	})
	mux.HandleFunc("GET /api/jobs/"+jobID+"/tactical/rounds/4", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(tuiclient.TacticalRoundFrames{
			Round: tacticalplan.Round{
				Number:        4,
				TickStart:     800,
				TickFreezeEnd: 960,
				TickEnd:       2000,
				TickOfficial:  2100,
			},
			Frames: []tacticalplan.Frame{
				{Tick: 1000, Samples: []tacticalplan.Sample{{Slot: 1, X: 0, Y: 0, Z: 0, Health: 100, Flags: tacticalplan.FlagAlive}}},
				{Tick: 1128, Samples: []tacticalplan.Sample{{Slot: 1, X: 120, Y: 60, Z: 0, Health: 100, Flags: tacticalplan.FlagAlive}}},
			},
		})
	})
	mux.HandleFunc("GET /api/maps/de_mirage/radar", func(w http.ResponseWriter, _ *http.Request) {
		http.NotFound(w, nil)
	})

	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s := closedStudio(t)
	t.Setenv("ORCHESTRATOR_URL", srv.URL)
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	registerReplayGIFTool(server, s)
	cs := connectWith(t, server, nil)

	outPath := filepath.Join(t.TempDir(), "play.gif")
	res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{
		Name: "export_play_gif",
		Arguments: map[string]any{
			"job_id":     jobID,
			"segment_id": "seg-001",
			"size":       128,
			"path":       outPath,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.IsError {
		t.Fatalf("unexpected tool error: %+v", res.Content[0])
	}
	if !started {
		t.Fatal("expected POST /api/jobs/{id}/tactical to be called when state was none")
	}
	raw, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatalf("read saved gif: %v", err)
	}
	decoded, err := gif.DecodeAll(bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("invalid gif output: %v", err)
	}
	if len(decoded.Image) == 0 {
		t.Fatal("expected at least one frame in generated gif")
	}

	tempRes, err := cs.CallTool(context.Background(), &mcp.CallToolParams{
		Name: "export_play_gif",
		Arguments: map[string]any{
			"job_id":    jobID,
			"round":     4,
			"from_tick": 1000,
			"to_tick":   1128,
			"size":      128,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if tempRes.IsError {
		t.Fatalf("unexpected temp tool error: %+v", tempRes.Content[0])
	}
	outMap, _ := tempRes.StructuredContent.(map[string]any)
	tempPath, _ := outMap["path"].(string)
	if tempPath == "" {
		t.Fatalf("expected temp path in output, got %v", outMap)
	}
	t.Cleanup(func() { _ = os.Remove(tempPath) })
	if _, err := os.Stat(tempPath); err != nil {
		t.Fatalf("expected temp gif file at %q: %v", tempPath, err)
	}
}
