package main

import (
	"context"
	"net/http"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestPlanCinematicReturnsThePlanWithCleanNames(t *testing.T) {
	query := ""
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/jobs/"+batchJobID+"/cinematic/plan", func(w http.ResponseWriter, r *http.Request) {
		query = r.URL.RawQuery
		_, _ = w.Write([]byte(`{"rounds":[{"round":7,"bajas":3}],"plan":{"player":"a\u0007b","map":"m\u0007p","options":{"round":7,"intensity":"fuerte","cards":false,"counter":true},
			"planos":[],"capture":{"external":[]},"cards":[{"kind":"opening","title":"a\u0007b","subtitle":"m\u0007p"}],"notices":[],"accents":[{"frame":90,"ticks":[1],"victims":["x\u0007y"],"count":1}]}}`))
	})
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) { registerCinematicTool(server, s) })
	res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: "plan_cinematic", Arguments: map[string]any{"job_id": batchJobID, "round": 7, "music": "song", "intensity": "fuerte", "no_cards": true, "counter": true}})
	if err != nil || res.IsError {
		t.Fatalf("res = %+v, err = %v", res, err)
	}
	if query != "cards=false&counter=true&intensity=fuerte&round=7&song_id=song" {
		t.Errorf("query = %q", query)
	}
	out, _ := res.StructuredContent.(map[string]any)
	plan, _ := out["plan"].(map[string]any)
	accents, _ := plan["accents"].([]any)
	accent, _ := accents[0].(map[string]any)
	victims, _ := accent["victims"].([]any)
	cards, _ := plan["cards"].([]any)
	card, _ := cards[0].(map[string]any)
	if plan["player"] != "ab" || victims[0] != "xy" || card["title"] != "ab" || plan["map"] != "mp" || card["subtitle"] != "mp" {
		t.Fatalf("plan = %v, want names without control characters", plan)
	}
	for _, args := range []map[string]any{{"job_id": "x"}, {"job_id": batchJobID, "round": -1}, {"job_id": batchJobID, "intensity": "max"}} {
		query = "untouched"
		if res, err := cs.CallTool(context.Background(), &mcp.CallToolParams{Name: "plan_cinematic", Arguments: args}); err != nil || !res.IsError || query != "untouched" {
			t.Errorf("%v reached Studio: %+v, %v", args, res, err)
		}
	}
}
