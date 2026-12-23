package main

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestListVideosReportsAudioDefectsOfDeliveredVideos(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /api/presets", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"default":"viral-60-clean","presets":[{"name":"viral-60-clean"}]}`))
	})
	mux.HandleFunc("GET /api/jobs/"+waitJobID, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"status":"recorded"}`))
	})
	mux.HandleFunc("GET /api/jobs/"+waitJobID+"/renders/viral-60-clean", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"status":"ready","videos":["seg-001"],"warnings":["quality seg-001: unexpected_output_resolution","audio defect: gap at 1.000s in video seg-001, first seen in final video"]}`))
	})
	mux.HandleFunc("GET /api/jobs/"+waitJobID+"/cinematic", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{}`)) })
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	s := closedStudio(t)
	t.Setenv("ORCHESTRATOR_URL", srv.URL)
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	registerTools(server, s)
	cs := connectWith(t, server, nil)

	var out listVideosOut
	callTool(t, cs, "list_videos", map[string]any{"job_id": waitJobID}, &out)

	want := []string{"viral-60-clean: audio defect: gap at 1.000s in video seg-001, first seen in final video"}
	if !slices.Equal(out.AudioDefects, want) || len(out.Videos) != 1 {
		t.Fatalf("list_videos = %+v, want the video with %q", out, want)
	}
}

func TestAudioDefectsSayWhenTheListIsCut(t *testing.T) {
	warnings := make([]string, maxAudioDefects+3)
	for i := range warnings {
		warnings[i] = "audio defect: could not check video seg-001"
	}
	got := audioDefects("viral-60-clean", warnings)
	if want := "viral-60-clean: audio defect: 3 more not listed"; len(got) != maxAudioDefects+1 || got[maxAudioDefects] != want {
		t.Fatalf("last of %d lines = %q, want %q", len(got), got[len(got)-1], want)
	}
}
