package main

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestListVideosReportsPictureDefectsOfDeliveredVideos(t *testing.T) {
	mux := http.NewServeMux()
	for path, body := range map[string]string{
		"/healthz": "ok",
		"GET /api/jobs/" + waitJobID + "/cinematic":              `{}`,
		"GET /api/presets":                                       `{"default":"viral-60-clean","presets":[{"name":"viral-60-clean"}]}`,
		"GET /api/jobs/" + waitJobID:                             `{"status":"recorded"}`,
		"GET /api/jobs/" + waitJobID + "/renders/viral-60-clean": `{"status":"ready","videos":["seg-001"],"warnings":["quality seg-001: unexpected_output_resolution","segment seg-001 picture black for 3.000s from 2.000s (180 dark frames); the capture did not draw the game"]}`,
	} {
		mux.HandleFunc(path, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(body)) })
	}
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s := closedStudio(t)
	t.Setenv("ORCHESTRATOR_URL", srv.URL)
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	registerTools(server, s)
	cs := connectWith(t, server, nil)

	var out listVideosOut
	callTool(t, cs, "list_videos", map[string]any{"job_id": waitJobID}, &out)

	want := []string{"viral-60-clean: segment seg-001 picture black for 3.000s from 2.000s (180 dark frames); the capture did not draw the game"}
	if !slices.Equal(out.PictureDefects, want) || len(out.Videos) != 1 {
		t.Fatalf("list_videos = %+v, want the video with %q", out, want)
	}
}
