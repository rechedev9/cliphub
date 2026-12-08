package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestDescribeCoverCandidatesCleansVictimAndBuildsURLs(t *testing.T) {
	id := uuid.MustParse("11111111-1111-1111-1111-111111111111")
	idx := 0
	sec := 2.4
	out := describeCoverCandidates(tuiclient.CoverCandidates{
		JobID:         id,
		Variant:       "viral-60-clean",
		Name:          "seg-001",
		HasCover:      true,
		SelectedIndex: &idx,
		Candidates: []tuiclient.CoverCandidate{{
			Index:       0,
			Tick:        256,
			TimeSeconds: sec,
			Weapon:      "AK-47",
			Victim:      "donk\x00\n",
			Headshot:    true,
		}},
	}, "http://127.0.0.1:3000/", true)
	if len(out.Candidates) != 1 || out.Candidates[0].Victim != "donk" {
		t.Fatalf("candidates = %+v", out.Candidates)
	}
	wantPreview := "http://127.0.0.1:3000/api/demos/11111111-1111-1111-1111-111111111111/renders/viral-60-clean/covers/seg-001/candidates/0"
	if out.Candidates[0].PreviewURL != wantPreview {
		t.Fatalf("PreviewURL = %q, want %q", out.Candidates[0].PreviewURL, wantPreview)
	}
}

func TestThumbnailMCPToolsEndToEndWithMockOrchestrator(t *testing.T) {
	jobID := uuid.MustParse("11111111-1111-1111-1111-111111111111")
	selected := 0
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/jobs/"+jobID.String()+"/renders/viral-60-clean", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status": "ready",
			"videos": []string{"seg-001"},
		})
	})
	var gotTemplate, gotTitle string
	mux.HandleFunc("GET /api/jobs/"+jobID.String()+"/renders/viral-60-clean/covers/seg-001/thumbnail", func(w http.ResponseWriter, r *http.Request) {
		gotTemplate = r.URL.Query().Get("template")
		gotTitle = r.URL.Query().Get("title")
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write([]byte("jpeg-1280x720"))
	})
	mux.HandleFunc("GET /api/jobs/"+jobID.String()+"/renders/viral-60-clean/covers/seg-001/candidates", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"job_id":         jobID,
			"variant":        "viral-60-clean",
			"name":           "seg-001",
			"has_cover":      true,
			"selected_index": selected,
			"candidates": []map[string]any{
				{"index": 0, "tick": 100, "time_seconds": 1.2, "weapon": "AK-47", "victim": "ropz"},
				{"index": 1, "tick": 220, "time_seconds": 3.1, "weapon": "AWP", "victim": "m0NESY", "headshot": true},
			},
		})
	})
	mux.HandleFunc("POST /api/jobs/"+jobID.String()+"/renders/viral-60-clean/covers/select", func(w http.ResponseWriter, _ *http.Request) {
		selected = 1
		_ = json.NewEncoder(w).Encode(map[string]any{
			"job_id":                jobID,
			"variant":               "viral-60-clean",
			"name":                  "seg-001",
			"has_cover":             true,
			"selected_index":        1,
			"selected_time_seconds": 3.1,
			"cover_updated_at":      "2026-12-08T18:00:00Z",
			"candidates":            []any{},
		})
	})
	t.Setenv("CLIPHUB_WEB_ORIGIN", "http://127.0.0.1:3000")
	cs := serveTools(t, mux, registerVideoTools)

	var framesOut listThumbnailFramesOut
	callTool(t, cs, "list_thumbnail_frames", map[string]any{
		"job_id":  jobID.String(),
		"variant": "viral-60-clean",
	}, &framesOut)
	if len(framesOut.Candidates) != 2 || framesOut.Candidates[1].Victim != "m0NESY" {
		t.Fatalf("list_thumbnail_frames = %+v", framesOut)
	}

	var selOut selectVideoCoverOut
	callTool(t, cs, "select_video_cover", map[string]any{
		"job_id":     jobID.String(),
		"variant":    "viral-60-clean",
		"kill_index": 1,
	}, &selOut)
	if selOut.SelectedIndex == nil || *selOut.SelectedIndex != 1 {
		t.Fatalf("select_video_cover = %+v", selOut)
	}
	if !strings.Contains(selOut.URL, "/covers/seg-001?v=") {
		t.Fatalf("unexpected URL = %q", selOut.URL)
	}

	outPath := filepath.Join(t.TempDir(), "thumb.jpg")
	var expOut exportThumbnailOut
	callTool(t, cs, "export_thumbnail", map[string]any{
		"job_id":  jobID.String(),
		"variant": "viral-60-clean",
		"path":    outPath,
	}, &expOut)
	if expOut.Width != 1280 || expOut.Height != 720 || expOut.Bytes != len("jpeg-1280x720") {
		t.Fatalf("export_thumbnail = %+v", expOut)
	}
	got, err := os.ReadFile(outPath)
	if err != nil || string(got) != "jpeg-1280x720" {
		t.Fatalf("written file = %q, err = %v", string(got), err)
	}
	if gotTemplate != "" || gotTitle != "" {
		t.Fatalf("default template/title = %q/%q, want empty", gotTemplate, gotTitle)
	}

	editorialPath := filepath.Join(t.TempDir(), "thumb-editorial.jpg")
	var editorialOut exportThumbnailOut
	callTool(t, cs, "export_thumbnail", map[string]any{
		"job_id":   jobID.String(),
		"variant":  "viral-60-clean",
		"path":     editorialPath,
		"template": "editorial",
		"title":    "ACE EN MIRAGE",
	}, &editorialOut)
	if editorialOut.Template != "editorial" || gotTemplate != "editorial" || gotTitle != "ACE EN MIRAGE" {
		t.Fatalf("editorial export = %+v, query=%q/%q", editorialOut, gotTemplate, gotTitle)
	}
}
