package replayvideo

import (
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/mediafont"
)

var subtitlePalette = [5]string{"4FD7FF", "FFC85C", "87E76E", "4A9FFF", "D08FFF"}

func BuildASS(p Plan) (string, error) {
	if err := p.Validate(); err != nil {
		return "", err
	}
	if !p.HasOverlays() {
		return "", nil
	}
	side := min(p.Width, p.Height)
	titleSize := max(16, int(math.Round(float64(side)*0.036)))
	noteSize := max(14, int(math.Round(float64(side)*0.028)))
	subSize := max(14, int(math.Round(float64(side)*0.030)))
	margin := max(14, int(math.Round(float64(side)*0.03)))

	var b strings.Builder
	fmt.Fprintf(&b, "[Script Info]\nScriptType: v4.00+\nPlayResX: %d\nPlayResY: %d\nScaledBorderAndShadow: yes\nWrapStyle: 0\n\n", p.Width, p.Height)
	b.WriteString("[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n")
	fmt.Fprintf(&b, "Style: Banner,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,3,%d,0,8,%d,%d,%d,1\n",
		mediafont.FamilyName, titleSize, max(3, titleSize/6), margin, margin, margin)
	fmt.Fprintf(&b, "Style: Note,%s,%d,&H00E8ECF2,&H00E8ECF2,&H00000000,&H96000000,0,0,0,0,100,100,0,0,3,%d,0,8,%d,%d,%d,1\n",
		mediafont.FamilyName, noteSize, max(3, noteSize/6), margin, margin, margin+titleSize+16)
	fmt.Fprintf(&b, "Style: Subtitle,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,%d,1,2,%d,%d,%d,1\n\n",
		mediafont.FamilyName, subSize, max(2, subSize/12), margin, margin, margin)
	b.WriteString("[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")

	totalSec := p.Seconds()
	titleText := strings.TrimSpace(p.Title)
	noteText := strings.TrimSpace(p.Note)
	hasSegBanner := false
	segOffset := 0.0
	for _, seg := range p.Segments {
		segDur := float64(seg.Frames) / float64(p.FPS)
		segTitle := strings.TrimSpace(seg.Title)
		segNote := strings.TrimSpace(seg.Note)
		if segTitle != "" || segNote != "" {
			hasSegBanner = true
			topText := segTitle
			if topText == "" {
				topText = titleText
			}
			if topText != "" {
				fmt.Fprintf(&b, "Dialogue: 1,%s,%s,Banner,,0,0,0,,%s\n", assClock(segOffset), assClock(segOffset+segDur), assEscape(topText))
			}
			if segNote != "" {
				fmt.Fprintf(&b, "Dialogue: 1,%s,%s,Note,,0,0,0,,%s\n", assClock(segOffset), assClock(segOffset+segDur), assEscape(segNote))
			} else if noteText != "" {
				fmt.Fprintf(&b, "Dialogue: 1,%s,%s,Note,,0,0,0,,%s\n", assClock(segOffset), assClock(segOffset+segDur), assEscape(noteText))
			}
		}
		segOffset += segDur
	}
	if !hasSegBanner {
		if titleText != "" {
			fmt.Fprintf(&b, "Dialogue: 1,%s,%s,Banner,,0,0,0,,%s\n", assClock(0), assClock(totalSec), assEscape(titleText))
		}
		if noteText != "" {
			fmt.Fprintf(&b, "Dialogue: 1,%s,%s,Note,,0,0,0,,%s\n", assClock(0), assClock(totalSec), assEscape(noteText))
		}
	}

	cues := slices.Clone(p.Subtitles)
	slices.SortStableFunc(cues, func(a, b SubtitleCue) int {
		switch {
		case a.StartSeconds < b.StartSeconds:
			return -1
		case a.StartSeconds > b.StartSeconds:
			return 1
		}
		return 0
	})
	for _, c := range cues {
		text := strings.TrimSpace(c.Text)
		if text == "" {
			continue
		}
		start := max(0, c.StartSeconds)
		end := min(totalSec, c.EndSeconds)
		if end-start < 0.05 {
			continue
		}
		line := assEscape(text)
		if speaker := strings.TrimSpace(c.Speaker); speaker != "" {
			colour := subtitlePalette[((c.Slot%len(subtitlePalette))+len(subtitlePalette))%len(subtitlePalette)]
			line = fmt.Sprintf("{\\c&H%s&}%s:{\\c&HFFFFFF&} %s", colour, assEscape(speaker), line)
		}
		fmt.Fprintf(&b, "Dialogue: 0,%s,%s,Subtitle,,0,0,0,,%s\n", assClock(start), assClock(end), line)
	}
	return b.String(), nil
}

func assClock(seconds float64) string {
	if seconds < 0 {
		seconds = 0
	}
	cs := int64(math.Round(seconds * 100))
	return fmt.Sprintf("%d:%02d:%02d.%02d", cs/360000, cs/6000%60, cs/100%60, cs%100)
}

func assEscape(value string) string {
	return strings.NewReplacer("\\", "＼", "{", "｛", "}", "｝", "\r\n", `\N`, "\n", `\N`, "\r", " ").Replace(value)
}
