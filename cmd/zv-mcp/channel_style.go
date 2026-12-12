package main

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/channelstyle"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/tuiclient"
)

const channelStyleChoice = "channel"

type channelStyleOut struct {
	Configured  bool                        `json:"configured"`
	UseBrandKit bool                        `json:"use_brand_kit"`
	Short       *channelstyle.ShortStyle    `json:"short,omitempty"`
	Music       *channelstyle.MusicStyle    `json:"music,omitempty"`
	FullDemo    *channelstyle.FullDemoStyle `json:"full_demo,omitempty"`
	Summary     string                      `json:"summary"`
}

type saveChannelStyleIn struct {
	UseBrandKit   *bool                `json:"use_brand_kit,omitempty" jsonschema:"whether the channel style uses the saved brand kit"`
	Short         *saveShortStyleIn    `json:"short,omitempty" jsonschema:"Short appearance fields to merge into the saved Short style; omitted fields keep their saved values"`
	Music         *saveMusicStyleIn    `json:"music,omitempty" jsonschema:"Short music defaults to merge into the saved music style; omitted fields keep their saved values"`
	FullDemo      *saveFullDemoStyleIn `json:"full_demo,omitempty" jsonschema:"Full Demo style fields to merge into the saved Full Demo style; omitted fields keep their saved values"`
	ClearShort    bool                 `json:"clear_short,omitempty" jsonschema:"true removes the saved Short style"`
	ClearMusic    bool                 `json:"clear_music,omitempty" jsonschema:"true removes the saved music style"`
	ClearFullDemo bool                 `json:"clear_full_demo,omitempty" jsonschema:"true removes the saved Full Demo style"`
}

type saveShortStyleIn struct {
	Variant           *string  `json:"variant,omitempty" jsonschema:"Short preset name from list_presets, or none to clear"`
	KillEffect        *string  `json:"kill_effect,omitempty" jsonschema:"kill effect id from list_short_options"`
	Transition        *string  `json:"transition,omitempty" jsonschema:"transition id from list_short_options"`
	PreRollSeconds    *int     `json:"pre_roll_seconds,omitempty" jsonschema:"3, 5 or 8"`
	Intro             *bool    `json:"intro,omitempty"`
	Outro             *bool    `json:"outro,omitempty"`
	IntroText         *string  `json:"intro_text,omitempty"`
	OutroText         *string  `json:"outro_text,omitempty"`
	HookText          *bool    `json:"hook_text,omitempty"`
	KillCounter       *bool    `json:"kill_counter,omitempty"`
	CenteredKillfeed  *bool    `json:"centered_killfeed,omitempty"`
	VerticalHUD       *bool    `json:"vertical_hud,omitempty"`
	VerticalHUDTheme  *string  `json:"vertical_hud_theme,omitempty"`
	Radar             *bool    `json:"radar,omitempty"`
	RadarPosition     *string  `json:"radar_position,omitempty"`
	RadarSize         *string  `json:"radar_size,omitempty"`
	RadarOpacity      *int     `json:"radar_opacity_percent,omitempty" jsonschema:"40 to 100"`
	PlayBadges        *bool    `json:"play_badges,omitempty"`
	WinProbability    *bool    `json:"win_probability,omitempty"`
	PlayerLabels      *bool    `json:"player_labels,omitempty"`
	GrenadeTrails     *bool    `json:"grenade_trails,omitempty"`
	StatsCard         *bool    `json:"stats_card,omitempty"`
	OpeningCard       *string  `json:"opening_card,omitempty"`
	EndCard           *string  `json:"end_card,omitempty"`
	CoverCard         *string  `json:"cover_card,omitempty"`
	CoverStrategy     *string  `json:"cover_strategy,omitempty" jsonschema:"generated-gameplay or no-cover"`
	Capture120FPS     *bool    `json:"capture_120fps,omitempty" jsonschema:"record plays at 120 fps for smoother slow motion; output stays 60 fps; changing this needs a new capture"`
	ImpactSound       *bool    `json:"impact_sound,omitempty" jsonschema:"add short bass accents to kills in vertical Shorts"`
	VictimReplay      *bool    `json:"victim_replay,omitempty"`
	VictimReplaySpeed *float64 `json:"victim_replay_speed,omitempty" jsonschema:"0.25, 0.5 or 1"`
	VoiceComms        *bool    `json:"voice_comms,omitempty"`
	Subtitles         *bool    `json:"subtitles,omitempty"`
	BrandWatermark    *bool    `json:"brand_watermark,omitempty"`
	BrandBanner       *bool    `json:"brand_banner,omitempty"`
	SubscribeBanner   *bool    `json:"subscribe_banner,omitempty"`
	KeyDropFamily     *string  `json:"keydrop_family,omitempty"`
	KeyDropStyle      *string  `json:"keydrop_style,omitempty"`
	KeyDropCode       *string  `json:"keydrop_code,omitempty"`
	KeyDropStartSec   *float64 `json:"keydrop_start_seconds,omitempty"`
	KeyDropEndSec     *float64 `json:"keydrop_end_seconds,omitempty"`
	OverlayLanguage   *string  `json:"overlay_language,omitempty" jsonschema:"es or en"`
}

type saveMusicStyleIn struct {
	SongID      *string `json:"song_id,omitempty" jsonschema:"music track id from list_short_options, or none for no music"`
	MusicVolume *int    `json:"music_volume,omitempty" jsonschema:"5 to 100"`
	GameVolume  *int    `json:"game_volume,omitempty" jsonschema:"0 to 100"`
}

type saveFullDemoStyleIn struct {
	HUDThemeID         *string  `json:"hud_theme_id,omitempty" jsonschema:"catalog HUD id, own theme UUID from list_hud_themes, or native"`
	CompactHeader      *bool    `json:"compact_header,omitempty"`
	HideLoadout        *bool    `json:"hide_loadout,omitempty"`
	RoundWinBanner     *bool    `json:"round_win_banner,omitempty"`
	WinProbability     *bool    `json:"win_probability,omitempty"`
	CliphubRadar       *bool    `json:"cliphub_radar,omitempty"`
	TrueView           *bool    `json:"trueview,omitempty"`
	OverlayDesign      *string  `json:"overlay_design,omitempty" jsonschema:"neon-violet or hud"`
	HalftimeScoreboard *bool    `json:"halftime_scoreboard,omitempty"`
	SubscribeButton    *bool    `json:"subscribe_button,omitempty"`
	OpeningHook        *bool    `json:"opening_hook,omitempty"`
	SecondCamera       *bool    `json:"second_camera,omitempty"`
	SecondCameraMax    *int     `json:"second_camera_max,omitempty" jsonschema:"1 to 10"`
	BrandWatermark     *bool    `json:"brand_watermark,omitempty"`
	BrandBanner        *bool    `json:"brand_banner,omitempty"`
	TransitionsEnabled *bool    `json:"transitions_enabled,omitempty"`
	TeamVoices         *bool    `json:"team_voices,omitempty"`
	VoiceGain          *float64 `json:"voice_gain,omitempty" jsonschema:"0 to 2"`
	GameGain           *float64 `json:"game_gain,omitempty" jsonschema:"0 to 2"`
	Subtitles          *bool    `json:"subtitles,omitempty"`
}

func describeChannelStyle(style channelstyle.Style) channelStyleOut {
	out := channelStyleOut{
		Configured:  style.Configured(),
		UseBrandKit: style.UseBrandKit,
		Short:       style.Short,
		Music:       style.Music,
		FullDemo:    style.FullDemo,
	}
	if !out.Configured {
		out.Summary = "Todavía no hay ningún estilo de canal guardado."
		return out
	}
	var parts []string
	if style.Short != nil {
		label := "Short"
		if style.Short.Variant != "" {
			label += " (" + style.Short.Variant + ")"
		}
		parts = append(parts, label)
	}
	if style.Music != nil {
		if style.Music.SongID != "" {
			title := style.Music.SongTitle
			if title == "" {
				title = style.Music.SongID
			}
			parts = append(parts, "música "+cleanName(title))
		} else {
			parts = append(parts, "sin música")
		}
	}
	if style.FullDemo != nil {
		label := "Demo completa"
		if style.FullDemo.HUDThemeID != "" {
			label += " (HUD " + style.FullDemo.HUDThemeID + ")"
		}
		parts = append(parts, label)
	}
	out.Summary = "Estilo del canal guardado: " + strings.Join(parts, ", ") + "."
	return out
}

func registerChannelStyleTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "get_channel_style", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "Read the creator's saved channel style (Mi estilo): Short look and variant, music defaults, Full Demo HUD and overlay defaults, and brand kit usage. " +
			"generate_short applies it when called with style set to \"channel\"."},
		func(ctx context.Context, _ *mcp.CallToolRequest, _ empty) (*mcp.CallToolResult, channelStyleOut, error) {
			c, err := s.client(ctx)
			if err != nil {
				return nil, channelStyleOut{}, toolError(err)
			}
			style, err := c.GetChannelStyle(ctx)
			if err != nil {
				return nil, channelStyleOut{}, toolError(err)
			}
			return nil, describeChannelStyle(style), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "save_channel_style",
		Description: "Save the creator's channel style (Mi estilo) on this PC: Short look, music and Full Demo defaults. " +
			"Fields left out keep their saved values; pass clear_short, clear_music or clear_full_demo to clear a section."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in saveChannelStyleIn) (*mcp.CallToolResult, channelStyleOut, error) {
			c, err := s.client(ctx)
			if err != nil {
				return nil, channelStyleOut{}, toolError(err)
			}
			current, err := c.GetChannelStyle(ctx)
			if err != nil {
				return nil, channelStyleOut{}, toolError(err)
			}
			merged := current.Copy()
			if in.UseBrandKit != nil {
				merged.UseBrandKit = *in.UseBrandKit
			}
			if in.ClearShort {
				merged.Short = nil
			} else if in.Short != nil {
				merged.Short = mergeShortStyle(merged.Short, *in.Short)
			}
			if in.ClearMusic {
				merged.Music = nil
			} else if in.Music != nil {
				music, err := mergeMusicStyle(ctx, c, merged.Music, *in.Music)
				if err != nil {
					return nil, channelStyleOut{}, err
				}
				merged.Music = music
			}
			if in.ClearFullDemo {
				merged.FullDemo = nil
			} else if in.FullDemo != nil {
				fd, err := mergeFullDemoStyle(ctx, c, merged.FullDemo, *in.FullDemo)
				if err != nil {
					return nil, channelStyleOut{}, err
				}
				merged.FullDemo = fd
			}
			cleaned, err := merged.Clean()
			if err != nil {
				return nil, channelStyleOut{}, err
			}
			saved, err := c.SaveChannelStyle(ctx, cleaned)
			if err != nil {
				return nil, channelStyleOut{}, toolError(err)
			}
			return nil, describeChannelStyle(saved), nil
		})
}

func mergeShortStyle(cur *channelstyle.ShortStyle, in saveShortStyleIn) *channelstyle.ShortStyle {
	var out channelstyle.ShortStyle
	if cur != nil {
		out = cur.Copy()
	} else {
		out.CenteredKillfeed = true
	}
	if in.Variant != nil {
		v := strings.TrimSpace(*in.Variant)
		if v == noneChoice {
			v = ""
		}
		out.Variant = v
	}
	if in.KillEffect != nil {
		out.KillEffect = *in.KillEffect
	}
	if in.Transition != nil {
		out.Transition = *in.Transition
	}
	if in.PreRollSeconds != nil {
		out.PreRollSeconds = *in.PreRollSeconds
	}
	applyBoolPtr(&out.Intro, in.Intro)
	applyBoolPtr(&out.Outro, in.Outro)
	if in.IntroText != nil {
		out.IntroText = *in.IntroText
	}
	if in.OutroText != nil {
		out.OutroText = *in.OutroText
	}
	applyBoolPtr(&out.HookText, in.HookText)
	applyBoolPtr(&out.KillCounter, in.KillCounter)
	applyBoolPtr(&out.CenteredKillfeed, in.CenteredKillfeed)
	applyBoolPtr(&out.VerticalHUD, in.VerticalHUD)
	if in.VerticalHUDTheme != nil {
		out.VerticalHUDTheme = clearNone(*in.VerticalHUDTheme)
	}
	applyBoolPtr(&out.Radar, in.Radar)
	if in.RadarPosition != nil {
		pos := clearNone(*in.RadarPosition)
		if pos == radarAuto {
			pos = ""
		}
		out.RadarPosition = pos
	}
	if in.RadarSize != nil {
		out.RadarSize = clearNone(*in.RadarSize)
	}
	if in.RadarOpacity != nil {
		out.RadarOpacity = float64(*in.RadarOpacity) / 100
	}
	applyBoolPtr(&out.PlayBadges, in.PlayBadges)
	applyBoolPtr(&out.WinProbability, in.WinProbability)
	applyBoolPtr(&out.PlayerLabels, in.PlayerLabels)
	applyBoolPtr(&out.GrenadeTrails, in.GrenadeTrails)
	applyBoolPtr(&out.StatsCard, in.StatsCard)
	if in.OpeningCard != nil {
		out.OpeningCard = clearNone(*in.OpeningCard)
	}
	if in.EndCard != nil {
		out.EndCard = clearNone(*in.EndCard)
	}
	if in.CoverCard != nil {
		out.CoverCard = clearNone(*in.CoverCard)
	}
	if in.CoverStrategy != nil {
		out.CoverStrategy = *in.CoverStrategy
	}
	applyBoolPtr(&out.Capture120FPS, in.Capture120FPS)
	applyBoolPtr(&out.ImpactSound, in.ImpactSound)
	applyBoolPtr(&out.VictimReplay, in.VictimReplay)
	if in.VictimReplaySpeed != nil {
		out.VictimReplaySpeed = *in.VictimReplaySpeed
	}
	applyBoolPtr(&out.VoiceComms, in.VoiceComms)
	applyBoolPtr(&out.Subtitles, in.Subtitles)
	applyBoolPtr(&out.BrandWatermark, in.BrandWatermark)
	applyBoolPtr(&out.BrandBanner, in.BrandBanner)
	applyBoolPtr(&out.SubscribeBanner, in.SubscribeBanner)
	if in.KeyDropFamily != nil {
		out.KeyDropFamily = clearNone(*in.KeyDropFamily)
	}
	if in.KeyDropStyle != nil {
		out.KeyDropStyle = clearNone(*in.KeyDropStyle)
	}
	if in.KeyDropCode != nil {
		out.KeyDropCode = clearNone(*in.KeyDropCode)
	}
	if in.KeyDropStartSec != nil {
		v := *in.KeyDropStartSec
		out.KeyDropStartSec = &v
	}
	if in.KeyDropEndSec != nil {
		v := *in.KeyDropEndSec
		out.KeyDropEndSec = &v
	}
	if in.OverlayLanguage != nil {
		out.OverlayLanguage = *in.OverlayLanguage
	}
	return &out
}

func mergeMusicStyle(ctx context.Context, c *tuiclient.Client, cur *channelstyle.MusicStyle, in saveMusicStyleIn) (*channelstyle.MusicStyle, error) {
	var out channelstyle.MusicStyle
	if cur != nil {
		out = cur.Copy()
	}
	if in.SongID != nil {
		id := strings.TrimSpace(*in.SongID)
		if id == "" || id == noneChoice {
			out.SongID, out.SongTitle = "", ""
		} else {
			songs, err := c.ListSongs(ctx)
			if err != nil {
				return nil, toolError(err)
			}
			if err := checkMusic(id, songs); err != nil {
				return nil, err
			}
			out.SongID = id
			for _, song := range songs {
				if song.ID == id {
					out.SongTitle = song.Title
					break
				}
			}
		}
	}
	if in.MusicVolume != nil {
		v := *in.MusicVolume
		out.MusicVolume = &v
	}
	if in.GameVolume != nil {
		v := *in.GameVolume
		out.GameVolume = &v
	}
	return &out, nil
}

func mergeFullDemoStyle(ctx context.Context, c *tuiclient.Client, cur *channelstyle.FullDemoStyle, in saveFullDemoStyleIn) (*channelstyle.FullDemoStyle, error) {
	var out channelstyle.FullDemoStyle
	if cur != nil {
		out = cur.Copy()
	}
	if in.HUDThemeID != nil {
		id := strings.TrimSpace(*in.HUDThemeID)
		if id != "" && id != channelstyle.NativeHUDID {
			if _, ok := customhud.Lookup(id); !ok {
				parsed, err := uuid.Parse(id)
				if err != nil || parsed == uuid.Nil || parsed.String() != id {
					return nil, fmt.Errorf("hud_theme_id must be native, a catalog HUD id, or a custom HUD UUID")
				}
				list, err := c.ListHUDThemes(ctx)
				if err != nil {
					return nil, toolError(err)
				}
				found := false
				for _, t := range list.Themes {
					if t.ID == parsed {
						found = true
						break
					}
				}
				if !found {
					return nil, fmt.Errorf("no HUD theme with id %s; list_hud_themes shows the saved ones", id)
				}
			}
		}
		out.HUDThemeID = id
	}
	applyBoolPtr(&out.CompactHeader, in.CompactHeader)
	applyBoolPtr(&out.HideLoadout, in.HideLoadout)
	applyBoolPtr(&out.RoundWinBanner, in.RoundWinBanner)
	applyBoolPtr(&out.WinProbability, in.WinProbability)
	applyBoolPtr(&out.CliphubRadar, in.CliphubRadar)
	applyBoolPtr(&out.TrueView, in.TrueView)
	if in.OverlayDesign != nil {
		out.OverlayDesign = *in.OverlayDesign
	}
	applyBoolPtr(&out.HalftimeScoreboard, in.HalftimeScoreboard)
	applyBoolPtr(&out.SubscribeButton, in.SubscribeButton)
	applyBoolPtr(&out.OpeningHook, in.OpeningHook)
	applyBoolPtr(&out.SecondCamera, in.SecondCamera)
	if in.SecondCameraMax != nil {
		out.SecondCameraMax = *in.SecondCameraMax
	}
	applyBoolPtr(&out.BrandWatermark, in.BrandWatermark)
	applyBoolPtr(&out.BrandBanner, in.BrandBanner)
	if in.TransitionsEnabled != nil {
		v := *in.TransitionsEnabled
		out.TransitionsEnabled = &v
	}
	if in.TeamVoices != nil {
		v := *in.TeamVoices
		out.TeamVoices = &v
	}
	if in.VoiceGain != nil {
		v := *in.VoiceGain
		out.VoiceGain = &v
	}
	if in.GameGain != nil {
		v := *in.GameGain
		out.GameGain = &v
	}
	applyBoolPtr(&out.Subtitles, in.Subtitles)
	return &out, nil
}

func applyBoolPtr(dst *bool, src *bool) {
	if src != nil {
		*dst = *src
	}
}

func clearNone(v string) string {
	trimmed := strings.TrimSpace(v)
	if trimmed == noneChoice {
		return ""
	}
	return trimmed
}

func resolveShortLookWithStyle(ctx context.Context, c *tuiclient.Client, look shortLook) (shortLook, error) {
	if look.Style == "" {
		stable := look.Preset == "redline" || look.Preset == "redline-cinema" || look.Preset == "parallax" || look.Preset == "parallax-soft" || look.Preset == "parallax-max"
		if look.Preset == "phonk-edit" || stable {
			song, transition := "pressao-do-grave", "zoom-whip"
			if stable {
				song, transition = "tropa-na-bruma", "cut"
			}
			if look.KillEffect == "" {
				look.KillEffect = "velocity"
			}
			if look.Transition == "" {
				look.Transition = transition
			}
			switch look.Music {
			case noneChoice:
				look.Music = ""
			case "":
				look.Music = song
				if look.MusicVolume == nil {
					look.MusicVolume = new(65)
				}
				if look.GameVolume == nil {
					look.GameVolume = new(70)
				}
			}
		}
		return look, nil
	}
	if look.Style != channelStyleChoice {
		return shortLook{}, fmt.Errorf("unknown style %q; pass %q or leave it empty", cleanName(look.Style), channelStyleChoice)
	}
	saved, err := c.GetChannelStyle(ctx)
	if err != nil {
		return shortLook{}, toolError(err)
	}
	if saved.Short == nil && saved.Music == nil {
		return shortLook{}, errors.New("no Short channel style is saved yet; save one in Studio or with save_channel_style")
	}
	return mergeChannelStyleIntoLook(saved, look), nil
}

func mergeChannelStyleIntoLook(saved channelstyle.Style, override shortLook) shortLook {
	base := shortLook{shortChoices: shortChoices{Style: override.Style}}
	if s := saved.Short; s != nil {
		base.Preset = s.Variant
		base.KillEffect = s.KillEffect
		base.Transition = s.Transition
		if s.PreRollSeconds != 0 {
			v := s.PreRollSeconds
			base.PreRollSeconds = &v
		}
		base.Intro = boolPtr(s.Intro)
		base.Outro = boolPtr(s.Outro)
		if s.Intro {
			base.IntroText = s.IntroText
		}
		if s.Outro {
			base.OutroText = s.OutroText
		}
		base.HookText = boolPtr(s.HookText)
		base.KillCounter = boolPtr(s.KillCounter)
		base.CenteredKillfeed = boolPtr(s.CenteredKillfeed)
		base.VerticalHUD = boolPtr(s.VerticalHUD)
		base.VerticalHUDTheme = s.VerticalHUDTheme
		base.Radar = boolPtr(s.Radar)
		base.RadarPosition = s.RadarPosition
		base.RadarSize = s.RadarSize
		if s.Radar && s.RadarOpacity != 0 {
			pct := int(s.RadarOpacity*100 + 0.5)
			base.RadarOpacity = &pct
		}
		base.PlayBadges = boolPtr(s.PlayBadges)
		base.WinProbability = boolPtr(s.WinProbability)
		base.PlayerLabels = boolPtr(s.PlayerLabels)
		base.GrenadeTrails = boolPtr(s.GrenadeTrails)
		base.StatsCard = boolPtr(s.StatsCard)
		base.OpeningCard = s.OpeningCard
		base.EndCard = s.EndCard
		base.CoverCard = s.CoverCard
		if s.CoverStrategy == coverNone {
			base.Cover = boolPtr(false)
		}
		base.Capture120FPS = boolPtr(s.Capture120FPS)
		base.ImpactSound = boolPtr(s.ImpactSound)
		base.VictimReplay = boolPtr(s.VictimReplay)
		if s.VictimReplay && s.VictimReplaySpeed != 0 {
			spd := s.VictimReplaySpeed
			base.VictimReplaySpeed = &spd
		}
		base.VoiceComms = boolPtr(s.VoiceComms)
		base.Subtitles = boolPtr(s.Subtitles)
		base.BrandWatermark = boolPtr(s.BrandWatermark)
		base.BrandBanner = boolPtr(s.BrandBanner)
		base.SubscribeBanner = boolPtr(s.SubscribeBanner)
		base.OverlayLanguage = s.OverlayLanguage
		if s.KeyDropStyle != "" && !s.BrandBanner {
			base.BannerFamily = s.KeyDropFamily
			base.BannerStyle = s.KeyDropStyle
			base.BannerCode = s.KeyDropCode
			base.BannerStart = s.KeyDropStartSec
			base.BannerEnd = s.KeyDropEndSec
		}
	}
	if m := saved.Music; m != nil && m.SongID != "" {
		base.Music = m.SongID
		if m.MusicVolume != nil {
			v := *m.MusicVolume
			base.MusicVolume = &v
		}
		if m.GameVolume != nil {
			v := *m.GameVolume
			base.GameVolume = &v
		}
	}
	return overlayShortLook(base, override)
}

func overlayShortLook(base, over shortLook) shortLook {
	if over.Preset != "" {
		base.Preset = over.Preset
	}
	if over.Format != "" {
		base.Format = over.Format
	}
	if over.KillEffect != "" {
		base.KillEffect = over.KillEffect
	}
	if over.Transition != "" {
		base.Transition = over.Transition
	}
	if over.PreRollSeconds != nil {
		base.PreRollSeconds = over.PreRollSeconds
	}
	if over.Intro != nil {
		base.Intro = over.Intro
	}
	if over.Outro != nil {
		base.Outro = over.Outro
	}
	if over.IntroText != "" {
		base.IntroText = over.IntroText
	}
	if over.OutroText != "" {
		base.OutroText = over.OutroText
	}
	if !orDefault(base.Intro, false) {
		base.IntroText = ""
	}
	if !orDefault(base.Outro, false) {
		base.OutroText = ""
	}
	if over.HookText != nil {
		base.HookText = over.HookText
	}
	if over.KillCounter != nil {
		base.KillCounter = over.KillCounter
	}
	if over.CenteredKillfeed != nil {
		base.CenteredKillfeed = over.CenteredKillfeed
	}
	if over.VerticalHUD != nil {
		base.VerticalHUD = over.VerticalHUD
	}
	if over.VerticalHUDTheme != "" {
		base.VerticalHUDTheme = over.VerticalHUDTheme
	}
	if over.Radar != nil {
		base.Radar = over.Radar
	}
	if over.RadarPosition != "" {
		base.RadarPosition = over.RadarPosition
	}
	if over.RadarSize != "" {
		base.RadarSize = over.RadarSize
	}
	if over.RadarOpacity != nil {
		base.RadarOpacity = over.RadarOpacity
	}
	if over.PlayBadges != nil {
		base.PlayBadges = over.PlayBadges
	}
	if over.WinProbability != nil {
		base.WinProbability = over.WinProbability
	}
	if over.PlayerLabels != nil {
		base.PlayerLabels = over.PlayerLabels
	}
	if over.GrenadeTrails != nil {
		base.GrenadeTrails = over.GrenadeTrails
	}
	if over.StatsCard != nil {
		base.StatsCard = over.StatsCard
		if *over.StatsCard && over.EndCard == "" {
			base.EndCard = ""
		}
	}
	if over.OpeningCard != "" {
		base.OpeningCard = clearNone(over.OpeningCard)
	}
	if over.EndCard != "" {
		base.EndCard = clearNone(over.EndCard)
		if base.EndCard != "" && over.StatsCard == nil {
			base.StatsCard = boolPtr(false)
		}
	}
	if over.CoverCard != "" {
		base.CoverCard = clearNone(over.CoverCard)
	}
	if over.Cover != nil {
		base.Cover = over.Cover
		if !*over.Cover && over.CoverCard == "" {
			base.CoverCard = ""
		}
	}
	if over.Capture120FPS != nil {
		base.Capture120FPS = over.Capture120FPS
	}
	if over.ImpactSound != nil {
		base.ImpactSound = over.ImpactSound
	}
	if over.VictimReplay != nil {
		base.VictimReplay = over.VictimReplay
	}
	if over.VictimReplaySpeed != nil {
		base.VictimReplaySpeed = over.VictimReplaySpeed
	}
	if !orDefault(base.VictimReplay, false) && over.VictimReplaySpeed == nil {
		base.VictimReplaySpeed = nil
	}
	if over.VoiceComms != nil {
		base.VoiceComms = over.VoiceComms
	}
	if over.Subtitles != nil {
		base.Subtitles = over.Subtitles
	}
	if !orDefault(base.VoiceComms, false) && over.Subtitles == nil {
		base.Subtitles = boolPtr(false)
	}
	if over.SubtitlesHidden != nil {
		base.SubtitlesHidden = over.SubtitlesHidden
	}
	if over.NativeHUD != nil {
		base.NativeHUD = over.NativeHUD
	}
	if over.OverlayLanguage != "" {
		base.OverlayLanguage = over.OverlayLanguage
	}
	if over.BrandWatermark != nil {
		base.BrandWatermark = over.BrandWatermark
	}
	if over.SubscribeBanner != nil {
		base.SubscribeBanner = over.SubscribeBanner
	}
	if over.BannerStyle != "" {
		base.BannerFamily = over.BannerFamily
		base.BannerStyle = over.BannerStyle
		base.BannerCode = over.BannerCode
		base.BannerStart = over.BannerStart
		base.BannerEnd = over.BannerEnd
		if over.BrandBanner == nil {
			base.BrandBanner = boolPtr(false)
		}
	} else if over.BrandBanner != nil {
		base.BrandBanner = over.BrandBanner
		if *over.BrandBanner {
			base.BannerFamily, base.BannerStyle, base.BannerCode, base.BannerStart, base.BannerEnd = "", "", "", nil, nil
		}
	}
	if over.CaptureHUD != "" {
		base.CaptureHUD = over.CaptureHUD
	}
	if over.PortraitSafeKillfeed != nil {
		base.PortraitSafeKillfeed = over.PortraitSafeKillfeed
	}
	if over.Music == noneChoice {
		base.Music, base.MusicVolume, base.GameVolume = "", nil, nil
	} else if over.Music != "" {
		base.Music = over.Music
		if over.MusicVolume != nil {
			base.MusicVolume = over.MusicVolume
		}
		if over.GameVolume != nil {
			base.GameVolume = over.GameVolume
		}
	} else if base.Music != "" {
		if over.MusicVolume != nil {
			base.MusicVolume = over.MusicVolume
		}
		if over.GameVolume != nil {
			base.GameVolume = over.GameVolume
		}
	}
	if base.Format == "landscape-16x9" {
		if over.CenteredKillfeed == nil {
			base.CenteredKillfeed = nil
		}
		if over.VerticalHUD == nil {
			base.VerticalHUD = nil
			base.VerticalHUDTheme = ""
		}
		if over.StatsCard == nil {
			base.StatsCard = nil
		}
		if over.ImpactSound == nil {
			base.ImpactSound = nil
		}
		if over.OpeningCard == "" {
			base.OpeningCard = ""
		}
		if over.EndCard == "" {
			base.EndCard = ""
		}
		if over.CoverCard == "" {
			base.CoverCard = ""
		}
	}
	if orDefault(base.NativeHUD, false) || base.Preset == "full-hud-60" {
		if over.VerticalHUD == nil {
			base.VerticalHUD = boolPtr(false)
			base.VerticalHUDTheme = ""
		}
		if over.Radar == nil {
			base.Radar = boolPtr(false)
			base.RadarPosition, base.RadarSize, base.RadarOpacity = "", "", nil
		}
	}
	if !orDefault(base.VerticalHUD, false) && over.VerticalHUDTheme == "" {
		base.VerticalHUDTheme = ""
	}
	if !orDefault(base.Radar, false) && over.RadarPosition == "" && over.RadarSize == "" && over.RadarOpacity == nil {
		base.RadarPosition, base.RadarSize, base.RadarOpacity = "", "", nil
	}
	return base
}

func boolPtr(v bool) *bool {
	return &v
}
