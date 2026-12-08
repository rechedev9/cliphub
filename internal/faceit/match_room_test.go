package faceit

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestMatchRoomFinishedWithStatsAndDemo(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/matches/1-abc12345":
			_, _ = w.Write([]byte(`{
				"match_id":"1-abc12345",
				"game":"cs2",
				"region":"EU",
				"competition_name":"FACEIT 5v5",
				"status":"FINISHED",
				"started_at":1700000000,
				"finished_at":1700003600,
				"demo_url":["https://demos-europe-west.faceit-cdn.net/cs2/1-abc12345-1-1.dem.zst"],
				"voting":{"map":{"pick":["de_mirage"]}},
				"results":{"winner":"faction1","score":{"faction1":13,"faction2":9}},
				"teams":{
					"faction1":{"faction_id":"t1","name":"Team Alpha","roster":[{"player_id":"p1","nickname":"AlphaOne","game_player_id":"76561198000000001","game_skill_level":10,"avatar":"https://distribution.faceit-cdn.net/images/p1.jpeg"}]},
					"faction2":{"faction_id":"t2","name":"Team Beta","roster":[{"player_id":"p2","nickname":"BetaOne","game_player_id":"76561198000000002","game_skill_level":8}]}
				}
			}`))
		case "/matches/1-abc12345/stats":
			_, _ = w.Write([]byte(`{
				"rounds":[{
					"round_stats":{"Map":"de_mirage","Rounds":"22"},
					"teams":[{
						"team_id":"t1",
						"team_stats":{"Final Score":"13","Team Win":"1"},
						"players":[{"player_id":"p1","nickname":"AlphaOne","player_stats":{"Kills":"24","Deaths":"15","Assists":"4","Headshots":"12","ADR":"98.5"}}]
					}]
				}]
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client, err := New(Options{APIKey: "test-key", BaseURL: srv.URL, HTTPClient: srv.Client()})
	if err != nil {
		t.Fatal(err)
	}
	room, err := client.MatchRoom(context.Background(), "1-abc12345")
	if err != nil {
		t.Fatalf("MatchRoom error = %v", err)
	}
	if room.Status != "FINISHED" || room.Map != "de_mirage" {
		t.Fatalf("got status=%q map=%q", room.Status, room.Map)
	}
	if room.DemoURL != "https://demos-europe-west.faceit-cdn.net/cs2/1-abc12345-1-1.dem.zst" {
		t.Fatalf("demo_url = %q", room.DemoURL)
	}
	if len(room.Teams) != 2 || room.Teams[0].Name != "Team Alpha" || *room.Teams[0].Score != 13 || !room.Teams[0].Won {
		t.Fatalf("unexpected teams = %+v", room.Teams)
	}
	p1 := room.Teams[0].Players[0]
	if p1.Kills != 24 || p1.Deaths != 15 || p1.KD != 1.6 || p1.HSPct != 50 {
		t.Fatalf("unexpected player stats = %+v", p1)
	}
}

func TestMatchRoomWithoutStatsAndNotFound(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/matches/1-live":
			_, _ = w.Write([]byte(`{"match_id":"1-live","game":"cs2","status":"ONGOING","teams":{"faction1":{"name":"A","roster":[]},"faction2":{"name":"B","roster":[]}}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client, err := New(Options{APIKey: "test-key", BaseURL: srv.URL, HTTPClient: srv.Client()})
	if err != nil {
		t.Fatal(err)
	}
	room, err := client.MatchRoom(context.Background(), "1-live")
	if err != nil {
		t.Fatalf("MatchRoom live error = %v", err)
	}
	if room.Status != "ONGOING" || room.DemoURL != "" {
		t.Fatalf("unexpected live room = %+v", room)
	}
	_, err = client.MatchRoom(context.Background(), "1-missing")
	if !errors.Is(err, ErrMatchNotFound) {
		t.Fatalf("got %v, want ErrMatchNotFound", err)
	}
}
