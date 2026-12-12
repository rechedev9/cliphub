package editor

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

func phonkTransitions(s ShortEdit) []Effect {
	if s.Phonk == nil || redlinePreset(s.Preset) || s.Transition != TransitionZoomWhip {
		return nil
	}
	var cuts []Effect
	for i, p := range s.Parts {
		if i == 0 || p.IsHook || isVictimReplayPart(p) || isVictimReplayPart(s.Parts[i-1]) {
			continue
		}
		t := p.TimelineStartSeconds
		cuts = append(cuts, Effect{Type: EffectZoom, AtSeconds: t, StartSeconds: max(0, t-.17), EndSeconds: min(s.DurationSeconds, t+.24), Scale: 1.48, Source: "phonk-cut"})
	}
	return cuts
}

func phonkFilters(s ShortEdit) []string {
	if s.Phonk == nil {
		return nil
	}
	if cinemaPreset(s.Preset) {
		return cinemaFilters(s)
	}
	if s.Preset == PresetRedline {
		return redlineFilters(s)
	}
	drop := s.Phonk.DropSeconds
	filters := []string{"eq=contrast=1.09:saturation=1.32:gamma=1.04"}
	var blur []string
	if drop > .25 {
		filters = append(filters, fmt.Sprintf("eq=saturation=0.18:brightness=-0.08:enable='lt(t,%.4f)'", drop-.025),
			fmt.Sprintf("eq=brightness=0.16:enable='between(t,%.4f,%.4f)'", drop-.025, drop+.028))
		blur = append(blur, fmt.Sprintf("between(t,%.4f,%.4f)", drop-.09, drop-.025))
	}
	for _, e := range s.Effects {
		if e.Source == "phonk-cut" {
			blur = append(blur, fmt.Sprintf("between(t,%.4f,%.4f)", e.AtSeconds-.056, e.AtSeconds+.066))
		}
	}
	if len(blur) > 0 {
		enable := ":enable='" + strings.Join(blur, "+") + "'"
		taps := []string{"p(X,Y)"}
		for i := 1; i <= 6; i++ {
			k := float64(i) * .013
			taps = append(taps, fmt.Sprintf("p(X+(W/2-X)*%.3f,Y+(H/2-Y)*%.3f)", k, k))
		}
		filters = append(filters, "geq=lum='("+strings.Join(taps, "+")+")/7':cb='p(X,Y)':cr='p(X,Y)':interpolation=nearest"+enable, "chromashift=cbh=12:crh=-12"+enable)
	}
	name := strings.ToUpper(strings.TrimSpace(s.Player))
	if name == "" || drop < .58 || s.Intro || s.HookText || openingPlayerCard(s) != "" || len(s.Parts) > 0 && (s.Parts[0].IsHook || s.Parts[0].Player != "") {
		return filters
	}
	w, h := outputDimensions(s)
	size := min(w/4, w/utf8.RuneCountInString(name))
	title := Effect{Value: name, Bold: true, BoxColor: "none", FontColor: "0xE7FF46", Size: size,
		X: "(w-text_w)/2+w*0.22*exp(-28*t)", Y: "(h-text_h)/2-h*0.135", EndSeconds: min(1.1, drop-.12), FadeOutSeconds: .14,
		ShadowColor: "0xF82558", ShadowX: -w / 110, ShadowY: w / 120, BorderColor: "0x131023", BorderWidth: w / 200}
	filters = append(filters, drawTextEffect(title))
	if label := strings.TrimPrefix(strings.ToLower(s.Map), "de_"); label != "" {
		title.Value = strings.ToUpper(label)
		title.Size = h / 39
		title.X = "(w-text_w)/2-w*0.22*exp(-18*t)"
		title.FontColor = "white"
		title.ShadowColor = ""
		title.Y = fmt.Sprintf("h*0.365+%d", size/2+12)
		filters = append(filters, drawTextEffect(title))
	}
	return filters
}
