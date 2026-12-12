package radaroverlay

import (
	"fmt"
	"math"
	"strings"
)

func effectScale(from, to float64, ms int) string {
	return fmt.Sprintf(`\fscx%.1f\fscy%.1f\t(0,%d,\fscx%.1f\fscy%.1f)`, from, from, max(1, ms), to, to)
}

func (w *writer) smoke(v view, u Utility, a, z float64, pos string, r float64) {
	p := paint{fill: inkSmoke, border: 1}
	if u.Side == "CT" {
		p.fill = "&HFFE4CA&"
	}
	if u.Side == "T" {
		p.fill = "&HABD7F5&"
	}
	p.fillAlpha = w.alpha(0x20, v, u.Z)
	p.rim = inkOutline
	p.rimAlp = w.alpha(0x80, v, u.Z)
	start := v.time(u.Tick)
	in, out := 0, 0
	if a == start {
		in = 80
	}
	if u.EndTick > 0 && z == v.time(u.EndTick) {
		out = 950
	}
	fade := fadeTag(min(in, int((z-a)*500)), min(out, int((z-a)*500)))
	expand := func(duration float64) string {
		progress := (a - start) / duration
		if progress >= 1 {
			return ""
		}
		return effectScale(22+78*progress, 100, int(1000*(duration-(a-start))))
	}
	cloud := circleAt(-.55*r, .12*r, .53*r) + circleAt(-.16*r, -.32*r, .69*r) + circleAt(.54*r, -.05*r, .55*r) + circleAt(.24*r, .39*r, .57*r) + circleAt(-.31*r, .45*r, .44*r)
	rim := p
	rim.border = 0
	rim.fillAlpha = w.alpha(0x48, v, u.Z)
	w.shape(0, a, z, pos, fade+expand(.52)+`\blur3.2`, rim, cloud)
	w.shape(0, a, z, pos, fade+expand(.36)+`\blur0.65`, p, cloud)
	shadow := paint{fill: "&H574839&", rim: inkOutline, fillAlpha: w.alpha(0x98, v, u.Z), rimAlp: 255}
	w.shape(0, a, z, pos, fade+expand(.48)+`\blur1.6`, shadow, circleAt(-.28*r, .34*r, .52*r)+circleAt(.33*r, .40*r, .48*r)+circleAt(.66*r, .03*r, .34*r))
	light := paint{fill: inkFlash, rim: inkOutline, fillAlpha: w.alpha(0x78, v, u.Z), rimAlp: 255}
	w.shape(0, a, z, pos, fade+expand(.6)+`\blur1.35`, light, circleAt(-.26*r, -.49*r, .42*r)+circleAt(-.66*r, -.02*r, .27*r)+circleAt(.43*r, -.28*r, .27*r))
	x, y := w.point(u.X, u.Y)
	light.fillAlpha = w.alpha(0xa6, v, u.Z)
	for t := max(a, start+.4); t < z-.65; t += .85 {
		end := min(z, t+1.6)
		dx := math.Sin(3.2*(t-start)) * r * .58
		drift := fmt.Sprintf(`\move(%.1f,%.1f,%.1f,%.1f)`, x+dx, y+.32*r, x+.6*dx, y-.48*r)
		w.shape(0, t, end, drift, fadeTag(350, int((end-t)*550))+effectScale(65, 118, int((end-t)*1000))+`\blur1.4`, light, circle(.43*r))
	}
}

func (w *writer) fire(v view, u Utility, a, z, r float64) {
	end := z
	if len(u.Spread) > 0 {
		end = min(z, v.time(u.Spread[0].Tick))
	}
	if a < end {
		w.embers(v, a, end, r*.66, [][3]float64{{u.X, u.Y, u.Z}})
	}
	for i, f := range u.Spread {
		from, until := max(a, v.time(f.Tick)), z
		if i+1 < len(u.Spread) {
			until = min(z, v.time(u.Spread[i+1].Tick))
		}
		if from >= until {
			continue
		}
		if !w.l.Calibration.MultiLevel() {
			w.embers(v, from, until, r*.43, f.Points)
			continue
		}
		var here, other [][3]float64
		for _, point := range f.Points {
			if w.l.Calibration.Level(point[2]) == v.Level {
				here = append(here, point)
			} else {
				other = append(other, point)
			}
		}
		w.embers(v, from, until, r*.43, other)
		w.embers(v, from, until, r*.43, here)
	}
}

func (w *writer) embers(v view, a, z, r float64, points [][3]float64) {
	if len(points) == 0 {
		return
	}
	var outer, heat, hot strings.Builder
	for i, f := range points {
		x, y := w.point(f[0], f[1])
		outer.WriteString(circleAt(x, y, r))
		heat.WriteString(circleAt(x, y, .76*r))
		if i%2 == 0 {
			hot.WriteString(fireTongue(x, y, r*(.65+.14*float64(i%3))))
		}
	}
	draw := func(ink string, alpha int, fx, path string) {
		p := paint{fill: ink, rim: inkOutline, fillAlpha: w.alpha(alpha, v, points[0][2]), rimAlp: 255}
		w.shape(0, a, z, `\pos(0,0)`, fx, p, path)
	}
	draw("&H133CFF&", 0x25, `\blur3.1`, outer.String())
	draw(inkFire, 0x04, `\blur0.55`, outer.String())
	draw("&H1994FF&", 0x12, `\blur0.85`, heat.String())
	draw("&H6EEBFF&", 0x0C, `\blur0.55`, hot.String())
	for t := a; t < z-.06; t += .14 {
		idx := int(math.Abs(t*29)) % len(points)
		f := points[idx]
		x, y := w.point(f[0], f[1])
		end := min(z, t+.35)
		move := fmt.Sprintf(`\move(%.1f,%.1f,%.1f,%.1f)`, x, y, x+math.Sin(t*10)*r, y-2.2*r*(end-t)/.35)
		p := paint{fill: "&HAAFFFF&", rim: inkFire, fillAlpha: w.alpha(0, v, f[2]), rimAlp: w.alpha(0x38, v, f[2]), border: .6}
		w.shape(0, t, end, move, fadeTag(10, int((end-t)*700)), p, circle(.28*r))
		p.border = 0
		p.fill = "&HACFFFF&"
		w.shape(0, t, end, fmt.Sprintf(`\pos(%.1f,%.1f)`, x, y), fadeTag(40, int((end-t)*650))+effectScale(65, 118, int((end-t)*1000))+`\blur0.6`, p, fireTongue(0, 0, r))
	}
}

func fireTongue(x, y, r float64) string {
	return polygon([]pt{
		{x - .58*r, y + .05*r}, {x - .48*r, y - .66*r}, {x - .24*r, y - .35*r},
		{x + .1*r, y - 1.42*r}, {x + .2*r, y - .52*r}, {x + .54*r, y - .8*r},
		{x + .6*r, y + .06*r}, {x + .27*r, y + .46*r}, {x - .28*r, y + .42*r},
	})
}

func (w *writer) burst(v view, u Utility, pos, ink string, r float64) {
	start := v.time(u.Tick)
	duration := burstStepSeconds * burstSteps
	a, z, ok := v.visible(start, start+duration)
	if !ok {
		return
	}
	progress := (a - start) / duration
	ms := int((start + duration - a) * 1000)
	fade := fadeTag(0, min(ms, int((z-a)*950)))
	p := paint{fill: ink, rim: ink, fillAlpha: 255, rimAlp: w.alpha(int(0x18+progress*210), v, u.Z), border: 1.85}
	ring := effectScale(22+progress*78, 100, ms)
	w.shape(1, a, z, pos, fade+ring+`\blur0.55`, p, circle(2.5*r))
	p.border = 0
	p.fillAlpha = w.alpha(int(0x48+progress*170), v, u.Z)
	w.shape(1, a, z, pos, fade+ring+`\blur3`, p, circle(1.72*r))
	p.fillAlpha = w.alpha(int(progress*235), v, u.Z)
	shrink := effectScale(100-85*progress, 15, ms)
	if u.Kind == KindFlash {
		rays := make([]pt, 16)
		for i := range rays {
			angle := float64(i) * math.Pi / 8
			scale := 2.05
			if i%2 == 1 {
				scale = .40
			} else if i%4 == 2 {
				scale = 1.05
			}
			rays[i] = pt{r * scale * math.Cos(angle), r * scale * math.Sin(angle)}
		}
		w.shape(1, a, z, pos, fade+shrink+`\blur0.4`, p, polygon(rays))
		return
	}
	var sparks strings.Builder
	for i := range 9 {
		angle := float64(i) * 2 * math.Pi / 9
		d := r * (1.55 + float64(i%3)*.52)
		sparks.WriteString(circleAt(math.Cos(angle)*d, math.Sin(angle)*d, r*.22))
	}
	p.fill = "&H45C5FF&"
	w.shape(1, a, z, pos, fade+ring, p, sparks.String())
	w.shape(1, a, z, pos, fade+shrink+`\blur1`, p, circle(r))
	p.fill = "&HCEFFFF&"
	w.shape(1, a, z, pos, fade+shrink, p, circle(r*.54))
}
