package channelstyle

import (
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/keydropbanner"
	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/playercard"
	"github.com/rechedev9/cliphub/internal/radaroverlay"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

const (
	NativeHUDID         = "native"
	MaxBookendTextBytes = 80
	MinMusicVolume      = 5
	DefaultMusicVolume  = 100
	DefaultGameVolume   = 70
	DefaultVoiceGain    = 1.1
	DefaultGameGain     = 1.0
	MaxGain             = 2.0
	DefaultSecondCamMax = 5
	MaxSecondCamWindows = 10
)

type Style struct {
	UseBrandKit bool           `json:"use_brand_kit,omitempty"`
	Short       *ShortStyle    `json:"short,omitempty"`
	Music       *MusicStyle    `json:"music,omitempty"`
	FullDemo    *FullDemoStyle `json:"full_demo,omitempty"`
	UpdatedAt   time.Time      `json:"updated_at,omitzero"`
}

type ShortStyle struct {
	Variant           string   `json:"variant,omitempty"`
	KillEffect        string   `json:"kill_effect,omitempty"`
	Transition        string   `json:"transition,omitempty"`
	PreRollSeconds    int      `json:"pre_roll_seconds,omitempty"`
	Intro             bool     `json:"intro"`
	Outro             bool     `json:"outro"`
	IntroText         string   `json:"intro_text,omitempty"`
	OutroText         string   `json:"outro_text,omitempty"`
	HookText          bool     `json:"hook_text"`
	KillCounter       bool     `json:"kill_counter"`
	CenteredKillfeed  bool     `json:"centered_killfeed"`
	VerticalHUD       bool     `json:"vertical_hud"`
	VerticalHUDTheme  string   `json:"vertical_hud_theme,omitempty"`
	Radar             bool     `json:"radar"`
	RadarPosition     string   `json:"radar_position,omitempty"`
	RadarSize         string   `json:"radar_size,omitempty"`
	RadarOpacity      float64  `json:"radar_opacity,omitempty"`
	PlayBadges        bool     `json:"play_badges"`
	WinProbability    bool     `json:"win_probability"`
	PlayerLabels      bool     `json:"player_labels"`
	GrenadeTrails     bool     `json:"grenade_trails"`
	StatsCard         bool     `json:"stats_card"`
	OpeningCard       string   `json:"opening_card,omitempty"`
	EndCard           string   `json:"end_card,omitempty"`
	CoverCard         string   `json:"cover_card,omitempty"`
	CoverStrategy     string   `json:"cover_strategy,omitempty"`
	Capture120FPS     bool     `json:"capture_120fps,omitempty"`
	ImpactSound       bool     `json:"impact_sound,omitempty"`
	VictimReplay      bool     `json:"victim_replay"`
	VictimReplaySpeed float64  `json:"victim_replay_speed,omitempty"`
	VoiceComms        bool     `json:"voice_comms"`
	Subtitles         bool     `json:"subtitles"`
	BrandWatermark    bool     `json:"brand_watermark"`
	BrandBanner       bool     `json:"brand_banner"`
	SubscribeBanner   bool     `json:"subscribe_banner"`
	KeyDropFamily     string   `json:"keydrop_family,omitempty"`
	KeyDropStyle      string   `json:"keydrop_style,omitempty"`
	KeyDropCode       string   `json:"keydrop_code,omitempty"`
	KeyDropStartSec   *float64 `json:"keydrop_start_seconds,omitempty"`
	KeyDropEndSec     *float64 `json:"keydrop_end_seconds,omitempty"`
	OverlayLanguage   string   `json:"overlay_language,omitempty"`
}

type MusicStyle struct {
	SongID      string `json:"song_id,omitempty"`
	SongTitle   string `json:"song_title,omitempty"`
	MusicVolume *int   `json:"music_volume,omitempty"`
	GameVolume  *int   `json:"game_volume,omitempty"`
}

type FullDemoStyle struct {
	HUDThemeID         string   `json:"hud_theme_id,omitempty"`
	CompactHeader      bool     `json:"compact_header"`
	HideLoadout        bool     `json:"hide_loadout"`
	RoundWinBanner     bool     `json:"round_win_banner"`
	WinProbability     bool     `json:"win_probability"`
	CliphubRadar       bool     `json:"cliphub_radar"`
	TrueView           bool     `json:"trueview"`
	OverlayDesign      string   `json:"overlay_design,omitempty"`
	HalftimeScoreboard bool     `json:"halftime_scoreboard"`
	SubscribeButton    bool     `json:"subscribe_button"`
	OpeningHook        bool     `json:"opening_hook"`
	SecondCamera       bool     `json:"second_camera"`
	SecondCameraMax    int      `json:"second_camera_max,omitempty"`
	BrandWatermark     bool     `json:"brand_watermark"`
	BrandBanner        bool     `json:"brand_banner"`
	TransitionsEnabled *bool    `json:"transitions_enabled,omitempty"`
	TeamVoices         *bool    `json:"team_voices,omitempty"`
	VoiceGain          *float64 `json:"voice_gain,omitempty"`
	GameGain           *float64 `json:"game_gain,omitempty"`
	Subtitles          bool     `json:"subtitles"`
}

func Default() Style {
	return Style{}
}

func (s Style) Copy() Style {
	out := s
	if s.Short != nil {
		short := s.Short.Copy()
		out.Short = &short
	}
	if s.Music != nil {
		music := s.Music.Copy()
		out.Music = &music
	}
	if s.FullDemo != nil {
		fd := s.FullDemo.Copy()
		out.FullDemo = &fd
	}
	return out
}

func (s ShortStyle) Copy() ShortStyle {
	out := s
	if s.KeyDropStartSec != nil {
		v := *s.KeyDropStartSec
		out.KeyDropStartSec = &v
	}
	if s.KeyDropEndSec != nil {
		v := *s.KeyDropEndSec
		out.KeyDropEndSec = &v
	}
	return out
}

func (m MusicStyle) Copy() MusicStyle {
	out := m
	if m.MusicVolume != nil {
		v := *m.MusicVolume
		out.MusicVolume = &v
	}
	if m.GameVolume != nil {
		v := *m.GameVolume
		out.GameVolume = &v
	}
	return out
}

func (f FullDemoStyle) Copy() FullDemoStyle {
	out := f
	if f.TransitionsEnabled != nil {
		v := *f.TransitionsEnabled
		out.TransitionsEnabled = &v
	}
	if f.TeamVoices != nil {
		v := *f.TeamVoices
		out.TeamVoices = &v
	}
	if f.VoiceGain != nil {
		v := *f.VoiceGain
		out.VoiceGain = &v
	}
	if f.GameGain != nil {
		v := *f.GameGain
		out.GameGain = &v
	}
	return out
}

func (s Style) Configured() bool {
	return s.Short != nil || s.Music != nil || s.FullDemo != nil
}

func (s Style) Clean() (Style, error) {
	out := s.Copy()
	if out.Short != nil {
		cleaned, err := out.Short.clean()
		if err != nil {
			return Style{}, err
		}
		out.Short = &cleaned
		if cleaned.BrandWatermark || cleaned.BrandBanner || cleaned.SubscribeBanner {
			out.UseBrandKit = true
		}
	}
	if out.Music != nil {
		cleaned, err := out.Music.clean()
		if err != nil {
			return Style{}, err
		}
		out.Music = &cleaned
	}
	if out.FullDemo != nil {
		cleaned, err := out.FullDemo.clean()
		if err != nil {
			return Style{}, err
		}
		out.FullDemo = &cleaned
		if cleaned.BrandWatermark || cleaned.BrandBanner || cleaned.SubscribeButton {
			out.UseBrandKit = true
		}
	}
	return out, nil
}

func (s ShortStyle) clean() (ShortStyle, error) {
	out := s.Copy()
	out.Variant = strings.TrimSpace(out.Variant)
	if out.Variant != "" {
		preset, ok := editor.PresetByName(out.Variant)
		if !ok || preset.Width > preset.Height {
			return ShortStyle{}, fmt.Errorf("unknown Short preset %q", out.Variant)
		}
	}
	if out.KillEffect == "" {
		out.KillEffect = renderplan.KillEffectPunchIn
	}
	switch out.KillEffect {
	case renderplan.KillEffectClean, renderplan.KillEffectPunchIn, renderplan.KillEffectVelocity, renderplan.KillEffectFreezeFlash, renderplan.KillEffectShake, renderplan.KillEffectGlitch:
	default:
		return ShortStyle{}, fmt.Errorf("unknown kill effect %q", out.KillEffect)
	}
	if out.Transition == "" {
		out.Transition = renderplan.TransitionFlash
	}
	switch out.Transition {
	case renderplan.TransitionCut, renderplan.TransitionFlash, renderplan.TransitionWhip, renderplan.TransitionDip, renderplan.TransitionGlitch, renderplan.TransitionZoomWhip:
	default:
		return ShortStyle{}, fmt.Errorf("unknown transition %q", out.Transition)
	}
	if out.PreRollSeconds == renderplan.DefaultPreRollSeconds {
		out.PreRollSeconds = 0
	}
	if err := renderplan.ValidatePreRoll(out.PreRollSeconds); err != nil {
		return ShortStyle{}, err
	}
	out.IntroText = strings.TrimSpace(out.IntroText)
	out.OutroText = strings.TrimSpace(out.OutroText)
	if len(out.IntroText) > MaxBookendTextBytes || strings.ContainsFunc(out.IntroText, unicode.IsControl) {
		return ShortStyle{}, fmt.Errorf("intro_text must be one line of at most %d bytes", MaxBookendTextBytes)
	}
	if len(out.OutroText) > MaxBookendTextBytes || strings.ContainsFunc(out.OutroText, unicode.IsControl) {
		return ShortStyle{}, fmt.Errorf("outro_text must be one line of at most %d bytes", MaxBookendTextBytes)
	}
	out.VerticalHUDTheme = strings.ToLower(strings.TrimSpace(out.VerticalHUDTheme))
	if out.VerticalHUD {
		out.CenteredKillfeed = true
		if out.Variant == editor.PresetFullHUD60 {
			return ShortStyle{}, fmt.Errorf("vertical_hud is not compatible with preset %s", editor.PresetFullHUD60)
		}
		if out.VerticalHUDTheme != "" {
			if err := customhud.ValidateTheme(out.VerticalHUDTheme); err != nil {
				return ShortStyle{}, err
			}
		}
	} else {
		out.VerticalHUDTheme = ""
	}
	if out.Radar {
		if out.Variant == editor.PresetFullHUD60 {
			return ShortStyle{}, fmt.Errorf("radar is not compatible with preset %s", editor.PresetFullHUD60)
		}
		out.RadarPosition = strings.ToLower(strings.TrimSpace(out.RadarPosition))
		out.RadarSize = strings.ToLower(strings.TrimSpace(out.RadarSize))
		if err := radaroverlay.ValidatePosition(out.RadarPosition); err != nil {
			return ShortStyle{}, err
		}
		if err := radaroverlay.ValidateSize(out.RadarSize); err != nil {
			return ShortStyle{}, err
		}
		if math.IsNaN(out.RadarOpacity) || math.IsInf(out.RadarOpacity, 0) {
			return ShortStyle{}, fmt.Errorf("radar_opacity must be finite")
		}
		if err := radaroverlay.ValidateOpacity(out.RadarOpacity); err != nil {
			return ShortStyle{}, err
		}
		if out.RadarOpacity == radaroverlay.DefaultOpacity {
			out.RadarOpacity = 0
		}
	} else {
		out.RadarPosition, out.RadarSize, out.RadarOpacity = "", "", 0
	}
	if out.CoverStrategy == "" {
		out.CoverStrategy = renderplan.CoverStrategyGenerated
	}
	switch out.CoverStrategy {
	case renderplan.CoverStrategyGenerated, renderplan.CoverStrategyNone:
	default:
		return ShortStyle{}, fmt.Errorf("unknown cover strategy %q", out.CoverStrategy)
	}
	out.OpeningCard = strings.ToLower(strings.TrimSpace(out.OpeningCard))
	out.EndCard = strings.ToLower(strings.TrimSpace(out.EndCard))
	out.CoverCard = strings.ToLower(strings.TrimSpace(out.CoverCard))
	for _, slot := range []struct{ name, id string }{{"opening_card", out.OpeningCard}, {"end_card", out.EndCard}, {"cover_card", out.CoverCard}} {
		if slot.id != "" {
			if _, ok := playercard.Lookup(slot.id); !ok {
				return ShortStyle{}, fmt.Errorf("unknown %s %q", slot.name, slot.id)
			}
		}
	}
	if out.EndCard != "" && out.StatsCard {
		return ShortStyle{}, fmt.Errorf("end_card and stats_card cannot both be enabled")
	}
	if out.CoverCard != "" && out.CoverStrategy == renderplan.CoverStrategyNone {
		return ShortStyle{}, fmt.Errorf("cover_card requires cover_strategy %s", renderplan.CoverStrategyGenerated)
	}
	if !out.VictimReplay {
		out.VictimReplaySpeed = 0
	} else {
		if math.IsNaN(out.VictimReplaySpeed) || math.IsInf(out.VictimReplaySpeed, 0) {
			return ShortStyle{}, fmt.Errorf("victim_replay_speed must be finite")
		}
		if out.VictimReplaySpeed == renderplan.DefaultVictimReplaySpeed {
			out.VictimReplaySpeed = 0
		}
		if out.VictimReplaySpeed != 0 && !slices.Contains(renderplan.VictimReplaySpeeds, out.VictimReplaySpeed) {
			return ShortStyle{}, fmt.Errorf("victim_replay_speed must be 0.25, 0.5 or 1")
		}
	}
	if out.Subtitles && !out.VoiceComms {
		return ShortStyle{}, fmt.Errorf("subtitles require voice_comms")
	}
	out.KeyDropFamily = keydropbanner.NormalizeFamily(out.KeyDropFamily)
	out.KeyDropStyle = strings.ToLower(strings.TrimSpace(out.KeyDropStyle))
	out.KeyDropCode = strings.ToUpper(strings.TrimSpace(out.KeyDropCode))
	if out.KeyDropStyle != "" {
		if out.BrandBanner {
			return ShortStyle{}, fmt.Errorf("brand_banner and affiliate banner cannot both be enabled")
		}
		if out.KeyDropFamily == "" {
			out.KeyDropFamily = keydropbanner.FamilyKeyDrop
		}
		if err := keydropbanner.ValidateFamily(out.KeyDropFamily); err != nil {
			return ShortStyle{}, err
		}
		if err := keydropbanner.ValidateStyle(out.KeyDropFamily, out.KeyDropStyle); err != nil {
			return ShortStyle{}, err
		}
		if out.KeyDropCode != "" {
			if err := keydropbanner.ValidateCode(out.KeyDropCode); err != nil {
				return ShortStyle{}, err
			}
		}
		if out.KeyDropStartSec != nil && (math.IsNaN(*out.KeyDropStartSec) || math.IsInf(*out.KeyDropStartSec, 0) || *out.KeyDropStartSec < 0) {
			return ShortStyle{}, fmt.Errorf("keydrop_start_seconds must be >= 0")
		}
		if out.KeyDropEndSec != nil && (math.IsNaN(*out.KeyDropEndSec) || math.IsInf(*out.KeyDropEndSec, 0) || *out.KeyDropEndSec <= 0) {
			return ShortStyle{}, fmt.Errorf("keydrop_end_seconds must be > 0")
		}
		if out.KeyDropStartSec != nil && out.KeyDropEndSec != nil && *out.KeyDropEndSec <= *out.KeyDropStartSec {
			return ShortStyle{}, fmt.Errorf("keydrop_end_seconds must be greater than keydrop_start_seconds")
		}
	} else {
		out.KeyDropFamily = ""
		out.KeyDropStartSec = nil
		out.KeyDropEndSec = nil
	}
	lang, err := overlaylang.Parse(out.OverlayLanguage)
	if err != nil {
		return ShortStyle{}, err
	}
	if lang == overlaylang.Spanish {
		out.OverlayLanguage = ""
	} else {
		out.OverlayLanguage = string(lang)
	}
	return out, nil
}

func (m MusicStyle) clean() (MusicStyle, error) {
	out := m.Copy()
	out.SongID = strings.TrimSpace(out.SongID)
	out.SongTitle = strings.TrimSpace(out.SongTitle)
	if out.SongID == "" {
		out.SongTitle = ""
	}
	if out.MusicVolume == nil {
		v := DefaultMusicVolume
		out.MusicVolume = &v
	} else if *out.MusicVolume < MinMusicVolume || *out.MusicVolume > 100 {
		return MusicStyle{}, fmt.Errorf("music_volume must be between %d and 100", MinMusicVolume)
	}
	if out.GameVolume == nil {
		v := DefaultGameVolume
		out.GameVolume = &v
	} else if *out.GameVolume < 0 || *out.GameVolume > 100 {
		return MusicStyle{}, fmt.Errorf("game_volume must be between 0 and 100")
	}
	return out, nil
}

func (f FullDemoStyle) clean() (FullDemoStyle, error) {
	out := f.Copy()
	out.HUDThemeID = strings.TrimSpace(out.HUDThemeID)
	if out.HUDThemeID != "" && out.HUDThemeID != NativeHUDID {
		if _, ok := customhud.Lookup(out.HUDThemeID); !ok {
			parsed, err := uuid.Parse(out.HUDThemeID)
			if err != nil || parsed == uuid.Nil || parsed.String() != out.HUDThemeID {
				return FullDemoStyle{}, fmt.Errorf("hud_theme_id must be native, a catalog HUD id, or a custom HUD UUID")
			}
		}
	}
	if out.HUDThemeID == NativeHUDID {
		if out.CliphubRadar {
			return FullDemoStyle{}, fmt.Errorf("cliphub_radar requires a custom HUD")
		}
		out.CompactHeader = false
		out.HideLoadout = false
		out.RoundWinBanner = false
		out.WinProbability = false
	}
	out.OverlayDesign = strings.ToLower(strings.TrimSpace(out.OverlayDesign))
	if out.OverlayDesign == "" {
		out.OverlayDesign = recapplan.OverlayThemeNeon
	}
	switch out.OverlayDesign {
	case recapplan.OverlayThemeNeon, recapplan.OverlayThemeHUD:
	default:
		return FullDemoStyle{}, fmt.Errorf("overlay_design must be %s or %s", recapplan.OverlayThemeNeon, recapplan.OverlayThemeHUD)
	}
	if !out.SecondCamera {
		out.SecondCameraMax = 0
	} else {
		if out.SecondCameraMax == 0 {
			out.SecondCameraMax = DefaultSecondCamMax
		}
		if out.SecondCameraMax < 1 || out.SecondCameraMax > MaxSecondCamWindows {
			return FullDemoStyle{}, fmt.Errorf("second_camera_max must be between 1 and %d", MaxSecondCamWindows)
		}
	}
	if out.TransitionsEnabled == nil {
		v := true
		out.TransitionsEnabled = &v
	}
	if out.TeamVoices == nil {
		v := true
		out.TeamVoices = &v
	}
	if out.Subtitles && !*out.TeamVoices {
		return FullDemoStyle{}, fmt.Errorf("subtitles require team_voices")
	}
	if out.VoiceGain == nil {
		v := DefaultVoiceGain
		out.VoiceGain = &v
	} else if math.IsNaN(*out.VoiceGain) || math.IsInf(*out.VoiceGain, 0) || *out.VoiceGain < 0 || *out.VoiceGain > MaxGain {
		return FullDemoStyle{}, fmt.Errorf("voice_gain must be between 0 and %g", MaxGain)
	}
	if out.GameGain == nil {
		v := DefaultGameGain
		out.GameGain = &v
	} else if math.IsNaN(*out.GameGain) || math.IsInf(*out.GameGain, 0) || *out.GameGain < 0 || *out.GameGain > MaxGain {
		return FullDemoStyle{}, fmt.Errorf("game_gain must be between 0 and %g", MaxGain)
	}
	return out, nil
}
