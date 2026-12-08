package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rechedev9/cliphub/internal/faceit"
)

func TestGetFaceitMatchHandler(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/matches/1-63c8199e-efe6-44b2-b2ba-be93c6570a90":
			_, _ = w.Write([]byte(`{
				"match_id":"1-63c8199e-efe6-44b2-b2ba-be93c6570a90",
				"game":"cs2",
				"region":"EU",
				"competition_name":"FACEIT 5v5",
				"status":"FINISHED",
				"demo_url":["https://demos-europe-west.faceit-cdn.net/cs2/1-63c8199e-efe6-44b2-b2ba-be93c6570a90-1-1.dem.zst"],
				"voting":{"map":{"pick":["de_inferno"]}},
				"results":{"winner":"faction1","score":{"faction1":13,"faction2":7}},
				"teams":{
					"faction1":{"name":"Team One","roster":[{"player_id":"p1","nickname":"One","game_player_id":"76561198000000001","game_skill_level":9}]},
					"faction2":{"name":"Team Two","roster":[{"player_id":"p2","nickname":"Two","game_player_id":"76561198000000002","game_skill_level":8}]}
				}
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client, err := faceit.New(faceit.Options{APIKey: "test-key", BaseURL: srv.URL, HTTPClient: srv.Client()})
	if err != nil {
		t.Fatal(err)
	}
	h := NewHandlers(newFakeRepo(), newFakeStorage(), &fakeQueue{}, WithFaceit(client, nil))
	router := Routes(h)

	req := httptest.NewRequest(http.MethodGet, "/api/faceit/matches/1-63c8199e-efe6-44b2-b2ba-be93c6570a90", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d body=%s", rec.Code, rec.Body.String())
	}
	var payload struct {
		Match faceit.MatchRoom `json:"match"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Match.Status != "FINISHED" || payload.Match.Map != "de_inferno" {
		t.Fatalf("unexpected match = %+v", payload.Match)
	}

	badReq := httptest.NewRequest(http.MethodGet, "/api/faceit/matches/invalid!id", nil)
	badRec := httptest.NewRecorder()
	router.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("bad id status = %d", badRec.Code)
	}
}
