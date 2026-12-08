package store

import (
	"context"
	"reflect"
	"testing"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

func TestChannelStyleRepositoryContract(t *testing.T) {
	repos := map[string]ChannelStyleRepository{
		"memory": NewMemoryChannelStyleRepository(),
		"sqlite": NewSQLiteChannelStyleRepository(newTestSQLiteRepo(t).db),
	}
	for name, repo := range repos {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			if got, err := repo.GetChannelStyle(ctx); err != nil || !reflect.DeepEqual(got, channelstyle.Default()) {
				t.Fatalf("GetChannelStyle(unsaved) = %+v, %v; want default", got, err)
			}
			style := channelstyle.Style{
				Short: &channelstyle.ShortStyle{
					Variant:          "clean-pov-60",
					KillEffect:       "velocity",
					Transition:       "whip",
					VerticalHUD:      true,
					VerticalHUDTheme: "arena",
					CenteredKillfeed: true,
					BrandWatermark:   true,
					OverlayLanguage:  "en",
				},
				Music: &channelstyle.MusicStyle{
					SongID:      "phonk-01",
					SongTitle:   "Night Drive",
					MusicVolume: new(80),
					GameVolume:  new(50),
				},
				FullDemo: &channelstyle.FullDemoStyle{
					HUDThemeID:         "tournament",
					OverlayDesign:      "hud",
					HalftimeScoreboard: true,
					SubscribeButton:    true,
					OpeningHook:        true,
					BrandWatermark:     true,
				},
			}
			saved, err := repo.SaveChannelStyle(ctx, style)
			if err != nil || saved.UpdatedAt.IsZero() || !saved.UseBrandKit {
				t.Fatalf("SaveChannelStyle = %+v, %v", saved, err)
			}
			got, err := repo.GetChannelStyle(ctx)
			if err != nil || !reflect.DeepEqual(got, saved) {
				t.Fatalf("GetChannelStyle = %+v, %v; want %+v", got, err, saved)
			}
			got.Short.Variant = "mutated"
			*got.Music.MusicVolume = 10
			if again, _ := repo.GetChannelStyle(ctx); again.Short.Variant != "clean-pov-60" || *again.Music.MusicVolume != 80 {
				t.Fatalf("caller mutation reached store: %+v", again)
			}
			if _, err := repo.SaveChannelStyle(ctx, channelstyle.Style{Short: &channelstyle.ShortStyle{Variant: "gameplay-pov-60"}}); err == nil {
				t.Fatal("SaveChannelStyle accepted a landscape preset in Short")
			}
			if again, _ := repo.GetChannelStyle(ctx); again.Short.Variant != "clean-pov-60" {
				t.Fatalf("rejected save altered stored style: %+v", again)
			}
			cleared, err := repo.SaveChannelStyle(ctx, channelstyle.Default())
			if err != nil || cleared.Configured() {
				t.Fatalf("SaveChannelStyle(default) = %+v, %v", cleared, err)
			}
			if again, _ := repo.GetChannelStyle(ctx); again.Short != nil || again.Music != nil || again.FullDemo != nil || !again.UpdatedAt.Equal(cleared.UpdatedAt) {
				t.Fatalf("GetChannelStyle after clear = %+v", again)
			}
		})
	}
}
