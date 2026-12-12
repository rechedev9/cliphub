package editor

import (
	"fmt"
	"os"
	"strings"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/mediafont"
	"golang.org/x/image/font"
	"golang.org/x/image/font/sfnt"
	"golang.org/x/image/math/fixed"
)

func cinemaClosing(s ShortEdit) float64 {
	if !cinemaPreset(s.Preset) || redlineIntro(s) == 0 || s.Outro || closingCardShown(s) || s.SubtitlesASS != "" || s.DurationSeconds < 3 {
		return 0
	}
	if n := len(s.Parts); n > 0 && isVictimReplayPart(s.Parts[n-1]) {
		return 0
	}
	t := killTimes(s.Kills, s.DurationSeconds)
	if len(t) == 0 || s.DurationSeconds-t[len(t)-1] < 1.05 {
		return 0
	}
	return s.DurationSeconds - .48
}

func cinemaFilters(s ShortEdit) []string {
	filters := []string{
		"eq=saturation=0.93",
		"curves=r='0/0.019 0.18/0.14 0.50/0.535 0.78/0.847 1/0.99':g='0/0.036 0.18/0.17 0.50/0.52 0.78/0.807 1/0.96':b='0/0.060 0.18/0.202 0.50/0.49 0.78/0.727 1/0.91'",
		"format=yuv420p", "vignette=angle=PI/6:dither=0"}
	times := killTimes(s.Kills, s.DurationSeconds)
	if len(times) > 1 {
		last := times[len(times)-1]
		if last-times[len(times)-2] > 1.1 {
			start := last - min(.86, .48*(last-times[len(times)-2]))
			filters = append(filters, fmt.Sprintf("eq=saturation='1-0.8*clip((t-%.4f)/%.4f,0,1)':eval=frame:enable='between(t,%.4f,%.4f)'", start, last-start, start, last-.018))
		}
	}
	return filters
}

func (a *redlineArt) cinema(s ShortEdit) {
	if end := redlineIntro(s); end > 0 && parallaxPower(s.Preset) == 0 {
		name := strings.ToUpper(strings.Join(strings.Fields(s.Player), " "))
		venue := strings.ToUpper(strings.TrimPrefix(strings.ToLower(s.Map), "de_"))
		if venue == "DUST2" {
			venue = "DUST II"
		}
		glyphs := cinemaMask(name)
		a.cinemaTitle(name, venue, glyphs, 0, end, false)
		if start := cinemaClosing(s); start > 0 {
			a.cinemaTitle(name, venue, glyphs, start, s.DurationSeconds, true)
		}
	}
	cuts := redlineCuts(s)
	for i, t := range cuts {
		if i == len(cuts)-1 {
			a.lightLeak(t)
		} else if i%2 == 0 {
			a.shutter(t)
		}
	}
	times := killTimes(s.Kills, s.DurationSeconds)
	if len(times) == 0 {
		return
	}
	last := times[len(times)-1]
	if len(times) > 1 && last-times[len(times)-2] > 1.1 {
		a.draw(2, last-.036, last+.075, inkShape+inkPaper+`\pos(0,0)\alpha&HC4&\fad(18,70)`, cinemaCanvas)
	}
	if s.KillCounter || s.Overlays.PlayBadges || s.SubtitlesASS != "" || s.Overlays.VerticalHUD != nil || s.Outro || closingCardShown(s) {
		return
	}
	end := s.DurationSeconds - .03
	if closeAt := cinemaClosing(s); closeAt > 0 {
		end = closeAt - .04
	}
	if len(times) > 1 && last-times[len(times)-2] > 2.0 {
		a.aperture(last)
	}
	if len(times) > 1 && end-last > .65 {
		var climax KillCue
		for _, k := range s.Kills {
			if k.TimeSeconds == last {
				climax = k
			}
		}
		title, subtitle := fmt.Sprintf("%02d", len(times)), s.Player
		if climax.ClutchVs == 1 && climax.ClutchResult == killplan.ClutchWon {
			title, subtitle = "1V1", "CLUTCH"
		}
		small := strings.ToUpper(strings.Join(strings.Fields(subtitle), " "))
		size := min(46, 600/max(1, len([]rune(small))))
		a.draw(3, last+.025, end, inkShape+cinemaBlack+`\pos(0,1280)\alpha&H65&\blur62\fad(85,170)`, "m 0 0 l 560 0 560 216 0 216")
		a.draw(4, last+.03, end, cinemaWhite+`\i0\an4\move(42,1384,72,1384,0,180)\fs156\fscx67\fsp-4\shad2\fad(80,140)`, title)
		a.draw(4, last+.105, end, inkShape+cinemaRed+`\move(220,1339,266,1339,0,150)\fad(80,140)`, "m 0 0 l 5 0 5 91 0 91")
		a.draw(4, last+.14, end, cinemaWhite+fmt.Sprintf(`\i0\an4\move(255,1383,297,1383,0,135)\fs%d\fsp5\shad2\fad(70,140)`, size), compileASSEscape(small))
	}
}

func (a *redlineArt) aperture(t float64) {
	const bar = "m 0 0 l 1080 0 1080 330 0 330"
	a.draw(1, t-1.23, t, inkShape+cinemaBlack+`\move(0,-330,0,-12)\fad(100,50)`, bar)
	a.draw(1, t-1.23, t, inkShape+cinemaBlack+`\move(0,1920,0,1602)\fad(100,50)`, bar)
}

const cinemaCanvas = "m 0 0 l 1080 0 1080 1920 0 1920"
const cinemaBlack = `\1c&H120E0C&`
const cinemaRed = `\1c&H1D24F6&`
const cinemaWhite = `\1c&HE1F2FA&`

func (a *redlineArt) cinemaTitle(name, venue, mask string, start, end float64, closing bool) {
	fade := `\fad(0,160)`
	textFade := `\fad(0,100)`
	if closing {
		fade = `\fad(150,0)`
		textFade = `\fad(100,0)`
	}
	plate := inkShape + cinemaBlack + `\pos(0,0)`
	if mask != "" {
		a.draw(1, start, end, plate+`\iclip(`+mask+`)`+fade, cinemaCanvas)
		a.draw(2, start, end, inkShape+cinemaWhite+`\pos(0,0)\alpha&HB0&\clip(`+mask+`)`+fade, cinemaCanvas)
		if closing {
			a.draw(3, start, end, inkShape+cinemaRed+`\pos(0,0)\clip(`+mask+`)\fad(390,0)`, cinemaCanvas)
		} else {
			a.draw(3, 0, min(.4, end), inkShape+cinemaRed+`\pos(0,0)\clip(`+mask+`)\fad(0,310)`, cinemaCanvas)
		}
	} else {
		a.draw(1, start, end, plate+`\alpha&H38&`+fade, cinemaCanvas)
		a.draw(3, start, end, cinemaRed+fmt.Sprintf(`\i0\pos(540,916)\fs%d\fscy180`, min(285, 950/max(1, len([]rune(name)))))+textFade, compileASSEscape(name))
	}
	if venue != "" {
		a.draw(4, start, end, cinemaWhite+`\i0\pos(540,1208)\fs33\fsp13`+textFade, compileASSEscape(venue))
	}
	a.draw(4, start, end, inkShape+cinemaRed+`\pos(504,629)`+textFade, "m 0 0 l 72 0 72 6 0 6")
	if closing {
		a.draw(5, start, start+.18, inkShape+cinemaRed+`\move(0,1900,0,-12)\fad(35,90)`, "m 0 0 l 1080 0 1080 8 0 8")
	} else {
		a.draw(5, end-.17, end+.015, inkShape+cinemaRed+`\move(0,0,0,1910)\fad(35,65)`, "m 0 0 l 1080 0 1080 8 0 8")
	}
}

func (a *redlineArt) shutter(t float64) {
	const bar = "m 0 0 l 1080 0 1080 640 0 640"
	for _, y := range []int{-640, 1920} {
		z := y
		if y < 0 {
			z += 505
		} else {
			z -= 505
		}
		a.draw(2, t-.105, t, inkShape+cinemaBlack+fmt.Sprintf(`\move(0,%d,0,%d)`, y, z), bar)
		a.draw(2, t, t+.13, inkShape+cinemaBlack+fmt.Sprintf(`\move(0,%d,0,%d)`, z, y), bar)
	}
}

func (a *redlineArt) lightLeak(t float64) {
	for i, col := range []string{cinemaRed, `\1c&H2368FF&`, cinemaWhite} {
		x := -500 - 175*i
		a.draw(2+i, t-.155, t+.16, inkShape+col+fmt.Sprintf(`\move(%d,-250,%d,-250)\blur135\alpha&H7E&\fad(85,135)`, x, x+2220), "m 0 0 l 340 0 205 2470 -170 2470")
	}
}

func cinemaMask(name string) string {
	path, err := mediafont.Materialize()
	if err != nil {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	face, err := sfnt.Parse(data)
	if err != nil {
		return ""
	}
	var buf sfnt.Buffer
	var glyphs sfnt.Segments
	var pen fixed.Int26_6
	for _, r := range name {
		idx, err := face.GlyphIndex(&buf, r)
		if err != nil || idx == 0 {
			return ""
		}
		const em = 512 << 6
		segs, err := face.LoadGlyph(&buf, idx, em, nil)
		if err != nil {
			return ""
		}
		for _, seg := range segs {
			for i := range seg.Args {
				seg.Args[i].X += pen
			}
			glyphs = append(glyphs, seg)
		}
		advance, err := face.GlyphAdvance(&buf, idx, em, font.HintingNone)
		if err != nil {
			return ""
		}
		pen += advance + fixed.I(4)
	}
	bounds := glyphs.Bounds()
	if bounds.Empty() {
		return ""
	}
	sx := min(940/float64(bounds.Max.X-bounds.Min.X), 420/float64(bounds.Max.Y-bounds.Min.Y))
	sy := min(406/float64(bounds.Max.Y-bounds.Min.Y), 2.45*sx)
	point := func(p fixed.Point26_6) (float64, float64) {
		return 540 + float64(p.X-(bounds.Min.X+bounds.Max.X)/2)*sx, 913 + float64(p.Y-(bounds.Min.Y+bounds.Max.Y)/2)*sy
	}
	var b strings.Builder
	var x, y float64
	for _, seg := range glyphs {
		u, v := point(seg.Args[0])
		switch seg.Op {
		case sfnt.SegmentOpMoveTo:
			fmt.Fprintf(&b, "m %.0f %.0f ", u, v)
		case sfnt.SegmentOpLineTo:
			fmt.Fprintf(&b, "l %.0f %.0f ", u, v)
		case sfnt.SegmentOpQuadTo:
			w, h := point(seg.Args[1])
			fmt.Fprintf(&b, "b %.0f %.0f %.0f %.0f %.0f %.0f ", (x+2*u)/3, (y+2*v)/3, (w+2*u)/3, (h+2*v)/3, w, h)
			u, v = w, h
		case sfnt.SegmentOpCubeTo:
			c, d := point(seg.Args[1])
			w, h := point(seg.Args[2])
			fmt.Fprintf(&b, "b %.0f %.0f %.0f %.0f %.0f %.0f ", u, v, c, d, w, h)
			u, v = w, h
		}
		x, y = u, v
	}
	return strings.TrimSpace(b.String())
}
