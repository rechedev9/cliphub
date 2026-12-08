package channelstyle

import (
	"testing"

	"github.com/google/uuid"
)

func TestCleanShortStyleValidatesAndNormalizes(t *testing.T) {
	style := Style{
		Short: &ShortStyle{
			Variant:          "viral-60-clean",
			KillEffect:       "shake",
			Transition:       "whip",
			PreRollSeconds:   3,
			VerticalHUD:      true,
			VerticalHUDTheme: "arena",
			Radar:            true,
			RadarOpacity:     0.9,
			OverlayLanguage:  "es",
			BrandWatermark:   true,
		},
	}
	cleaned, err := style.Clean()
	if err != nil {
		t.Fatalf("Clean: %v", err)
	}
	if !cleaned.UseBrandKit {
		t.Error("UseBrandKit should be true when brand_watermark is enabled")
	}
	if !cleaned.Short.CenteredKillfeed {
		t.Error("vertical_hud should enforce centered_killfeed")
	}
	if cleaned.Short.PreRollSeconds != 0 || cleaned.Short.RadarOpacity != 0 || cleaned.Short.OverlayLanguage != "" {
		t.Errorf("defaults were not normalized: %+v", cleaned.Short)
	}
}

func TestCleanRejectsIncompatibleCombinations(t *testing.T) {
	cases := map[string]Style{
		"landscape preset in short": {Short: &ShortStyle{Variant: "gameplay-pov-60"}},
		"vertical hud with full hud":  {Short: &ShortStyle{Variant: "full-hud-60", VerticalHUD: true}},
		"radar with full hud":         {Short: &ShortStyle{Variant: "full-hud-60", Radar: true}},
		"both banners":                {Short: &ShortStyle{BrandBanner: true, KeyDropStyle: "classic"}},
		"end card and stats card":     {Short: &ShortStyle{EndCard: "carta", StatsCard: true}},
		"subtitles without comms":     {Short: &ShortStyle{Subtitles: true}},
		"native hud with radar":       {FullDemo: &FullDemoStyle{HUDThemeID: NativeHUDID, CliphubRadar: true}},
		"bad hud uuid":                {FullDemo: &FullDemoStyle{HUDThemeID: "not-a-uuid"}},
		"bad overlay design":          {FullDemo: &FullDemoStyle{OverlayDesign: "faceit-orange"}},
		"music volume out of range":   {Music: &MusicStyle{MusicVolume: new(3)}},
		"full demo subtitles no voice": {FullDemo: &FullDemoStyle{TeamVoices: new(false), Subtitles: true}},
	}
	for name, s := range cases {
		if _, err := s.Clean(); err == nil {
			t.Errorf("%s: expected validation error", name)
		}
	}
}

func TestCleanFullDemoAcceptsCustomHUDUUIDAndZeroGains(t *testing.T) {
	id := uuid.NewString()
	style := Style{
		Music: &MusicStyle{SongID: "track-1", MusicVolume: new(50), GameVolume: new(0)},
		FullDemo: &FullDemoStyle{
			HUDThemeID:   id,
			OverlayDesign: "hud",
			SecondCamera: true,
			VoiceGain:    new(0.0),
			GameGain:     new(1.5),
		},
	}
	cleaned, err := style.Clean()
	if err != nil {
		t.Fatalf("Clean: %v", err)
	}
	if *cleaned.Music.GameVolume != 0 {
		t.Errorf("game volume = %d, want 0", *cleaned.Music.GameVolume)
	}
	if *cleaned.FullDemo.VoiceGain != 0 || cleaned.FullDemo.SecondCameraMax != DefaultSecondCamMax {
		t.Errorf("full demo = %+v", cleaned.FullDemo)
	}
	if !*cleaned.FullDemo.TransitionsEnabled || !*cleaned.FullDemo.TeamVoices {
		t.Errorf("defaults not populated: %+v", cleaned.FullDemo)
	}
}
