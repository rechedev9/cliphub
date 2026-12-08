package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/channelstyle"
	"github.com/rechedev9/cliphub/internal/store"
)

func TestChannelStyleToolsAndGenerateWithChannelStyle(t *testing.T) {
	repo := store.NewMemoryChannelStyleRepository()
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /api/songs", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"songs":[{"id":"phonk-01","title":"Night Drive","artist":"Neon","durationSec":120}]}`))
	})
	mux.HandleFunc("GET /api/presets", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"default":"viral-60-clean","presets":[{"name":"viral-60-clean","label":"Kill Feed"},{"name":"clean-pov-60","label":"Clean POV"},{"name":"full-hud-60","label":"Full HUD"}]}`))
	})
	mux.HandleFunc("GET /api/channel-style", func(w http.ResponseWriter, r *http.Request) {
		style, err := repo.GetChannelStyle(r.Context())
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_ = json.NewEncoder(w).Encode(style)
	})
	mux.HandleFunc("PUT /api/channel-style", func(w http.ResponseWriter, r *http.Request) {
		var in channelstyle.Style
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		saved, err := repo.SaveChannelStyle(r.Context(), in)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(saved)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	s := closedStudio(t)
	t.Setenv("ORCHESTRATOR_URL", srv.URL)
	server := mcp.NewServer(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	registerChannelStyleTools(server, s)
	serverT, clientT := mcp.NewInMemoryTransports()
	ctx := context.Background()
	ss, err := server.Connect(ctx, serverT, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ss.Close() })
	cs, err := mcp.NewClient(&mcp.Implementation{Name: "client", Version: "0"}, nil).Connect(ctx, clientT, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = cs.Close() })

	res, err := cs.CallTool(ctx, &mcp.CallToolParams{Name: "get_channel_style"})
	if err != nil || res.IsError {
		t.Fatalf("get_channel_style: %v %+v", err, res)
	}
	saveRes, err := cs.CallTool(ctx, &mcp.CallToolParams{
		Name: "save_channel_style",
		Arguments: map[string]any{
			"short": map[string]any{
				"variant":           "clean-pov-60",
				"kill_effect":       "velocity",
				"transition":        "whip",
				"vertical_hud":      true,
				"vertical_hud_theme": "arena",
				"play_badges":       true,
				"brand_watermark":   true,
			},
			"music": map[string]any{
				"song_id":      "phonk-01",
				"music_volume": 75,
				"game_volume":  40,
			},
		},
	})
	if err != nil || saveRes.IsError {
		t.Fatalf("save_channel_style: %v %+v", err, saveRes)
	}

	c, err := s.client(ctx)
	if err != nil {
		t.Fatal(err)
	}
	merged, err := resolveShortLookWithStyle(ctx, c, shortLook{
		shortChoices: shortChoices{
			Style:      "channel",
			Transition: "cut",
		},
	})
	if err != nil {
		t.Fatalf("resolveShortLookWithStyle: %v", err)
	}
	req, err := merged.resolve()
	if err != nil {
		t.Fatalf("merged.resolve: %v", err)
	}
	preset, err := merged.catalogPreset(ctx, c)
	if err != nil {
		t.Fatalf("catalogPreset: %v", err)
	}
	if preset != "clean-pov-60" {
		t.Errorf("preset = %q, want clean-pov-60", preset)
	}
	if req.Edit.KillEffect != "velocity" || req.Edit.Transition != "cut" || !req.Edit.VerticalHUD || req.Edit.VerticalHUDTheme != "arena" || !req.Edit.PlayBadges || !req.Edit.BrandWatermark {
		t.Errorf("resolved edit = %+v", req.Edit)
	}
	if req.Music == nil || req.Music.Key != "phonk-01" || req.Music.Volume != 0.75 || req.Music.GameVolume == nil || *req.Music.GameVolume != 0.4 {
		t.Errorf("resolved music = %+v", req.Music)
	}

	muted, err := resolveShortLookWithStyle(ctx, c, shortLook{
		shortChoices: shortChoices{
			Style:     "channel",
			Music:     noneChoice,
			NativeHUD: new(true),
		},
	})
	if err != nil {
		t.Fatalf("override none/native: %v", err)
	}
	mutedReq, err := muted.resolve()
	if err != nil {
		t.Fatalf("muted.resolve: %v", err)
	}
	if mutedReq.Music != nil || mutedReq.Edit.VerticalHUD || !mutedReq.Edit.NativeHUD {
		t.Errorf("override failed: music=%+v edit=%+v", mutedReq.Music, mutedReq.Edit)
	}
}
