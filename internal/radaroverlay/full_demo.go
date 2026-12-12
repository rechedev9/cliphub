package radaroverlay

import (
	"fmt"
	"math"
)

func (w *writer) number(layer int, a, z float64, move, fade string, alpha, n int) {
	box := w.l.Box
	if assTime(a) == assTime(z) || n < 0 || n > 9 {
		return
	}
	fmt.Fprintf(&w.b, `Dialogue: %d,%s,%s,Radar,,0,0,0,,{\an5%s%s\clip(%d,%d,%d,%d)\fs%.1f\bord1.2\shad0\1c%s\3c%s\alpha&H%02X&}%d`+"\n",
		layer, assTime(a), assTime(z), move, fade, box.X, box.Y, box.X+box.W, box.Y+box.H, w.dot*1.95, inkPOV, inkOutline, alpha, n)
	w.events++
}

func (w *writer) flights(v view) {
	frames := v.Segment.Frames
	for i, f := range frames {
		if i+1 == len(frames) || len(f.Projectiles) == 0 {
			continue
		}
		next := frames[i+1]
		t0, t1 := v.time(f.Tick), v.time(next.Tick)
		a, z, ok := v.visible(t0, t1)
		if !ok || t1-t0 > 0.25 {
			continue
		}
		for _, p := range f.Projectiles {
			for _, q := range next.Projectiles {
				if p.ID == q.ID && p.Kind == q.Kind && p != q {
					w.flight(v, p, q, t0, t1, a, z)
					break
				}
			}
		}
	}
}

func (w *writer) flight(v view, p, q Projectile, t0, t1, a, z float64) {
	point := func(t float64) (float64, float64) {
		frac := (t - t0) / (t1 - t0)
		return w.point(lerp(p.X, q.X, frac), lerp(p.Y, q.Y, frac))
	}
	x, y := point(a)
	tx, ty := point(z)
	ink := inkNeutral
	switch p.Kind {
	case KindSmoke:
		ink = inkSmoke
	case KindHE:
		ink = inkHE
	case KindFlash:
		ink = inkFlash
	case KindFire:
		ink = "&H26A2FF&"
	}
	r := float64(w.l.Box.W) * .011
	pen := paint{fill: ink, rim: inkOutline, border: 1.2, fillAlpha: w.alpha(0, v, p.Z), rimAlp: w.alpha(0x18, v, p.Z)}
	dx, dy := tx-x, ty-y
	if length := math.Hypot(dx, dy); length > .15 {
		nx, ny := -dy*r*.34/length, dx*r*.34/length
		line := polygon([]pt{{-nx, -ny}, {dx - nx, dy - ny}, {dx + nx, dy + ny}, {nx, ny}})
		trail := paint{fill: ink, rim: inkOutline, fillAlpha: w.alpha(0x24, v, p.Z), rimAlp: w.alpha(0x90, v, p.Z), border: 0}
		grow := effectScale(0, 100, int(math.Round((z-a)*1000)))
		w.shape(1, a, min(z+.36, v.Until), fmt.Sprintf(`\pos(%.1f,%.1f)`, x, y), grow+fadeTag(0, 360)+`\blur0.35`, trail, line)
	}
	move := fmt.Sprintf(`\move(%.1f,%.1f,%.1f,%.1f)`, x, y, tx, ty)
	w.shape(1, a, z, move, "", pen, circle(r))
	pen.border = 0
	pen.fill = inkFlash
	w.shape(1, a, z, move, "", pen, circle(.48*r))
}
