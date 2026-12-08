package main

import (
	"net/http"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestGetFaceitMatchAndImportDemoURLTools(t *testing.T) {
	rec := &recorder{seen: map[string]string{}}
	mux := http.NewServeMux()
	rec.handle(mux, "GET /api/faceit/matches/{roomId}", `{"match":{"id":"1-abc12345","room_url":"https://www.faceit.com/en/cs2/room/1-abc12345","game":"cs2","region":"EU","competition":"FACEIT 5v5","status":"FINISHED","map":"de_mirage","demo_url":"https://demos.faceit-cdn.net/1-abc12345.dem.zst","demo_resource_urls":["https://demos.faceit-cdn.net/1-abc12345.dem.zst"],"teams":[{"key":"faction1","name":"Alpha","score":13,"won":true,"players":[{"player_id":"p1","nickname":"One","steam_id64":"76561198000000001","skill_level":10,"kills":22,"deaths":14,"assists":3,"adr":95.4,"kd":1.57,"hs_pct":50}]}]}}`)
	rec.handle(mux, "POST /api/demos/import-url", `{"id":"11111111-1111-4111-8111-111111111111","status":"queued","file_name":"1-abc12345.dem"}`)

	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) {
		registerFaceitRoomTools(server, s)
		registerDemoURLTools(server, s)
	})

	var room faceitMatchRoomOut
	callTool(t, cs, "get_faceit_match", map[string]any{"room_id": "1-abc12345"}, &room)
	if room.Status != "FINISHED" || room.Map != "de_mirage" || room.StudioPath != "/partidas/faceit/1-abc12345" {
		t.Fatalf("room = %+v", room)
	}
	if len(room.Teams) != 1 || room.Teams[0].Players[0].Nickname != "One" {
		t.Fatalf("teams = %+v", room.Teams)
	}
	toolFails(t, cs, "get_faceit_match", map[string]any{"room_id": "../bad"}, "room_id")

	var imported importDemoURLOut
	callTool(t, cs, "import_demo_url", map[string]any{"url": "https://demos.faceit-cdn.net/1-abc12345.dem.zst"}, &imported)
	if imported.JobID != "11111111-1111-4111-8111-111111111111" || imported.Status != "queued" || imported.StudioPath != "/shorts?job=11111111-1111-4111-8111-111111111111" {
		t.Fatalf("imported = %+v", imported)
	}
	toolFails(t, cs, "import_demo_url", map[string]any{"url": "http://example.com/demo.dem"}, "HTTPS")
	toolFails(t, cs, "import_demo_url", map[string]any{"url": "https://example.com/demo.dem", "target_steamid": "bad"}, "steamid")
}
