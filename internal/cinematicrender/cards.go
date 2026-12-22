package cinematicrender

import (
	"fmt"
	"strings"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/mediafont"
)

const assHeader = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,%[1]s,120,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,4,3,1,110,110,190,1
Style: Subtitle,%[1]s,52,&H00E6E6E6,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,3,2,1,110,110,130,1
Style: Counter,%[1]s,96,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,4,3,3,110,110,120,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`

func cardScript(plan cinematic.Plan, offset int) string {
	events := strings.Builder{}
	add := func(style string, from, to int, text string) {
		fadeIn := 150
		if from < offset {
			fadeIn = 0
		}
		from, to = max(0, from-offset), to-offset
		if to > from && text != "" {
			fmt.Fprintf(&events, "Dialogue: 0,%s,%s,%s,,0,0,0,,{\\fad(%d,150)}%s\n", assTime(from), assTime(to), style, fadeIn, assText(text))
		}
	}
	for _, card := range plan.Cards {
		add("Title", card.FrameStart, card.FrameEnd, card.Title)
		add("Subtitle", card.FrameStart, card.FrameEnd, card.Subtitle)
	}
	if plan.Options.Counter {
		for i, accent := range plan.Accents {
			end := plan.TotalFrames
			if i+1 < len(plan.Accents) {
				end = plan.Accents[i+1].Frame
			}
			add("Counter", accent.Frame, end, fmt.Sprint(accent.Count))
		}
	}
	if events.Len() == 0 {
		return ""
	}
	return fmt.Sprintf(assHeader, mediafont.FamilyName) + events.String()
}

func assTime(frame int) string {
	centis := frame * 100 / cinematic.OutputFPS
	return fmt.Sprintf("%d:%02d:%02d.%02d", centis/360000, centis/6000%60, centis/100%60, centis%100)
}

func assText(text string) string {
	return strings.NewReplacer(`\`, `/`, "{", "(", "}", ")", "\n", " ", "\r", " ").Replace(text)
}
