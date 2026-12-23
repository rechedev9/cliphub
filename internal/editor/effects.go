package editor

import (
	"context"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	lua "github.com/yuin/gopher-lua"
	"github.com/yuin/gopher-lua/ast"
	"github.com/yuin/gopher-lua/parse"

	"github.com/rechedev9/cliphub/internal/demooverlay"
	"github.com/rechedev9/cliphub/internal/keydropbanner"
	"github.com/rechedev9/cliphub/internal/mediafont"
	"github.com/rechedev9/cliphub/internal/pathguard"
	"github.com/rechedev9/cliphub/internal/recapplan"
)

var effectsEvaluationTimeout = 500 * time.Millisecond

const (
	maxEffectsSourceBytes = 256 << 10
	maxEffectCallbacks    = 64
	maxCallbackExecutions = 512
	maxEffectsPerShort    = 2048
	maxEffectStringBytes  = 4096
	maxEffectASTNodes     = 4096
	effectsRegistrySize   = 1024
	effectsRegistryMax    = 8192
)

// viralUltraCleanEffectsScript keeps the reel clean: no overlay lettering and
// no per-kill effects (zoom, flash, or killfeed overlay). It applies only a
// subtle colour grade over the raw HUD-less gameplay capture.
const viralUltraCleanEffectsScript = `
on_segment(function(s)
  grade({
    contrast = 1.18,
    saturation = 1.28,
    gamma = 1.02
  })
end)
`

// gameplayNativeEffectsScript is a no-op pack: the landscape native POV keeps
// the captured CS2 HUD and colour as recorded, with no grade or punch-in.
const gameplayNativeEffectsScript = `
on_segment(function(s)
end)
`

const viralAggressiveEffectsScript = `
on_segment(function(s)
  grade({
    contrast = 1.25,
    saturation = 1.45,
    gamma = 1.04
  })
end)
on_kill(function(k)
  if k.headshot then
    chroma({ intensity = 10, pre = 0.04, post = 0.18 })
    flash({ color = "#00ffff", opacity = 0.18, duration = 0.06 })
  end
  if k.wallbang then
    chroma({ intensity = 7, pre = 0.02, post = 0.14 })
  end
end)
`

type effectsSource struct {
	Path   string
	Preset string
	Script string
}

type effectEvalContext struct {
	short            ShortEdit
	effects          []Effect
	warnings         []string
	sourceName       string
	sourceIndex      int
	sourceKill       *KillCue
	sourceSmoke      *SmokeCue
	assetRoot        string
	callbackRuns     int
	segmentCallbacks []lua.LValue
	killCallbacks    []lua.LValue
	smokeCallbacks   []lua.LValue
}

func loadEffectsSource(path, preset string) (effectsSource, error) {
	path = strings.TrimSpace(path)
	if path != "" {
		abs, err := filepath.Abs(path)
		if err != nil {
			return effectsSource{}, fmt.Errorf("resolve effects script path: %w", err)
		}
		// #nosec G304 -- effects script path is an explicit local CLI/config input.
		f, err := os.Open(abs)
		if err != nil {
			return effectsSource{}, fmt.Errorf("read effects script: %w", err)
		}
		defer f.Close()
		b, err := io.ReadAll(io.LimitReader(f, maxEffectsSourceBytes+1))
		if err != nil {
			return effectsSource{}, fmt.Errorf("read effects script: %w", err)
		}
		if len(b) > maxEffectsSourceBytes {
			return effectsSource{}, fmt.Errorf("effects script exceeds %d bytes", maxEffectsSourceBytes)
		}
		return effectsSource{Path: abs, Preset: EffectsPresetExternal, Script: string(b)}, nil
	}
	preset = normalizeEffectsPreset(preset)
	switch preset {
	case EffectsPresetViralUltraClean:
		return effectsSource{Preset: preset, Script: viralUltraCleanEffectsScript}, nil
	case EffectsPresetViralAggressive:
		return effectsSource{Preset: preset, Script: viralAggressiveEffectsScript}, nil
	case EffectsPresetGameplayNative:
		return effectsSource{Preset: preset, Script: gameplayNativeEffectsScript}, nil
	default:
		return effectsSource{}, fmt.Errorf("unknown effects preset %q", preset)
	}
}

func normalizeEffectsPreset(preset string) string {
	preset = strings.TrimSpace(preset)
	if preset == "" {
		return EffectsPresetViralUltraClean
	}
	return preset
}

func applyEffectsToManifest(manifest *Manifest, source effectsSource, ffmpegPath string, killfeedProbe killfeedWindowProbe) error {
	manifest.EffectsPath = source.Path
	manifest.EffectsPreset = source.Preset
	if err := ensureKeyDropPlate(manifest, ffmpegPath); err != nil {
		return err
	}
	if err := ensureFullDemoOverlays(manifest, ffmpegPath); err != nil {
		return err
	}
	// Compile the effects script once and reuse the bytecode for every short.
	// Re-parsing the same source per clip dominates a multi-clip render.
	proto, err := compileEffectsScript(source)
	if err != nil {
		return fmt.Errorf("compile effects script: %w", err)
	}
	stampSegmentOrdinals(manifest)
	for i := range manifest.Shorts {
		short := &manifest.Shorts[i]
		effects, warnings, err := evaluateCompiledEffects(proto, *short, effectsAssetRoot(source))
		if err != nil {
			return fmt.Errorf("evaluate effects for %s: %w", short.SegmentID, err)
		}
		effects = append(effects, generatedEditEffects(*short)...)
		short.Effects = effects
		manifest.Warnings = append(manifest.Warnings, refineKillfeedEffects(short, killfeedProbe)...)
		if err := writeShortASSOverlays(short); err != nil {
			return fmt.Errorf("%s: %w", short.SegmentID, err)
		}
		if err := writeFullDemoConcatList(*short); err != nil {
			return fmt.Errorf("full demo concat list for %s: %w", short.SegmentID, err)
		}
		short.FFmpegCommand = BuildFFmpegCommand(ffmpegPath, *short)
		if short.CoverPath != "" {
			short.CoverCommand = BuildCoverFFmpegCommand(ffmpegPath, *short)
		}
		if short.CoverSheetPath != "" {
			short.CoverSheetCommand = BuildCoverSheetFFmpegCommand(ffmpegPath, *short)
		}
		if short.QualityLogPath != "" {
			short.QualityCommand = BuildQualityCheckFFmpegCommand(ffmpegPath, *short)
		}
		manifest.Warnings = append(manifest.Warnings, warnings...)
	}
	return nil
}

// ensureKeyDropPlate composites the sponsor plate once per manifest and stamps
// the path onto every short that requested a style.
func ensureKeyDropPlate(manifest *Manifest, ffmpegPath string) error {
	if manifest == nil || len(manifest.Shorts) == 0 {
		return nil
	}
	style := strings.TrimSpace(manifest.Shorts[0].KeyDropStyle)
	if style == "" {
		return nil
	}
	if path := strings.TrimSpace(manifest.Shorts[0].KeyDropImagePath); path != "" {
		// Caller already supplied a composited plate.
		return nil
	}
	fontPath, err := mediafont.Materialize()
	if err != nil {
		return fmt.Errorf("keydrop banner font: %w", err)
	}
	outPath := filepath.Join(manifest.OutputDir, "keydrop-banner.png")
	if err := keydropbanner.CompositeWithCode(ffmpegPath, manifest.Shorts[0].KeyDropFamily, style, manifest.Shorts[0].KeyDropCode, fontPath, outPath); err != nil {
		return err
	}
	for i := range manifest.Shorts {
		if strings.TrimSpace(manifest.Shorts[i].KeyDropStyle) == "" {
			continue
		}
		manifest.Shorts[i].KeyDropImagePath = outPath
	}
	return nil
}

func generatedEditEffects(short ShortEdit) []Effect {
	var effects []Effect
	effects = append(effects, generatedKillEffects(short)...)
	effects = append(append(effects, generatedTransitionEffects(short)...), phonkTransitions(short)...)
	effects = append(append(effects, generatedHookEffect(short)...), generatedPlayerTagEffects(short)...)
	effects = append(append(effects, generatedKillCounterEffects(short)...), generatedPlayBadgeEffects(short)...)
	effects = append(effects, generatedKillfeedEffects(short)...)
	effects = append(append(append(effects, generatedBookendEffects(short)...), generatedStatsCardEffects(short)...), generatedWinProbEffects(short)...)
	effects = append(append(effects, generatedKeyDropEffect(short)...), generatedBrandEffects(short)...)
	effects = append(append(effects, generatedFullDemoOverlayEffects(short)...), generatedPlayerCardEffects(short)...)
	return effects
}

func generatedFullDemoOverlayEffects(short ShortEdit) []Effect {
	if short.OutputFormat != OutputFormatLandscape16x9 || short.Preset != PresetGameplayPOV60 {
		return nil
	}
	// The neon intro and outro sit on gameplay. With bumpers the program starts
	// or ends with the channel's own clip, so the windows are measured over the
	// span between them and then shifted onto the program clock.
	spanStart, spanEnd := fullDemoGameplaySpanSeconds(short)
	introStart, introEnd, outroStart, outroEnd := demooverlay.OverlayWindows(spanEnd - spanStart)
	introStart, introEnd, outroStart, outroEnd = introStart+spanStart, introEnd+spanStart, outroStart+spanStart, outroEnd+spanStart
	// The scoreboard waits until a second after the last kill so it never
	// covers the final play; it still ends where the gameplay ends.
	for _, kill := range short.Kills {
		if kill.TimeSeconds >= spanStart && kill.TimeSeconds < spanEnd {
			outroStart = max(outroStart, kill.TimeSeconds+demooverlay.OutroAfterLastKillSeconds)
		}
	}
	var effects []Effect
	if path := strings.TrimSpace(short.FullDemoIntroImagePath); path != "" && introEnd > introStart {
		effects = append(effects, Effect{
			Type:           EffectImage,
			Path:           path,
			X:              "0",
			Y:              "0",
			Width:          demooverlay.FrameWidth,
			Height:         demooverlay.FrameHeight,
			StartSeconds:   introStart,
			EndSeconds:     introEnd,
			FadeInSeconds:  demooverlay.IntroOverlaySlideSeconds,
			FadeOutSeconds: 0.35,
			Source:         "full-demo-intro",
		})
	}
	if path := strings.TrimSpace(short.FullDemoOutroImagePath); path != "" && outroEnd > outroStart {
		effects = append(effects, Effect{
			Type:          EffectImage,
			Path:          path,
			X:             "0",
			Y:             "0",
			Width:         demooverlay.FrameWidth,
			Height:        demooverlay.FrameHeight,
			StartSeconds:  outroStart,
			EndSeconds:    outroEnd,
			FadeInSeconds: demooverlay.IntroOverlaySlideSeconds,
			Source:        "full-demo-outro",
		})
	}
	return effects
}

// fullDemoGameplaySpanSeconds is the program interval between the leading and
// trailing bumpers (a one-round program ends with sponsor then outro): the
// whole program when there is no Full Demo evidence or no bumper item.
func fullDemoGameplaySpanSeconds(short ShortEdit) (float64, float64) {
	start, end := 0.0, short.DurationSeconds
	if short.FullDemo == nil {
		return start, end
	}
	items := short.FullDemo.Effective.Timeline
	if len(items) == 0 {
		return start, end
	}
	first, last := 0, len(items)-1
	for first <= last && fullDemoLeadIn(items[first]) {
		start = float64(items[first].EndFrame) / recapplan.OutputFPS
		first++
	}
	for last >= first && items[last].Role == "bumper" {
		end = float64(items[last].StartFrame) / recapplan.OutputFPS
		last--
	}
	if end <= start {
		return 0, 0
	}
	return start, end
}

func ensureFullDemoOverlays(manifest *Manifest, ffmpegPath string) error {
	if manifest == nil || len(manifest.Shorts) == 0 {
		return nil
	}
	short := &manifest.Shorts[0]
	if short.OutputFormat != OutputFormatLandscape16x9 || short.Preset != PresetGameplayPOV60 {
		return nil
	}
	if strings.TrimSpace(short.FullDemoIntroImagePath) != "" && strings.TrimSpace(short.FullDemoOutroImagePath) != "" {
		return nil
	}
	if manifest.fullDemoOverlay == nil {
		return nil
	}
	fontPath, err := mediafont.Materialize()
	if err != nil {
		return fmt.Errorf("full-demo overlay font: %w", err)
	}
	introPath := filepath.Join(manifest.OutputDir, "full-demo-intro.png")
	outroPath := filepath.Join(manifest.OutputDir, "full-demo-outro.png")
	if err := demooverlay.RenderPNGs(ffmpegPath, fontPath, *manifest.fullDemoOverlay, introPath, outroPath, demooverlay.RenderOptions{
		OverlayAssetsDir: manifest.overlayAssetsDir,
	}); err != nil {
		return err
	}
	for i := range manifest.Shorts {
		if manifest.Shorts[i].OutputFormat != OutputFormatLandscape16x9 {
			continue
		}
		manifest.Shorts[i].FullDemoIntroImagePath = introPath
		manifest.Shorts[i].FullDemoOutroImagePath = outroPath
	}
	return nil
}

// generatedKeyDropEffect overlays the pre-composited KeyDrop plate for a
// bounded window of the short. The plate PNG already carries the live code.
func generatedKeyDropEffect(short ShortEdit) []Effect {
	if strings.TrimSpace(short.KeyDropStyle) == "" || strings.TrimSpace(short.KeyDropImagePath) == "" {
		return nil
	}
	clipEnd := short.DurationSeconds
	if clipEnd <= 0 {
		return nil
	}
	start := 0.0
	if short.KeyDropStartSeconds != nil && *short.KeyDropStartSeconds > 0 {
		start = *short.KeyDropStartSeconds
	}
	end := clipEnd
	if short.KeyDropEndSeconds != nil && *short.KeyDropEndSeconds > 0 {
		end = *short.KeyDropEndSeconds
	}
	if end > clipEnd {
		end = clipEnd
	}
	if start >= end {
		return nil
	}
	positionY := 0.86
	if short.KeyDropPositionY != nil {
		positionY = *short.KeyDropPositionY
	}
	// Match streamclips plate scale via keydropbanner.TargetWidth.
	frameW := 1080
	if short.OutputFormat == OutputFormatLandscape16x9 {
		frameW = 1920
	}
	width := keydropbanner.TargetWidth(frameW)
	return []Effect{{
		Type:         EffectImage,
		Path:         short.KeyDropImagePath,
		X:            "(W-w)/2",
		Y:            fmt.Sprintf("H*%g-h/2", positionY),
		Width:        width,
		StartSeconds: start,
		EndSeconds:   end,
		Source:       "edit-request",
	}}
}

// generatedHookEffect draws the generated headline over the first ~2 seconds
// as the viral hook: centered in the top safe zone, above the killfeed
// overlay band, box-less with a drop shadow so it reads over bright skyboxes.
// It is suppressed when the intro card is on: both draw the same headline
// over the opening seconds, so showing both reads as a broken duplicate.
func generatedHookEffect(short ShortEdit) []Effect {
	if !short.HookText || short.Intro {
		return nil
	}
	title := bookendTitle(short)
	if title == "" {
		return nil
	}
	title = strings.ToUpper(title)
	return []Effect{{
		Type:           EffectText,
		Value:          title,
		X:              "(w-text_w)/2",
		Y:              "150",
		Size:           titleFontSize(short, title),
		FontColor:      "white@0.96",
		BoxColor:       "none",
		ShadowColor:    "black@0.85",
		ShadowX:        3,
		ShadowY:        3,
		Bold:           true,
		BorderWidth:    titleBorderWidth(short),
		BorderColor:    "black@0.9",
		StartSeconds:   0,
		EndSeconds:     transitionEnd(short, 1.8),
		FadeInSeconds:  0.12,
		FadeOutSeconds: 0.35,
		Source:         "edit-request",
	}}
}

// generatedKillCounterEffects pops a running kill count at each kill cue, with
// a milestone label (2K/3K/4K/ACE) replacing the plain number on the final
// kill of a multi-kill unless the play badge names it. Pops end at the next kill
// when kills land closer than the pop window, so labels never stack.
func generatedKillCounterEffects(short ShortEdit) []Effect {
	if !short.KillCounter || len(short.Kills) == 0 || short.MultiPOV() {
		return nil
	}
	effects := make([]Effect, 0, len(short.Kills))
	for i, kill := range short.Kills {
		value := fmt.Sprintf("%d", i+1)
		size := 60
		if i == len(short.Kills)-1 && len(short.Kills) >= 2 && !short.Overlays.PlayBadges {
			if milestone := killMilestoneLabel(len(short.Kills)); milestone != "" {
				value = milestone
				size = 72
			}
		}
		start := clampSeconds(kill.TimeSeconds+0.05, 0, short.DurationSeconds)
		end := kill.TimeSeconds + 0.95
		if i+1 < len(short.Kills) && short.Kills[i+1].TimeSeconds < end {
			end = short.Kills[i+1].TimeSeconds
		}
		end = clampSeconds(end, 0, short.DurationSeconds)
		if end <= start {
			continue
		}
		effects = append(effects, Effect{
			Type:               EffectText,
			Value:              value,
			X:                  "(w-text_w)/2",
			Y:                  "h*0.62",
			Size:               size,
			FontColor:          "white@0.95",
			BoxColor:           "none",
			ShadowColor:        "black@0.85",
			ShadowX:            3,
			ShadowY:            3,
			StartSeconds:       start,
			EndSeconds:         end,
			FadeOutSeconds:     0.25,
			Source:             "edit-request",
			SourceKillTick:     kill.Tick,
			SourceKillWeapon:   kill.Weapon,
			SourceKillVictim:   kill.Victim,
			SourceKillHeadshot: kill.Headshot,
		})
	}
	return effects
}

// killMilestoneLabel names the multi-kill milestone for the final kill pop.
func killMilestoneLabel(kills int) string {
	switch {
	case kills == 5:
		return "ACE"
	case kills == 4:
		return "4K"
	case kills == 3:
		return "3K"
	case kills == 2:
		return "2K"
	default:
		return ""
	}
}

// generatedKillfeedEffects re-overlays the source's kill notice for each kill,
// so the killfeed survives the 9:16 center crop that discards the 16:9
// top-right corner. The static crop defaults mirror the proven Lua killfeed
// defaults; refineKillfeedEffects replaces them with a per-kill probe of the
// real highlight box.
func generatedKillfeedEffects(short ShortEdit) []Effect {
	if !short.KillfeedOverlay || len(short.Kills) == 0 {
		return nil
	}
	effects := make([]Effect, 0, len(short.Kills))
	for _, kill := range short.Kills {
		start := clampSeconds(kill.TimeSeconds-0.35, 0, short.DurationSeconds)
		end := clampSeconds(kill.TimeSeconds+2.80, 0, short.DurationSeconds)
		if end <= start {
			continue
		}
		effects = append(effects, Effect{
			Type:               EffectKillfeed,
			StartSeconds:       start,
			EndSeconds:         end,
			AtSeconds:          kill.TimeSeconds,
			X:                  "W-w-18",
			Y:                  "300",
			Width:              430,
			CropX:              1558,
			CropY:              64,
			CropWidth:          360,
			CropHeight:         110,
			FadeInSeconds:      0.12,
			FadeOutSeconds:     0.30,
			Source:             "edit-request",
			SourceKillTick:     kill.Tick,
			SourceKillWeapon:   kill.Weapon,
			SourceKillVictim:   kill.Victim,
			SourceKillHeadshot: kill.Headshot,
		})
	}
	return effects
}

func generatedKillEffects(short ShortEdit) []Effect {
	if short.KillEffect == "" || short.KillEffect == KillEffectClean || (redlinePreset(short.Preset) && short.KillEffect == KillEffectVelocity) {
		return nil
	}
	effects := []Effect{}
	for _, kill := range short.Kills {
		switch short.KillEffect {
		case KillEffectPunchIn:
			effects = append(effects, Effect{
				Type:         EffectZoom,
				StartSeconds: clampSeconds(kill.TimeSeconds-0.16, 0, short.DurationSeconds),
				EndSeconds:   clampSeconds(kill.TimeSeconds+0.42, 0, short.DurationSeconds),
				AtSeconds:    kill.TimeSeconds,
				Scale:        1.08,
				Source:       "edit-request",
			})
		case KillEffectVelocity:
			effects = append(effects,
				Effect{
					Type:         EffectZoom,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.22, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.50, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Scale:        1.16,
					Source:       "edit-request",
				},
				Effect{
					Type:         EffectGrade,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.10, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.34, 0, short.DurationSeconds),
					Contrast:     1.08,
					Saturation:   1.18,
					Gamma:        1.00,
					Source:       "edit-request",
				},
			)
		case KillEffectFreezeFlash:
			effects = append(effects,
				Effect{
					Type:         EffectZoom,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.12, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.34, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Scale:        1.10,
					Source:       "edit-request",
				},
				Effect{
					Type:         EffectFlash,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.02, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.10, 0, short.DurationSeconds),
					Color:        "white",
					Opacity:      0.34,
					Source:       "edit-request",
				},
			)
		case KillEffectShake:
			effects = append(effects,
				Effect{
					Type:         EffectZoom,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.16, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.42, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Scale:        1.15,
					Source:       "edit-request",
				},
				Effect{
					Type:         EffectShake,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.02, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.38, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Amplitude:    16,
					Frequency:    18,
					Source:       "edit-request",
				},
			)
		case KillEffectGlitch:
			effects = append(effects,
				Effect{
					Type:         EffectZoom,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.10, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.28, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Scale:        1.12,
					Source:       "edit-request",
				},
				Effect{
					Type:         EffectGlitch,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.02, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.14, 0, short.DurationSeconds),
					AtSeconds:    kill.TimeSeconds,
					Amplitude:    12,
					Source:       "edit-request",
				},
				Effect{
					Type:         EffectFlash,
					StartSeconds: clampSeconds(kill.TimeSeconds-0.01, 0, short.DurationSeconds),
					EndSeconds:   clampSeconds(kill.TimeSeconds+0.06, 0, short.DurationSeconds),
					Color:        "#00ffff",
					Opacity:      0.22,
					Source:       "edit-request",
				},
			)
		}
	}
	return effects
}

func generatedTransitionEffects(short ShortEdit) []Effect {
	switch short.Transition {
	case "", TransitionCut:
		return nil
	case TransitionFlash:
		// Dip-to-white is emitted in the filter graph via appendTransitionFlashFilters.
		return nil
	case TransitionWhip:
		return []Effect{
			{Type: EffectZoom, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.22), AtSeconds: 0.08, Scale: 1.12, Source: "edit-request"},
			{Type: EffectFlash, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.12), Color: "white", Opacity: 0.12, Source: "edit-request"},
		}
	case TransitionDip:
		return []Effect{
			{Type: EffectFlash, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.18), Color: "black", Opacity: 0.32, Source: "edit-request"},
			{Type: EffectFlash, StartSeconds: transitionStart(short, 0.22), EndSeconds: short.DurationSeconds, Color: "black", Opacity: 0.34, Source: "edit-request"},
		}
	case TransitionGlitch:
		return []Effect{
			{Type: EffectGlitch, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.16), AtSeconds: 0, Amplitude: 10, Source: "edit-request"},
			{Type: EffectFlash, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.10), Color: "#00ffff", Opacity: 0.16, Source: "edit-request"},
			{Type: EffectGlitch, StartSeconds: transitionStart(short, 0.14), EndSeconds: short.DurationSeconds, AtSeconds: transitionStart(short, 0.14), Amplitude: 10, Source: "edit-request"},
			{Type: EffectFlash, StartSeconds: transitionStart(short, 0.12), EndSeconds: short.DurationSeconds, Color: "#00ffff", Opacity: 0.14, Source: "edit-request"},
		}
	case TransitionZoomWhip:
		return []Effect{
			{Type: EffectZoom, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.28), AtSeconds: 0.02, Scale: 1.55, Source: "edit-request"},
			{Type: EffectFlash, StartSeconds: 0, EndSeconds: transitionEnd(short, 0.10), Color: "white", Opacity: 0.14, Source: "edit-request"},
		}
	default:
		return nil
	}
}

// generatedBookendEffects draws the intro and outro cards as short overlays
// over the gameplay, never as separate black cards and never delaying the
// action: the video underneath keeps playing from frame one.
func generatedBookendEffects(short ShortEdit) []Effect {
	var effects []Effect
	width, height := outputDimensions(short)
	if short.Intro && openingPlayerCard(short) == "" {
		text := introText(short)
		effects = append(effects, Effect{
			Type:           EffectText,
			Value:          text,
			X:              "(w-text_w)/2",
			Y:              fmt.Sprintf("%d", height/3),
			Size:           titleFontSize(short, text),
			FontColor:      "white@0.98",
			BoxColor:       "black@0.55",
			BoxBorder:      24,
			Bold:           true,
			BorderWidth:    titleBorderWidth(short),
			BorderColor:    "black@0.9",
			StartSeconds:   0,
			EndSeconds:     transitionEnd(short, 1.3),
			FadeInSeconds:  0.10,
			FadeOutSeconds: 0.25,
			Source:         "edit-request",
		})
	}
	if short.Outro {
		effects = append(effects, Effect{
			Type:  EffectText,
			Value: outroText(short),
			X:     "(w-text_w)/2",
			// h*0.70 keeps the outro clear of the kill-counter/milestone
			// lane at h*0.62, which can still be fading out when the card
			// appears.
			Y:             "h*0.70",
			Size:          bookendFontSize(width),
			FontColor:     "white@0.95",
			BoxColor:      "black@0.42",
			BoxBorder:     16,
			Bold:          true,
			BorderWidth:   titleBorderWidth(short),
			BorderColor:   "black@0.9",
			StartSeconds:  transitionStart(short, 1.6),
			EndSeconds:    short.DurationSeconds,
			FadeInSeconds: 0.25,
			Source:        "edit-request",
		})
	}
	return effects
}

// introText resolves the intro card's headline: the custom text set on the
// request (shown exactly as the user wrote it), or the same generated
// headline the hook would otherwise show, upper-cased for the viral look.
func introText(short ShortEdit) string {
	if text := strings.TrimSpace(short.IntroText); text != "" {
		return text
	}
	return strings.ToUpper(bookendTitle(short))
}

// outroText resolves the outro card's text: the custom text set on the
// request, or the "ClipHub" default.
func outroText(short ShortEdit) string {
	if text := strings.TrimSpace(short.OutroText); text != "" {
		return text
	}
	return "ClipHub"
}

// titleFontSize picks a hook/intro title size that fits within the frame's
// safe width: 72pt in portrait (58pt in landscape) for short titles, scaled
// down for long ones since drawtext has no auto-wrap and would otherwise
// overflow the frame.
func titleFontSize(short ShortEdit, text string) int {
	base := 72
	if isLandscapeOutput(short) {
		base = 58
	}
	width, _ := outputDimensions(short)
	return fitFontSize(text, base, width-120)
}

// fitFontSize shrinks base down to the largest size (in steps of 2, capped at
// a 32pt floor) whose estimated line width fits safeWidth, using a rough
// average glyph width for a bold sans title face.
func fitFontSize(text string, base, safeWidth int) int {
	const avgGlyphWidth = 0.58
	const minSize = 32
	if safeWidth <= 0 || text == "" {
		return base
	}
	size := base
	for size > minSize {
		estimated := float64(len([]rune(text))) * float64(size) * avgGlyphWidth
		if estimated <= float64(safeWidth) {
			break
		}
		size -= 2
	}
	return size
}

// titleBorderWidth scales the drawtext outline stroke with the output width:
// ~6px at a 1080-wide portrait frame, proportionally more for landscape.
func titleBorderWidth(short ShortEdit) int {
	width, _ := outputDimensions(short)
	if width <= 0 {
		width = 1080
	}
	borderWidth := int(math.Round(6 * float64(width) / 1080))
	if borderWidth < 2 {
		borderWidth = 2
	}
	return borderWidth
}

func bookendTitle(short ShortEdit) string {
	if short.Headline != "" {
		return short.Headline
	}
	if short.Label != "" {
		return short.Label
	}
	return "CS2 Highlight"
}

func bookendFontSize(width int) int {
	if width >= 1920 {
		return 44
	}
	return 36
}

func stampSegmentOrdinals(manifest *Manifest) {
	if manifest == nil {
		return
	}
	var singles []int
	for i := range manifest.Shorts {
		if len(manifest.Shorts[i].Parts) == 0 {
			singles = append(singles, i)
		}
	}
	total := len(singles)
	for ord, idx := range singles {
		manifest.Shorts[idx].SegmentOrdinal = ord + 1
		manifest.Shorts[idx].SegmentTotal = total
	}
	for i := range manifest.Shorts {
		if len(manifest.Shorts[i].Parts) == 0 {
			continue
		}
		manifest.Shorts[i].SegmentTotal = len(manifest.Shorts[i].Parts)
	}
}

func transitionEnd(short ShortEdit, duration float64) float64 {
	return clampSeconds(duration, 0, short.DurationSeconds)
}

func transitionStart(short ShortEdit, duration float64) float64 {
	if short.DurationSeconds <= 0 {
		return 0
	}
	return clampSeconds(short.DurationSeconds-duration, 0, short.DurationSeconds)
}

func clampSeconds(value, min, max float64) float64 {
	if value < min {
		return min
	}
	if max > min && value > max {
		return max
	}
	return value
}

// compileEffectsScript parses and compiles the Lua effects source into reusable
// bytecode. It returns a nil proto (and nil error) when the source is empty so
// callers can treat "no script" as "no effects".
func compileEffectsScript(source effectsSource) (*lua.FunctionProto, error) {
	if strings.TrimSpace(source.Script) == "" {
		return nil, nil
	}
	if len(source.Script) > maxEffectsSourceBytes {
		return nil, fmt.Errorf("effects script exceeds %d bytes", maxEffectsSourceBytes)
	}
	chunk, err := parse.Parse(strings.NewReader(source.Script), "effects")
	if err != nil {
		return nil, err
	}
	if err := validateEffectsAST(chunk); err != nil {
		return nil, err
	}
	return lua.Compile(chunk, "effects")
}

func validateEffectsAST(stmts []ast.Stmt) error {
	nodes := 0
	var walkStmts func([]ast.Stmt) error
	var walkExpr func(ast.Expr, bool) error
	countNode := func() error {
		nodes++
		if nodes > maxEffectASTNodes {
			return fmt.Errorf("effects script exceeds %d syntax nodes", maxEffectASTNodes)
		}
		return nil
	}
	walkExpr = func(expr ast.Expr, allowCallback bool) error {
		if expr == nil {
			return nil
		}
		if err := countNode(); err != nil {
			return err
		}
		switch value := expr.(type) {
		case *ast.TrueExpr, *ast.FalseExpr, *ast.NilExpr, *ast.NumberExpr, *ast.StringExpr, *ast.Comma3Expr, *ast.IdentExpr:
			return nil
		case *ast.AttrGetExpr:
			if err := walkExpr(value.Object, false); err != nil {
				return err
			}
			return walkExpr(value.Key, false)
		case *ast.TableExpr:
			for _, field := range value.Fields {
				if err := walkExpr(field.Key, false); err != nil {
					return err
				}
				if err := walkExpr(field.Value, false); err != nil {
					return err
				}
			}
			return nil
		case *ast.FuncCallExpr:
			registrar := false
			if ident, ok := value.Func.(*ast.IdentExpr); ok {
				switch ident.Value {
				case "on_segment", "on_kill", "on_smoke":
					registrar = true
				}
			}
			if err := walkExpr(value.Func, false); err != nil {
				return err
			}
			if err := walkExpr(value.Receiver, false); err != nil {
				return err
			}
			for _, arg := range value.Args {
				if err := walkExpr(arg, registrar); err != nil {
					return err
				}
			}
			return nil
		case *ast.LogicalOpExpr:
			if err := walkExpr(value.Lhs, false); err != nil {
				return err
			}
			return walkExpr(value.Rhs, false)
		case *ast.RelationalOpExpr:
			if err := walkExpr(value.Lhs, false); err != nil {
				return err
			}
			return walkExpr(value.Rhs, false)
		case *ast.StringConcatOpExpr:
			if err := walkExpr(value.Lhs, false); err != nil {
				return err
			}
			return walkExpr(value.Rhs, false)
		case *ast.ArithmeticOpExpr:
			if err := walkExpr(value.Lhs, false); err != nil {
				return err
			}
			return walkExpr(value.Rhs, false)
		case *ast.UnaryMinusOpExpr:
			return walkExpr(value.Expr, false)
		case *ast.UnaryNotOpExpr:
			return walkExpr(value.Expr, false)
		case *ast.UnaryLenOpExpr:
			return walkExpr(value.Expr, false)
		case *ast.FunctionExpr:
			if !allowCallback {
				return fmt.Errorf("effects script functions are allowed only as direct callback registrations")
			}
			return walkStmts(value.Stmts)
		default:
			return fmt.Errorf("unsupported effects expression %T", expr)
		}
	}
	walkStmts = func(statements []ast.Stmt) error {
		for _, statement := range statements {
			if err := countNode(); err != nil {
				return err
			}
			switch value := statement.(type) {
			case *ast.AssignStmt:
				for _, expr := range append(append([]ast.Expr{}, value.Lhs...), value.Rhs...) {
					if err := walkExpr(expr, false); err != nil {
						return err
					}
				}
			case *ast.LocalAssignStmt:
				for _, expr := range value.Exprs {
					if err := walkExpr(expr, false); err != nil {
						return err
					}
				}
			case *ast.FuncCallStmt:
				if err := walkExpr(value.Expr, false); err != nil {
					return err
				}
			case *ast.DoBlockStmt:
				if err := walkStmts(value.Stmts); err != nil {
					return err
				}
			case *ast.IfStmt:
				if err := walkExpr(value.Condition, false); err != nil {
					return err
				}
				if err := walkStmts(value.Then); err != nil {
					return err
				}
				if err := walkStmts(value.Else); err != nil {
					return err
				}
			case *ast.ReturnStmt:
				for _, expr := range value.Exprs {
					if err := walkExpr(expr, false); err != nil {
						return err
					}
				}
			case *ast.WhileStmt, *ast.RepeatStmt, *ast.NumberForStmt, *ast.GenericForStmt:
				return fmt.Errorf("effects script loops are disabled to bound memory and execution")
			case *ast.FuncDefStmt:
				return fmt.Errorf("named effects script functions are disabled")
			case *ast.BreakStmt, *ast.LabelStmt, *ast.GotoStmt:
				return fmt.Errorf("effects script control-flow statement %T is disabled", statement)
			default:
				return fmt.Errorf("unsupported effects statement %T", statement)
			}
		}
		return nil
	}
	return walkStmts(stmts)
}

func evaluateCompiledEffects(proto *lua.FunctionProto, short ShortEdit, assetRoot string) ([]Effect, []string, error) {
	if proto == nil {
		return nil, nil, nil
	}
	ctx := &effectEvalContext{
		short:     short,
		assetRoot: assetRoot,
	}
	L := lua.NewState(lua.Options{
		CallStackSize:       128,
		RegistrySize:        effectsRegistrySize,
		RegistryMaxSize:     effectsRegistryMax,
		RegistryGrowStep:    512,
		MinimizeStackMemory: true,
		SkipOpenLibs:        true,
	})
	defer L.Close()
	evalCtx, cancel := context.WithTimeout(context.Background(), effectsEvaluationTimeout)
	defer cancel()
	L.SetContext(evalCtx)
	openEffectsLuaLibs(L)
	registerEffectsAPI(L, ctx)

	L.Push(L.NewFunctionFromProto(proto))
	if err := L.PCall(0, lua.MultRet, nil); err != nil {
		return nil, nil, err
	}
	if err := callCallbacks(L, ctx.segmentCallbacks, short.segmentLuaTable(L), "segment", ctx); err != nil {
		return nil, nil, err
	}
	for i, kill := range short.Kills {
		ctx.sourceName = "kill"
		ctx.sourceIndex = i + 1
		ctx.sourceKill = &kill
		ctx.sourceSmoke = nil
		if err := callCallbacks(L, ctx.killCallbacks, killLuaTable(L, short, kill), "kill", ctx); err != nil {
			return nil, nil, err
		}
	}
	for i, smoke := range short.Smokes {
		ctx.sourceName = "smoke"
		ctx.sourceIndex = i + 1
		ctx.sourceKill = nil
		ctx.sourceSmoke = &smoke
		if err := callCallbacks(L, ctx.smokeCallbacks, smokeLuaTable(L, short, smoke), "smoke", ctx); err != nil {
			return nil, nil, err
		}
	}
	return ctx.effects, ctx.warnings, nil
}

func openEffectsLuaLibs(L *lua.LState) {
	lua.OpenMath(L)
	stringLib := L.NewTable()
	L.SetField(stringLib, "rep", L.NewFunction(boundedLuaStringRep))
	L.SetField(stringLib, "len", L.NewFunction(func(L *lua.LState) int {
		L.Push(lua.LNumber(len(L.CheckString(1))))
		return 1
	}))
	L.SetField(stringLib, "lower", L.NewFunction(func(L *lua.LState) int {
		L.Push(lua.LString(strings.ToLower(L.CheckString(1))))
		return 1
	}))
	L.SetField(stringLib, "upper", L.NewFunction(func(L *lua.LState) int {
		L.Push(lua.LString(strings.ToUpper(L.CheckString(1))))
		return 1
	}))
	L.SetGlobal("string", stringLib)
}

func registerEffectsAPI(L *lua.LState, ctx *effectEvalContext) {
	L.SetGlobal("on_segment", L.NewFunction(func(L *lua.LState) int {
		if len(ctx.segmentCallbacks) >= maxEffectCallbacks {
			L.RaiseError("segment callback limit %d exceeded", maxEffectCallbacks)
			return 0
		}
		ctx.segmentCallbacks = append(ctx.segmentCallbacks, L.CheckFunction(1))
		return 0
	}))
	L.SetGlobal("on_kill", L.NewFunction(func(L *lua.LState) int {
		if len(ctx.killCallbacks) >= maxEffectCallbacks {
			L.RaiseError("kill callback limit %d exceeded", maxEffectCallbacks)
			return 0
		}
		ctx.killCallbacks = append(ctx.killCallbacks, L.CheckFunction(1))
		return 0
	}))
	L.SetGlobal("on_smoke", L.NewFunction(func(L *lua.LState) int {
		if len(ctx.smokeCallbacks) >= maxEffectCallbacks {
			L.RaiseError("smoke callback limit %d exceeded", maxEffectCallbacks)
			return 0
		}
		ctx.smokeCallbacks = append(ctx.smokeCallbacks, L.CheckFunction(1))
		return 0
	}))
	L.SetGlobal("zoom", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectZoom)
		return 0
	}))
	L.SetGlobal("flash", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectFlash)
		return 0
	}))
	L.SetGlobal("text", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectText)
		return 0
	}))
	L.SetGlobal("image", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectImage)
		return 0
	}))
	L.SetGlobal("killfeed", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectKillfeed)
		return 0
	}))
	L.SetGlobal("grade", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectGrade)
		return 0
	}))
	L.SetGlobal("shake", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectShake)
		return 0
	}))
	L.SetGlobal("chroma", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectChroma)
		return 0
	}))
	L.SetGlobal("glitch", L.NewFunction(func(L *lua.LState) int {
		ctx.addEffectFromTable(L, EffectGlitch)
		return 0
	}))
}

func callCallbacks(L *lua.LState, callbacks []lua.LValue, arg lua.LValue, label string, ctx *effectEvalContext) error {
	ctx.sourceName = label
	for i, fn := range callbacks {
		if ctx.callbackRuns >= maxCallbackExecutions {
			return fmt.Errorf("callback execution limit %d exceeded", maxCallbackExecutions)
		}
		ctx.callbackRuns++
		ctx.sourceIndex = i + 1
		if err := L.CallByParam(lua.P{Fn: fn, NRet: 0, Protect: true}, arg); err != nil {
			return fmt.Errorf("%s callback %d: %w", label, i+1, err)
		}
	}
	return nil
}

func (ctx *effectEvalContext) addEffectFromTable(L *lua.LState, typ EffectType) {
	if len(ctx.effects) >= maxEffectsPerShort {
		L.RaiseError("effect limit %d exceeded", maxEffectsPerShort)
		return
	}
	tb := L.CheckTable(1)
	effect, err := ctx.effectFromTable(tb, typ)
	if err != nil {
		L.RaiseError("%s effect: %s", typ, err)
		return
	}
	ctx.effects = append(ctx.effects, effect)
}

func (ctx *effectEvalContext) effectFromTable(tb *lua.LTable, typ EffectType) (Effect, error) {
	e := Effect{
		Type:            typ,
		Source:          ctx.sourceName,
		SourceIndex:     ctx.sourceIndex,
		SourceSegmentID: ctx.short.SegmentID,
	}
	if ctx.sourceKill != nil {
		e.SourceKillTick = ctx.sourceKill.Tick
		e.SourceKillWeapon = ctx.sourceKill.Weapon
		e.SourceKillVictim = ctx.sourceKill.Victim
		e.SourceKillHeadshot = ctx.sourceKill.Headshot
	}
	if ctx.sourceSmoke != nil {
		e.SourceSmokeID = ctx.sourceSmoke.ID
		e.SourceSmokeType = ctx.sourceSmoke.Type
		e.SourceSmokeTarget = ctx.sourceSmoke.Destination
	}

	switch typ {
	case EffectZoom:
		e.Scale = tableFloat(tb, "scale", 1.04)
		if e.Scale < 1 || e.Scale > 2.5 {
			return e, fmt.Errorf("scale %.3f outside range 1.0..2.5", e.Scale)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0.28, 0.72, 1, ctx.short.DurationSeconds)
	case EffectFlash:
		var err error
		if e.Color, err = tableColor(tb, "color", "white"); err != nil {
			return e, err
		}
		// The flash drawbox appends its own @opacity, so the color must be bare;
		// an embedded @opacity would render an invalid double-opacity color.
		if strings.Contains(e.Color, "@") {
			return e, fmt.Errorf("flash color %q must not include @opacity; use the opacity field instead", e.Color)
		}
		e.Opacity = tableFloat(tb, "opacity", 0.18)
		if e.Opacity < 0 || e.Opacity > 1 {
			return e, fmt.Errorf("opacity %.3f outside range 0..1", e.Opacity)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0, 0.08, 0.08, ctx.short.DurationSeconds)
	case EffectText:
		e.Value = tableString(tb, "value", "")
		if strings.TrimSpace(e.Value) == "" {
			return e, fmt.Errorf("value is required")
		}
		var err error
		if e.X, err = tablePositionValidated(tb, "x", "48"); err != nil {
			return e, err
		}
		if e.Y, err = tablePositionValidated(tb, "y", "72"); err != nil {
			return e, err
		}
		e.Size = tableInt(tb, "size", 32)
		if e.Size <= 0 || e.Size > 240 {
			return e, fmt.Errorf("size %d outside range 1..240", e.Size)
		}
		e.FontFile = tableString(tb, "fontfile", "")
		if err := validateEffectFontFile(e.FontFile); err != nil {
			return e, err
		}
		if e.FontColor, err = tableColor(tb, "color", "white@0.92"); err != nil {
			return e, err
		}
		if e.BoxColor, err = tableColor(tb, "box_color", "black@0.36"); err != nil {
			return e, err
		}
		e.BoxBorder = tableInt(tb, "box_border", 12)
		if e.BoxBorder < 0 || e.BoxBorder > 128 {
			return e, fmt.Errorf("box_border %d outside range 0..128", e.BoxBorder)
		}
		// shadow_color is optional; an absent or empty value means no shadow,
		// so only validate (and read offsets) when one is set.
		e.ShadowColor = strings.TrimSpace(tableString(tb, "shadow_color", ""))
		if e.ShadowColor != "" {
			if err := validateEffectColor("shadow_color", e.ShadowColor); err != nil {
				return e, err
			}
			e.ShadowX = tableInt(tb, "shadow_x", 2)
			if e.ShadowX < -32 || e.ShadowX > 32 {
				return e, fmt.Errorf("shadow_x %d outside range -32..32", e.ShadowX)
			}
			e.ShadowY = tableInt(tb, "shadow_y", 2)
			if e.ShadowY < -32 || e.ShadowY > 32 {
				return e, fmt.Errorf("shadow_y %d outside range -32..32", e.ShadowY)
			}
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0, 1, 1, ctx.short.DurationSeconds)
		if err := setEffectFades(tb, &e); err != nil {
			return e, err
		}
	case EffectImage:
		e.Path = tableString(tb, "path", "")
		if strings.TrimSpace(e.Path) == "" {
			return e, fmt.Errorf("path is required")
		}
		var err error
		e.Path, err = resolveEffectImagePath(ctx.assetRoot, e.Path)
		if err != nil {
			return e, err
		}
		if e.X, err = tablePositionValidated(tb, "x", "(W-w)/2"); err != nil {
			return e, err
		}
		if e.Y, err = tablePositionValidated(tb, "y", "72"); err != nil {
			return e, err
		}
		e.Width = tableInt(tb, "width", 0)
		e.Height = tableInt(tb, "height", 0)
		if e.Width < 0 || e.Width > 2160 {
			return e, fmt.Errorf("width %d outside range 0..2160", e.Width)
		}
		if e.Height < 0 || e.Height > 3840 {
			return e, fmt.Errorf("height %d outside range 0..3840", e.Height)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0, ctx.short.DurationSeconds, ctx.short.DurationSeconds, ctx.short.DurationSeconds)
		if err := setEffectFades(tb, &e); err != nil {
			return e, err
		}
	case EffectGrade:
		e.Contrast = tableFloat(tb, "contrast", 1)
		e.Saturation = tableFloat(tb, "saturation", 1)
		e.Gamma = tableFloat(tb, "gamma", 1)
		if e.Contrast <= 0 || e.Contrast > 4 {
			return e, fmt.Errorf("contrast %.3f outside range 0..4", e.Contrast)
		}
		if e.Saturation < 0 || e.Saturation > 4 {
			return e, fmt.Errorf("saturation %.3f outside range 0..4", e.Saturation)
		}
		if e.Gamma <= 0 || e.Gamma > 4 {
			return e, fmt.Errorf("gamma %.3f outside range 0..4", e.Gamma)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, 0, 0, ctx.short.DurationSeconds, ctx.short.DurationSeconds, ctx.short.DurationSeconds)
	case EffectKillfeed:
		var err error
		if e.X, err = tablePositionValidated(tb, "x", "W-w-18"); err != nil {
			return e, err
		}
		if e.Y, err = tablePositionValidated(tb, "y", "438"); err != nil {
			return e, err
		}
		e.Width = tableInt(tb, "width", 430)
		e.Height = tableInt(tb, "height", 0)
		e.CropX = tableInt(tb, "crop_x", 1558)
		e.CropY = tableInt(tb, "crop_y", 64)
		e.CropWidth = tableInt(tb, "crop_width", 360)
		e.CropHeight = tableInt(tb, "crop_height", 110)
		if e.Width < 0 || e.Width > 2160 {
			return e, fmt.Errorf("width %d outside range 0..2160", e.Width)
		}
		if e.Height < 0 || e.Height > 3840 {
			return e, fmt.Errorf("height %d outside range 0..3840", e.Height)
		}
		if e.CropX < 0 || e.CropX > 3840 {
			return e, fmt.Errorf("crop_x %d outside range 0..3840", e.CropX)
		}
		if e.CropY < 0 || e.CropY > 2160 {
			return e, fmt.Errorf("crop_y %d outside range 0..2160", e.CropY)
		}
		if e.CropWidth <= 0 || e.CropWidth > 3840 {
			return e, fmt.Errorf("crop_width %d outside range 1..3840", e.CropWidth)
		}
		if e.CropHeight <= 0 || e.CropHeight > 2160 {
			return e, fmt.Errorf("crop_height %d outside range 1..2160", e.CropHeight)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0.35, 2.80, 3.15, ctx.short.DurationSeconds)
		if err := setEffectFades(tb, &e); err != nil {
			return e, err
		}
	case EffectShake:
		e.Amplitude = tableFloat(tb, "amplitude", 14)
		if e.Amplitude < 2 || e.Amplitude > 32 {
			return e, fmt.Errorf("amplitude %.3f outside range 2..32", e.Amplitude)
		}
		e.Frequency = tableFloat(tb, "frequency", 16)
		if e.Frequency < 4 || e.Frequency > 40 {
			return e, fmt.Errorf("frequency %.3f outside range 4..40", e.Frequency)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0.04, 0.36, 0.40, ctx.short.DurationSeconds)
	case EffectChroma:
		e.Amplitude = tableFloat(tb, "intensity", 8)
		if e.Amplitude < 1 || e.Amplitude > 24 {
			return e, fmt.Errorf("intensity %.3f outside range 1..24", e.Amplitude)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0.04, 0.16, 0.20, ctx.short.DurationSeconds)
	case EffectGlitch:
		e.Amplitude = tableFloat(tb, "intensity", 10)
		if e.Amplitude < 1 || e.Amplitude > 24 {
			return e, fmt.Errorf("intensity %.3f outside range 1..24", e.Amplitude)
		}
		e.StartSeconds, e.EndSeconds, e.AtSeconds = effectWindow(tb, defaultEventTime(ctx), 0.02, 0.12, 0.14, ctx.short.DurationSeconds)
	default:
		return e, fmt.Errorf("unknown effect type %q", typ)
	}
	if e.EndSeconds <= e.StartSeconds {
		return e, fmt.Errorf("end %.3f must be greater than start %.3f", e.EndSeconds, e.StartSeconds)
	}
	if err := validateEffectStringSizes(e); err != nil {
		return e, err
	}
	return e, nil
}

func effectsAssetRoot(source effectsSource) string {
	if strings.TrimSpace(source.Path) == "" {
		return ""
	}
	return filepath.Dir(source.Path)
}

func boundedLuaStringRep(L *lua.LState) int {
	value := L.CheckString(1)
	count := L.CheckInt(2)
	separator := L.OptString(3, "")
	if count < 0 {
		L.RaiseError("string.rep count must be non-negative")
		return 0
	}
	if count == 0 {
		L.Push(lua.LString(""))
		return 1
	}
	if len(value) > maxEffectStringBytes/count {
		L.RaiseError("string.rep result exceeds %d bytes", maxEffectStringBytes)
		return 0
	}
	valueBytes := len(value) * count
	if count > 1 {
		if len(separator) > (maxEffectStringBytes-valueBytes)/(count-1) {
			L.RaiseError("string.rep result exceeds %d bytes", maxEffectStringBytes)
			return 0
		}
	}
	L.Push(lua.LString(strings.Repeat(value+separator, count-1) + value))
	return 1
}

func validateEffectStringSizes(effect Effect) error {
	fields := []struct {
		name  string
		value string
	}{
		{"color", effect.Color},
		{"value", effect.Value},
		{"path", effect.Path},
		{"x", effect.X},
		{"y", effect.Y},
		{"fontfile", effect.FontFile},
		{"font_color", effect.FontColor},
		{"box_color", effect.BoxColor},
		{"shadow_color", effect.ShadowColor},
		{"border_color", effect.BorderColor},
		{"source", effect.Source},
	}
	for _, field := range fields {
		if len(field.value) > maxEffectStringBytes {
			return fmt.Errorf("%s exceeds %d bytes", field.name, maxEffectStringBytes)
		}
	}
	return nil
}

func resolveEffectImagePath(root, raw string) (string, error) {
	root = strings.TrimSpace(root)
	raw = strings.TrimSpace(raw)
	if root == "" {
		return "", fmt.Errorf("image effects require an external effects script")
	}
	if filepath.IsAbs(raw) || filepath.VolumeName(raw) != "" ||
		strings.HasPrefix(raw, `\\`) || strings.HasPrefix(raw, "//") ||
		strings.Contains(raw, "://") {
		return "", fmt.Errorf("image path %q must be relative to the effects script", raw)
	}
	resolvedRoot, err := pathguard.Resolve(root)
	if err != nil {
		return "", fmt.Errorf("resolve effects asset root: %w", err)
	}
	resolvedRoot, err = filepath.Abs(resolvedRoot)
	if err != nil {
		return "", fmt.Errorf("resolve effects asset root: %w", err)
	}
	candidate, err := filepath.Abs(filepath.Join(resolvedRoot, raw))
	if err != nil {
		return "", fmt.Errorf("resolve image path: %w", err)
	}
	candidate, err = pathguard.Resolve(candidate)
	if err != nil {
		return "", fmt.Errorf("resolve image path %q: %w", raw, err)
	}
	inside, err := pathWithinEffectsRoot(resolvedRoot, candidate)
	if err != nil {
		return "", fmt.Errorf("validate image path %q: %w", raw, err)
	}
	if !inside {
		return "", fmt.Errorf("image path %q escapes the effects script directory", raw)
	}
	info, err := os.Stat(candidate)
	if err != nil {
		return "", fmt.Errorf("stat image path %q: %w", raw, err)
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("image path %q is not a regular file", raw)
	}
	return candidate, nil
}

func pathWithinEffectsRoot(root, candidate string) (bool, error) {
	if runtime.GOOS == "windows" && !strings.EqualFold(filepath.VolumeName(root), filepath.VolumeName(candidate)) {
		return false, nil
	}
	relative, err := filepath.Rel(root, candidate)
	if err != nil {
		return false, err
	}
	if relative == "." || filepath.IsAbs(relative) {
		return false, nil
	}
	parent := ".." + string(filepath.Separator)
	if relative == ".." || strings.HasPrefix(relative, parent) {
		return false, nil
	}
	return true, nil
}

func setEffectFades(tb *lua.LTable, e *Effect) error {
	var err error
	e.FadeInSeconds, err = tableFadeSeconds(tb, "fade_in")
	if err != nil {
		return err
	}
	e.FadeOutSeconds, err = tableFadeSeconds(tb, "fade_out")
	if err != nil {
		return err
	}
	return nil
}

func tableFadeSeconds(tb *lua.LTable, key string) (float64, error) {
	value, ok := tableOptionalFloat(tb, key)
	if !ok {
		return 0, nil
	}
	if value < 0 || value > 5 {
		return 0, fmt.Errorf("%s %.3f outside range 0..5", key, value)
	}
	return value, nil
}

func defaultEventTime(ctx *effectEvalContext) float64 {
	if ctx.sourceKill != nil {
		return ctx.sourceKill.TimeSeconds
	}
	if ctx.sourceSmoke != nil {
		return ctx.sourceSmoke.TimeSeconds
	}
	return 0
}

func effectWindow(tb *lua.LTable, defaultAt, defaultPre, defaultPost, defaultDuration, clipDuration float64) (float64, float64, float64) {
	start, hasStart := tableOptionalFloat(tb, "start")
	end, hasEnd := tableOptionalFloat(tb, "end")
	at, hasAt := tableOptionalFloat(tb, "at")
	duration, hasDuration := tableOptionalFloat(tb, "duration")
	pre, hasPre := tableOptionalFloat(tb, "pre")
	post, hasPost := tableOptionalFloat(tb, "post")

	if !hasAt {
		at = defaultAt
	}
	if hasStart {
		at = start
		if hasDuration {
			end = start + duration
		} else if !hasEnd {
			end = start + defaultDuration
		}
	} else {
		if hasDuration && !hasPre && !hasPost {
			start = at
			end = at + duration
		} else {
			if !hasPre {
				pre = defaultPre
			}
			if !hasPost {
				post = defaultPost
			}
			start = at - pre
			end = at + post
		}
	}
	if start < 0 {
		start = 0
	}
	if clipDuration > 0 && end > clipDuration {
		end = clipDuration
	}
	return roundMillis(start), roundMillis(end), roundMillis(at)
}

func roundMillis(v float64) float64 {
	return math.Round(v*1000) / 1000
}

func tableString(tb *lua.LTable, key, def string) string {
	value := tb.RawGetString(key)
	if value == lua.LNil {
		return def
	}
	return lua.LVAsString(value)
}

// tableColor reads a colour from a Lua table, trims it, and validates it as a
// plain FFmpeg colour spec. It returns the exact string it validated, so the
// stored value always matches what was checked (no validate/use gap).
func tableColor(tb *lua.LTable, key, def string) (string, error) {
	value := strings.TrimSpace(tableString(tb, key, def))
	return value, validateEffectColor(key, value)
}

// tablePositionValidated reads a position from a Lua table and validates it as a
// safe FFmpeg position expression, since it is interpolated unescaped into the
// drawtext/overlay filtergraph.
func tablePositionValidated(tb *lua.LTable, key, def string) (string, error) {
	value := tablePosition(tb, key, def)
	return value, validateEffectPosition(key, value)
}

func tablePosition(tb *lua.LTable, key, def string) string {
	value := tb.RawGetString(key)
	switch v := value.(type) {
	case lua.LNumber:
		return fmt.Sprintf("%.0f", float64(v))
	case lua.LString:
		return string(v)
	default:
		return def
	}
}

func tableInt(tb *lua.LTable, key string, def int) int {
	value := tb.RawGetString(key)
	if n, ok := value.(lua.LNumber); ok {
		return int(math.Round(float64(n)))
	}
	return def
}

func tableFloat(tb *lua.LTable, key string, def float64) float64 {
	if value, ok := tableOptionalFloat(tb, key); ok {
		return value
	}
	return def
}

func tableOptionalFloat(tb *lua.LTable, key string) (float64, bool) {
	value := tb.RawGetString(key)
	if n, ok := value.(lua.LNumber); ok {
		return float64(n), true
	}
	return 0, false
}

func (short ShortEdit) segmentLuaTable(L *lua.LState) *lua.LTable {
	tb := L.NewTable()
	tb.RawSetString("id", lua.LString(short.SegmentID))
	tb.RawSetString("preset", lua.LString(short.Preset))
	tb.RawSetString("player", lua.LString(short.Player))
	tb.RawSetString("map", lua.LString(short.Map))
	tb.RawSetString("kill_count", lua.LNumber(short.KillCount))
	tb.RawSetString("smoke_count", lua.LNumber(short.SmokeCount))
	tb.RawSetString("utility_count", lua.LNumber(short.SmokeCount))
	tb.RawSetString("primary_weapon", lua.LString(short.PrimaryWeapon))
	tb.RawSetString("primary_smoke", lua.LString(short.PrimarySmoke))
	tb.RawSetString("label", lua.LString(short.Label))
	tb.RawSetString("headline", lua.LString(short.Headline))
	tb.RawSetString("duration", lua.LNumber(short.DurationSeconds))
	return tb
}

func smokeLuaTable(L *lua.LState, short ShortEdit, smoke SmokeCue) *lua.LTable {
	tb := L.NewTable()
	tb.RawSetString("segment_id", lua.LString(short.SegmentID))
	tb.RawSetString("preset", lua.LString(short.Preset))
	tb.RawSetString("duration", lua.LNumber(short.DurationSeconds))
	tb.RawSetString("id", lua.LString(smoke.ID))
	tb.RawSetString("type", lua.LString(smoke.Type))
	tb.RawSetString("round", lua.LNumber(smoke.Round))
	tb.RawSetString("throw_tick", lua.LNumber(smoke.ThrowTick))
	tb.RawSetString("pop_tick", lua.LNumber(smoke.PopTick))
	tb.RawSetString("expire_tick", lua.LNumber(smoke.ExpireTick))
	tb.RawSetString("time", lua.LNumber(smoke.TimeSeconds))
	tb.RawSetString("pop_time", lua.LNumber(smoke.PopTimeSeconds))
	tb.RawSetString("throw_place", lua.LString(smoke.ThrowPlace))
	tb.RawSetString("throw_action", lua.LString(smoke.ThrowAction))
	tb.RawSetString("throw_click", lua.LString(smoke.ThrowClick))
	tb.RawSetString("view_yaw", lua.LNumber(smoke.ViewYaw))
	tb.RawSetString("view_pitch", lua.LNumber(smoke.ViewPitch))
	tb.RawSetString("stance", lua.LString(smoke.Stance))
	tb.RawSetString("movement", lua.LString(smoke.Movement))
	tb.RawSetString("speed_2d", lua.LNumber(smoke.Speed2D))
	tb.RawSetString("on_ground", lua.LBool(smoke.OnGround))
	tb.RawSetString("walking", lua.LBool(smoke.Walking))
	tb.RawSetString("ducking", lua.LBool(smoke.Ducking))
	tb.RawSetString("destination", lua.LString(smoke.Destination))
	tb.RawSetString("from_area", lua.LString(smoke.FromArea))
	tb.RawSetString("side", lua.LString(smoke.Side))
	tb.RawSetString("match_id", lua.LString(smoke.MatchID))
	tb.RawSetString("confidence", lua.LNumber(smoke.Confidence))
	tb.RawSetString("distance_units", lua.LNumber(smoke.DistanceUnits))
	tb.RawSetString("landing_x", lua.LNumber(smoke.LandingPos[0]))
	tb.RawSetString("landing_y", lua.LNumber(smoke.LandingPos[1]))
	tb.RawSetString("landing_z", lua.LNumber(smoke.LandingPos[2]))
	tb.RawSetString("throw_x", lua.LNumber(smoke.ThrowPos[0]))
	tb.RawSetString("throw_y", lua.LNumber(smoke.ThrowPos[1]))
	tb.RawSetString("throw_z", lua.LNumber(smoke.ThrowPos[2]))
	tb.RawSetString("throw_eye_x", lua.LNumber(smoke.ThrowEyePos[0]))
	tb.RawSetString("throw_eye_y", lua.LNumber(smoke.ThrowEyePos[1]))
	tb.RawSetString("throw_eye_z", lua.LNumber(smoke.ThrowEyePos[2]))
	tb.RawSetString("matched", lua.LBool(smoke.Matched))
	return tb
}

func killLuaTable(L *lua.LState, short ShortEdit, kill KillCue) *lua.LTable {
	tb := L.NewTable()
	tb.RawSetString("segment_id", lua.LString(short.SegmentID))
	tb.RawSetString("preset", lua.LString(short.Preset))
	tb.RawSetString("tick", lua.LNumber(kill.Tick))
	tb.RawSetString("time", lua.LNumber(kill.TimeSeconds))
	tb.RawSetString("weapon", lua.LString(kill.Weapon))
	tb.RawSetString("victim", lua.LString(kill.Victim))
	tb.RawSetString("headshot", lua.LBool(kill.Headshot))
	tb.RawSetString("wallbang", lua.LBool(kill.Wallbang))
	return tb
}
