package httpapi

import (
	"net/http"
	"reflect"
	"testing"

	"github.com/rechedev9/cliphub/internal/channelstyle"
	"github.com/rechedev9/cliphub/internal/store"
)

func TestChannelStyleGetAndPut(t *testing.T) {
	env := newLibraryTestEnv(t)
	env.h.channelStyle = store.NewMemoryChannelStyleRepository()
	var initial channelstyle.Style
	env.json(http.MethodGet, "/api/channel-style", nil, http.StatusOK, &initial)
	if initial.Configured() || !initial.UpdatedAt.IsZero() {
		t.Fatalf("unsaved style = %+v; want empty default", initial)
	}
	payload := map[string]any{
		"short": map[string]any{
			"variant":           "clean-pov-60",
			"kill_effect":       "velocity",
			"transition":        "whip",
			"centered_killfeed": true,
			"vertical_hud":      true,
			"vertical_hud_theme": "arena",
			"brand_watermark":   true,
			"overlay_language":  "en",
		},
		"music": map[string]any{
			"song_id":      "phonk-01",
			"song_title":   "Night Drive",
			"music_volume": 85,
			"game_volume":  0,
		},
		"full_demo": map[string]any{
			"hud_theme_id":        "arena",
			"overlay_design":      "hud",
			"halftime_scoreboard": true,
			"subscribe_button":    true,
			"opening_hook":        true,
		},
	}
	var saved channelstyle.Style
	env.json(http.MethodPut, "/api/channel-style", payload, http.StatusOK, &saved)
	if !saved.UseBrandKit || saved.UpdatedAt.IsZero() || saved.Short == nil || saved.Music == nil || saved.FullDemo == nil {
		t.Fatalf("saved = %+v", saved)
	}
	if *saved.Music.GameVolume != 0 {
		t.Fatalf("game volume = %d, want 0", *saved.Music.GameVolume)
	}
	var fetched channelstyle.Style
	env.json(http.MethodGet, "/api/channel-style", nil, http.StatusOK, &fetched)
	if !reflect.DeepEqual(fetched, saved) {
		t.Fatalf("fetched = %+v, want %+v", fetched, saved)
	}
	for _, bad := range []map[string]any{
		{"short": map[string]any{"variant": "gameplay-pov-60"}},
		{"short": map[string]any{"variant": "full-hud-60", "vertical_hud": true}},
		{"short": map[string]any{"brand_banner": true, "keydrop_style": "classic"}},
		{"full_demo": map[string]any{"hud_theme_id": "native", "cliphub_radar": true}},
		{"unknown_field": true},
	} {
		env.json(http.MethodPut, "/api/channel-style", bad, http.StatusBadRequest, nil)
	}
}
