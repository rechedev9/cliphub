package narration

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

type CaptionFrame struct {
	Width, Height int
	Font          string
	StartSeconds  float64
	VideoSeconds  float64
}

const (
	captionWords = 2
	captionRunes = 14
	captionHold  = 0.25
	captionJoin  = 0.6
)

func CaptionsASS(t Track, f CaptionFrame) (string, error) {
	if f.Width < 320 || f.Height < 320 || f.VideoSeconds <= 0 {
		return "", errors.New("invalid caption frame")
	}
	size := int(math.Round(float64(min(f.Width, f.Height)) * 0.072))
	var b strings.Builder
	fmt.Fprintf(&b, "[Script Info]\nScriptType: v4.00+\nPlayResX: %d\nPlayResY: %d\nScaledBorderAndShadow: yes\nWrapStyle: 2\n\n", f.Width, f.Height)
	b.WriteString("[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n")
	fmt.Fprintf(&b, "Style: Narration,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,0,0,0,0,100,100,1,0,1,%d,%d,5,40,40,0,1\n\n",
		f.Font, size, max(3, size/12), max(1, size/24))
	b.WriteString("[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
	x, y := f.Width/2, int(math.Round(float64(f.Height)*0.6))
	for _, c := range captionCues(t.Words) {
		start := f.StartSeconds + c.start
		end := min(f.StartSeconds+c.end, f.VideoSeconds)
		if end-start < 0.05 {
			continue
		}
		fmt.Fprintf(&b, "Dialogue: 0,%s,%s,Narration,,0,0,0,,{\\pos(%d,%d)\\fscx86\\fscy86\\t(0,90,\\fscx100\\fscy100)}%s\n", clock(start), clock(end), x, y, c.text)
	}
	return b.String(), nil
}

type captionCue struct {
	text       string
	start, end float64
}

func captionCues(words []TimedWord) []captionCue {
	var cues []captionCue
	var group []TimedWord
	letters := 0
	flush := func() {
		if len(group) == 0 {
			return
		}
		parts := make([]string, len(group))
		for i, w := range group {
			parts[i] = styled(w)
		}
		cues = append(cues, captionCue{text: strings.Join(parts, " "), start: group[0].Start, end: group[len(group)-1].End + captionHold})
		group, letters = nil, 0
	}
	for _, w := range words {
		n := utf8.RuneCountInString(w.Text)
		if len(group) > 0 && (len(group) == captionWords || letters+n > captionRunes || w.Start-group[len(group)-1].End >= captionJoin) {
			flush()
		}
		group = append(group, w)
		letters += n
		if strings.TrimRight(w.Text, ".?!,…") != w.Text {
			flush()
		}
	}
	flush()
	for i := range cues[:max(0, len(cues)-1)] {
		if next := cues[i+1].start; next-cues[i].end < captionJoin {
			cues[i].end = next
		}
	}
	return cues
}

func styled(w TimedWord) string {
	text := escapeASS(strings.ToUpper(w.Text))
	if w.Emphasis {
		return "{\\c&H3FD2FF&}" + text + "{\\c&HFFFFFF&}"
	}
	return text
}

func clock(seconds float64) string {
	cs := int64(math.Round(max(0, seconds) * 100))
	return fmt.Sprintf("%d:%02d:%02d.%02d", cs/360000, cs/6000%60, cs/100%60, cs%100)
}

func escapeASS(value string) string {
	return strings.NewReplacer("\\", "＼", "{", "｛", "}", "｝").Replace(value)
}
