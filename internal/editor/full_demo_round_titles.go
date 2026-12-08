package editor

import (
	"fmt"
	"math"
	"path/filepath"
	"strings"

	"github.com/rechedev9/cliphub/internal/demooverlay"
)

const (
	fullDemoRoundTitleSourcePrefix = "full-demo-round-title-"
	fullDemoRoundTitleMinSeconds   = 1.5
)

func fullDemoRoundTitleEffects(manifest *Manifest, short ShortEdit) ([]Effect, error) {
	d := short.FullDemo.Effective
	if len(d.Options.RoundTitles) == 0 {
		return nil, nil
	}
	palette := demooverlay.DesignPalette(d.Options.Overlays)
	var effects []Effect
	for _, rt := range d.Options.RoundTitles {
		title := strings.TrimSpace(rt.Title)
		if title == "" {
			continue
		}
		window, ok := fullDemoRoundTitleWindow(short, rt.Round)
		if !ok {
			continue
		}
		path := filepath.Join(manifest.OutputDir, fmt.Sprintf("%s%03d.png", fullDemoRoundTitleSourcePrefix, rt.Round))
		if err := demooverlay.RenderRoundTitlePNG(demooverlay.RoundTitleCard{Round: rt.Round, Title: title}, palette, path); err != nil {
			return nil, err
		}
		effects = append(effects, fullDemoRoundTitleEffect(rt.Round, path, window))
	}
	return effects, nil
}

func fullDemoRoundTitleWindow(short ShortEdit, roundNumber int) (fullDemoStoryWindow, bool) {
	d := short.FullDemo.Effective
	roundID := ""
	for _, round := range d.Rounds {
		if round.Number == roundNumber {
			roundID = round.ID
			break
		}
	}
	if roundID == "" {
		return fullDemoStoryWindow{}, false
	}
	for _, item := range d.Timeline {
		if item.Role != "round" || item.IsHook() || item.SourceRef != roundID || item.SourceOffsetFrames != 0 {
			continue
		}
		start, last := fullDemoRoundItemSeconds(item)
		for _, effect := range short.Effects {
			if (effect.Source == "full-demo-intro" || effect.Source == fullDemoHalftimeSource) && effect.StartSeconds < start+demooverlay.RoundTitleSeconds && effect.EndSeconds > start {
				start = max(start, effect.EndSeconds+fullDemoStoryGapSeconds)
			}
			if effect.Source == "full-demo-outro" {
				last = math.Min(last, effect.StartSeconds-fullDemoStoryGapSeconds)
			}
		}
		end := math.Min(start+demooverlay.RoundTitleSeconds, last)
		if end-start < fullDemoRoundTitleMinSeconds {
			return fullDemoStoryWindow{}, false
		}
		return fullDemoStoryWindow{start: start, end: end}, true
	}
	return fullDemoStoryWindow{}, false
}

func fullDemoRoundTitleEffect(roundNumber int, path string, window fullDemoStoryWindow) Effect {
	return Effect{
		Type:           EffectImage,
		Path:           path,
		Source:         fmt.Sprintf("%s%03d", fullDemoRoundTitleSourcePrefix, roundNumber),
		X:              "0",
		Y:              fullDemoStorySlide(window, -demooverlay.RoundTitleSlidePixels, 0),
		Width:          demooverlay.FrameWidth,
		Height:         demooverlay.FrameHeight,
		StartSeconds:   window.start,
		EndSeconds:     window.end,
		FadeInSeconds:  demooverlay.IntroOverlaySlideSeconds,
		FadeOutSeconds: demooverlay.IntroOverlaySlideOutSeconds,
	}
}
