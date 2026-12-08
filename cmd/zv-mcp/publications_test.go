package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
)

func TestPublicationAndYouTubeMCPTools(t *testing.T) {
	pubID := uuid.NewString()
	jobID := uuid.NewString()
	now := time.Date(2026, 12, 8, 18, 30, 0, 0, time.UTC)
	views := int64(3200)
	avg := 58.2

	mux := http.NewServeMux()
	mux.HandleFunc("/api/videos/publications", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			_ = json.NewEncoder(w).Encode(map[string]any{
				"publications": []publications.Publication{{
					ID:        pubID,
					JobID:     jobID,
					Variant:   "viral-60-clean",
					Platform:  "youtube",
					RemoteID:  "dQw4w9WgXcQ",
					URL:       "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
					Title:     "Ace en Inferno",
					Status:    "published",
					ViewCount: &views,
					CreatedAt: now,
					UpdatedAt: now,
				}},
			})
		case http.MethodPost:
			var req publications.Publication
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			req.ID = pubID
			req.CreatedAt = now
			req.UpdatedAt = now
			_ = json.NewEncoder(w).Encode(req)
		default:
			http.Error(w, "method", http.StatusMethodNotAllowed)
		}
	})
	mux.HandleFunc("/api/videos/publications/"+pubID+"/refresh-stats", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(publications.Publication{
			ID:                pubID,
			JobID:             jobID,
			Variant:           "viral-60-clean",
			Platform:          "youtube",
			RemoteID:          "dQw4w9WgXcQ",
			URL:               "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
			Title:             "Ace en Inferno",
			Status:            "published",
			ViewCount:         &views,
			AvgViewPercentage: &avg,
			StatsUpdatedAt:    &now,
			CreatedAt:         now,
			UpdatedAt:         now,
		})
	})
	mux.HandleFunc("/api/youtube/status", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(youtubeoauth.Status{
			Connected:          true,
			ClientIDConfigured: true,
			ClientIDSource:     "settings",
			ChannelTitle:       "RecheCS",
		})
	})
	mux.HandleFunc("/api/youtube/connect", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(youtubeoauth.ConnectResult{
			AuthURL:     "https://accounts.google.com/o/oauth2/v2/auth?state=s",
			RedirectURI: "http://127.0.0.1:43210/oauth2/callback",
			ExpiresAt:   now.Add(5 * time.Minute),
		})
	})
	mux.HandleFunc("/api/youtube/disconnect", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(youtubeoauth.Status{Connected: false})
	})

	cs := serveTools(t, mux, registerVideoTools)

	var recorded publicationOut
	callTool(t, cs, "record_video_publication", map[string]any{
		"job_id":  jobID,
		"variant": "viral-60-clean",
		"url":     "https://youtu.be/dQw4w9WgXcQ",
		"title":   "Ace en Inferno",
	}, &recorded)
	if recorded.RemoteID != "dQw4w9WgXcQ" || recorded.Status != "published" {
		t.Fatalf("recorded = %+v", recorded)
	}

	var listed listPublicationsOut
	callTool(t, cs, "list_video_publications", map[string]any{"job_id": jobID}, &listed)
	if len(listed.Publications) != 1 || *listed.Publications[0].ViewCount != 3200 {
		t.Fatalf("listed = %+v", listed)
	}

	var refreshed publicationOut
	callTool(t, cs, "refresh_publication_stats", map[string]any{"id": pubID}, &refreshed)
	if refreshed.AvgViewPercentage == nil || *refreshed.AvgViewPercentage != 58.2 {
		t.Fatalf("refreshed = %+v", refreshed)
	}

	var st youtubeStatusOut
	callTool(t, cs, "youtube_status", map[string]any{}, &st)
	if !st.Connected || st.ChannelTitle != "RecheCS" {
		t.Fatalf("youtube_status = %+v", st)
	}

	var conn connectYouTubeOut
	callTool(t, cs, "connect_youtube", map[string]any{}, &conn)
	if !strings.Contains(conn.AuthURL, "accounts.google.com") {
		t.Fatalf("connect_youtube = %+v", conn)
	}

	callTool(t, cs, "disconnect_youtube", map[string]any{}, &st)
	if st.Connected {
		t.Fatalf("disconnect_youtube = %+v", st)
	}
}
