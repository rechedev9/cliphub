package editor

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/mediafont"
)

func redlineIntro(s ShortEdit) float64 {
	if s.Intro || s.HookText || openingPlayerCard(s) != "" || len(s.Parts) > 0 && (s.Parts[0].IsHook || s.Parts[0].Player != "") || strings.TrimSpace(s.Player) == "" {
		return 0
	}
	end := min(1.05, s.Phonk.DropSeconds-.18)
	if end < .4 {
		return 0
	}
	return end
}

func redlineCuts(s ShortEdit) []float64 {
	if s.Transition != TransitionCut {
		return nil
	}
	var cuts []float64
	for i, p := range s.Parts {
		if i > 0 && !p.IsHook && !isVictimReplayPart(p) && !isVictimReplayPart(s.Parts[i-1]) {
			cuts = append(cuts, p.TimelineStartSeconds)
		}
	}
	return cuts
}

func redlineFilters(s ShortEdit) []string {
	filters := []string{"eq=contrast=1.065:saturation=1.12:gamma=1.025"}
	var windows []string
	if end := redlineIntro(s); end > 0 {
		windows = append(windows, fmt.Sprintf("lt(t,%.3f)", end-.07))
	}
	for _, t := range redlineCuts(s) {
		windows = append(windows, fmt.Sprintf("between(t,%.3f,%.3f)", t-.05, t+.04))
	}
	if len(windows) > 0 {
		ink := "pseudocolor=index=0:c0='if(lt(val,88),16+val*0.15,if(lt(val,182),64+val*0.23,218))':c1='if(lt(val,88),132,if(lt(val,182),99,110))':c2='if(lt(val,88),132,if(lt(val,182),221,139))'"
		filters = append(filters, ink+":enable='"+strings.Join(windows, "+")+"'")
	}
	return filters
}

func writeRedline(s *ShortEdit) error {
	if !redlinePreset(s.Preset) || s.Phonk == nil {
		return nil
	}
	path := s.Output + ".redline.ass"
	font, err := mediafont.Materialize()
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return err
	}
	if err = os.WriteFile(path, []byte(redlineScript(*s)), 0o600); err != nil {
		return err
	}
	s.redlineASS = customhud.ASSFilter(path, filepath.Dir(font), false)
	return nil
}

type redlineArt struct{ strings.Builder }

func (a *redlineArt) draw(layer int, start, end float64, tags, content string) {
	if end <= max(0, start) {
		return
	}
	fmt.Fprintf(&a.Builder, "Dialogue: %d,%s,%s,Ink,,0,0,0,,{%s}%s\n", layer, compileASSClock(start), compileASSClock(end), tags, content)
}

const (
	inkBlack = `\1c&H161016&`
	inkRed   = `\1c&H1632FF&`
	inkPaper = `\1c&HDBF3FF&`
	inkShape = `\an7\p1\i0`
)

func redlineScript(s ShortEdit) string {
	var a redlineArt
	fmt.Fprintf(&a.Builder, `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Ink,%s,96,&H00DBF3FF,&H00DBF3FF,&H00161016,&H00161016,-1,-1,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`, mediafont.FamilyName)
	if cinemaPreset(s.Preset) {
		a.cinema(s)
		return a.String()
	}
	if end := redlineIntro(s); end > 0 {
		a.title(s, end)
	}
	for _, t := range redlineCuts(s) {
		a.slash(t)
	}
	times := killTimes(s.Kills, s.DurationSeconds)
	for i, t := range times {
		end := min(s.DurationSeconds, t+.64)
		if i+1 < len(times) {
			end = min(end, times[i+1])
		}
		if end-t < .1 {
			continue
		}
		a.burst(t, min(t+.21, end))
		if s.KillCounter || s.Overlays.PlayBadges || s.SubtitlesASS != "" || s.Overlays.VerticalHUD != nil {
			continue
		}
		if start, _, ok := statsCardWindow(s); ok {
			end = min(start, end)
		}
		if end-t >= .25 {
			a.stamp(i+1, len(times), t, end)
		}
	}
	return a.String()
}

func (a *redlineArt) title(s ShortEdit, end float64) {
	name := strings.ToUpper(strings.TrimSpace(s.Player))
	venue := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(s.Map)), "de_")
	if venue == "dust2" {
		venue = "dust II"
	}
	var screen strings.Builder
	for y := 0; y < 360; y += 18 {
		r := 7 - y/58
		for x := (y / 18 % 2) * 9; x < 1080; x += 18 {
			fmt.Fprintf(&screen, "m %d %d l %d %d %d %d %d %d ", x-r, y, x, y-r, x+r, y, x, y+r)
		}
	}
	background := inkShape + inkRed + `\pos(0,0)`
	const canvas = "m 0 0 l 1080 0 1080 1920 0 1920"
	a.draw(0, 0, .16, background+`\fad(0,140)`, canvas)
	a.poster(name, venue, screen.String(), 0, end, false)
	a.slash(end - .04)
	if redlineLoop(s) {
		start := s.DurationSeconds - .38
		a.slash(start)
		a.draw(0, start, s.DurationSeconds, background+`\fad(75,0)`, canvas)
		a.poster(name, venue, screen.String(), start, s.DurationSeconds, true)
	}
}

func redlineLoop(s ShortEdit) bool {
	if s.Preset != PresetRedline || s.Phonk == nil || redlineIntro(s) == 0 || s.Outro || closingCardShown(s) || s.SubtitlesASS != "" || s.DurationSeconds < 3 {
		return false
	}
	if len(s.Parts) > 0 && isVictimReplayPart(s.Parts[len(s.Parts)-1]) {
		return false
	}
	for _, k := range s.Kills {
		if k.TimeSeconds > s.DurationSeconds-1.10 {
			return false
		}
	}
	return true
}

func (a *redlineArt) poster(name, venue, screen string, start, end float64, closing bool) {
	fade := `\fad(0,85)`
	black, red := `\pos(0,646)`, `\pos(0,735)`
	outline, solid := `\move(540,682,540,612,0,500)`, `\pos(540,831)`
	if closing {
		fade = `\fad(65,0)`
		black, red = `\move(-320,646,0,646,0,100)`, `\move(450,735,0,735,0,115)`
		outline, solid = `\move(770,682,540,682,0,135)`, `\move(245,831,540,831,0,100)`
	}
	a.draw(1, start, end, inkShape+inkBlack+`\pos(0,0)\alpha&H60&`+fade, screen)
	a.draw(1, start, end, inkShape+inkBlack+`\pos(1080,1920)\frz180\alpha&H60&`+fade, screen)
	a.draw(2, start, end, inkShape+inkBlack+black+fade, "m 0 165 l 1080 0 1080 247 0 387 326 307 0 342")
	a.draw(3, start, end, inkShape+inkRed+red+fade, "m 0 210 l 1080 0 955 38 1080 22 1080 95 0 239 200 191")
	width := min(94, 370/max(1, utf8.RuneCountInString(name)))
	tags := fmt.Sprintf(`\fs400\fscx%d\fscy140\frz9\fsp-9`, width)
	a.draw(4, start, end, tags+outline+`\1a&HFF&\3c&HDBF3FF&\bord3`+fade, compileASSEscape(name))
	a.draw(5, start, end, tags+inkPaper+solid+`\bord7\shad13`+fade, compileASSEscape(name))
	if venue != "" {
		a.draw(5, start, end, inkPaper+`\fs56\fsp8\frz9\pos(726,968)\bord4`+fade, compileASSEscape(strings.ToUpper(venue)))
	}
}

func (a *redlineArt) slash(t float64) {
	for i, strip := range []struct {
		color         string
		width, offset int
	}{{inkBlack, 188, 0}, {inkRed, 102, 105}, {inkPaper, 12, 246}} {
		h := strip.width
		x := strip.offset
		a.draw(6+i, t-.105, t+.105, inkShape+strip.color+fmt.Sprintf(`\move(%d,0,%d,0)`, -2030+x, 1260+x), fmt.Sprintf("m 0 1920 l 1010 0 %d 0 %d 1920", 1010+h, h))
	}
}

func (a *redlineArt) burst(t, end float64) {
	var lines strings.Builder
	for i := 0; i < 64; i++ {
		theta := float64(i) * math.Pi / 32
		x, y := math.Cos(theta), math.Sin(theta)
		f := .71 + float64((i*37)%19)*.012
		fmt.Fprintf(&lines, "m %.0f %.0f l %.0f %.0f %.0f %.0f ", 540+x*1050, 960+y*1740, 540+x*f*540, 960+y*f*960, 540+x*1050-y*float64(8+i%6*5), 960+y*1740+x*30)
	}
	a.draw(1, t, end, inkShape+inkPaper+`\pos(0,0)\fad(0,155)\alpha&H42&`, lines.String())
}

func (a *redlineArt) stamp(n, total int, start, end float64) {
	a.draw(2, start, end, inkShape+inkBlack+`\move(-310,1260,0,1260,0,85)\fad(0,130)`, "m 0 47 l 330 0 246 39 280 37 220 130 0 168")
	a.draw(3, start, end, inkShape+inkRed+`\move(-150,1360,0,1360,0,90)\fad(0,105)`, "m 0 37 l 315 0 198 30 242 28 0 61")
	a.draw(4, start, end, inkPaper+`\fs166\fsp-5\frz8\move(38,1334,116,1334,0,80)\bord3\fad(0,125)`, fmt.Sprintf("%02d", n))
	a.draw(4, start+.07, end, inkPaper+`\fs50\frz8\pos(236,1350)\bord3\fad(0,120)`, fmt.Sprintf("/%02d", total))
}
