package cinematic

import (
	"errors"
	"math"
	"slices"
)

var ErrStaleExternal = errors.New("the external cameras belong to another plan")

const minPlanoFrames = 15

func (e External) Plan(in Input) (Plan, error) {
	in.Round.DeathTick = e.DeathTick
	plan, err := Build(in)
	if err != nil {
		return Plan{}, err
	}
	return plan.withExternal(e)
}

func (p Plan) withExternal(external External) (Plan, error) {
	if external.RulesVersion != p.RulesVersion || external.DemoSHA256 != p.DemoSHA256 ||
		external.Capture.TickStart != p.Capture.TickStart || external.Capture.TickEnd != p.Capture.TickEnd {
		return Plan{}, ErrStaleExternal
	}
	planos := []Plano{}
	for _, plano := range p.Planos {
		if plano.Camera == CameraPOV {
			planos = append(planos, plano)
			continue
		}
		planos = append(planos, trimmed(split(plano, external.Capture.External), p.TickRate)...)
	}
	p.Planos, p.Capture = planos, external.Capture
	if !external.Mesh {
		p.Notices = append(slices.Clone(p.Notices), Notice{Code: NoticeNoMesh})
	}
	return p, nil
}

func (p Plan) Unchecked() Plan {
	p.Notices = append(slices.Clone(p.Notices), Notice{Code: NoticeUnchecked})
	return p
}

func split(plano Plano, spans []CameraSpan) []Plano {
	from, to := plano.Curve[0].Tick, plano.Curve[len(plano.Curve)-1].Tick
	pieces := []Plano{}
	for i, span := range spans {
		start, end := float64(span.TickStart), float64(span.TickEnd)
		if i == 0 {
			start = min(start, from)
		}
		if i == len(spans)-1 {
			end = max(end, to)
		}
		start, end = max(start, from), min(end, to)
		if end <= start {
			continue
		}
		piece := Plano{Camera: span.Camera, Mirrored: span.Mirrored, Planned: span.Planned, Cover: span.Cover,
			FrameStart: frameAt(plano.Curve, start), FrameEnd: frameAt(plano.Curve, end)}
		if piece.FrameEnd <= piece.FrameStart {
			continue
		}
		piece.Curve = curveBetween(plano.Curve, CurveKnot{piece.FrameStart, start}, CurveKnot{piece.FrameEnd, end})
		pieces = append(pieces, piece)
	}
	return pieces
}

func curveBetween(curve []CurveKnot, first, last CurveKnot) []CurveKnot {
	knots := []CurveKnot{first}
	for _, knot := range curve {
		if knot.Frame > first.Frame && knot.Frame < last.Frame {
			knots = append(knots, knot)
		}
	}
	return append(knots, last)
}

func frameAt(curve []CurveKnot, tick float64) int {
	for i := 1; i < len(curve); i++ {
		a, b := curve[i-1], curve[i]
		if tick <= b.Tick {
			return a.Frame + int(math.Round((tick-a.Tick)/(b.Tick-a.Tick)*float64(b.Frame-a.Frame)))
		}
	}
	return curve[len(curve)-1].Frame
}

func trimmed(pieces []Plano, tickRate int) []Plano {
	for len(pieces) > 1 && pieces[0].FrameEnd-pieces[0].FrameStart < minPlanoFrames {
		stretched, ok := stretch(pieces[1], pieces[0].FrameStart, pieces[1].FrameEnd, tickRate)
		if !ok {
			break
		}
		pieces = pieces[1:]
		pieces[0] = stretched
	}
	for len(pieces) > 1 && pieces[len(pieces)-1].FrameEnd-pieces[len(pieces)-1].FrameStart < minPlanoFrames {
		last := len(pieces) - 1
		stretched, ok := stretch(pieces[last-1], pieces[last-1].FrameStart, pieces[last].FrameEnd, tickRate)
		if !ok {
			break
		}
		pieces = pieces[:last]
		pieces[last-1] = stretched
	}
	return pieces
}

func stretch(plano Plano, start, end, tickRate int) (Plano, bool) {
	first, last := plano.Curve[0], plano.Curve[len(plano.Curve)-1]
	speed := (last.Tick - first.Tick) / float64(tickRate) * OutputFPS / float64(end-start)
	plano.FrameStart, plano.FrameEnd = start, end
	plano.Curve = []CurveKnot{{Frame: start, Tick: first.Tick}, {Frame: end, Tick: last.Tick}}
	return plano, speed >= MinSpeed
}
