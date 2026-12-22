package cinematic

import (
	"errors"
	"math"
	"slices"
)

var ErrNoPath = errors.New("the demo has no position of the player in this round")

type Cover string

const (
	CoverWall       Cover = "wall"
	CoverSmoke      Cover = "smoke"
	CoverNoPosition Cover = "no_position"
	CoverNoMesh     Cover = "no_mesh"
)

type World interface {
	Blocked(from, to [3]float64) bool
}

type External struct {
	RulesVersion int           `json:"rules_version"`
	DemoSHA256   string        `json:"demo_sha256"`
	MapKey       string        `json:"map_key"`
	Mesh         bool          `json:"mesh"`
	DeathTick    int           `json:"death_tick,omitempty"`
	Capture      CaptureWindow `json:"capture"`
	Shots        []Shot        `json:"shots"`
}

type director struct {
	set      CameraSet
	path     playerPath
	scene    Scene
	world    World
	tickRate int
}

func ResolveExternal(in Input, scene Scene, world World) (External, error) {
	if len(scene.Path) == 0 {
		return External{}, ErrNoPath
	}
	in.Round = scene.AliveIn(in.Round)
	bajas := sortedBajas(in.Round.filmable(in.Round.Bajas))
	if len(bajas) == 0 {
		return External{}, ErrNoBajas
	}
	set := DefaultCameras()
	d := director{set: set, path: newPlayerPath(scene.Path, in.TickRate, set), scene: scene, world: world, tickRate: in.TickRate}
	external := External{RulesVersion: RulesVersion, DemoSHA256: in.DemoSHA256, Mesh: world != nil, DeathTick: in.Round.DeathTick, Capture: captureWindow(bajas, in), Shots: []Shot{}}
	planned := external.Capture.External
	external.Capture.External = []CameraSpan{}
	for _, span := range planned {
		spans, shots := d.resolve(span)
		external.Capture.External = append(external.Capture.External, spans...)
		external.Shots = append(external.Shots, shots...)
	}
	return external, nil
}

func (d director) resolve(span CameraSpan) ([]CameraSpan, []Shot) {
	length := span.TickEnd - span.TickStart
	pieces := max(1, int(math.Ceil(float64(length)/(d.set.StretchSeconds*float64(d.tickRate)))))
	spans := []CameraSpan{}
	framings := []framing{}
	for i := range pieces {
		piece := span
		piece.TickStart, piece.TickEnd = span.TickStart+length*i/pieces, span.TickStart+length*(i+1)/pieces
		chosen, cover := d.choose(span, piece)
		piece.Camera, piece.Mirrored = chosen.camera, chosen.mirrored
		if cover != "" {
			piece.Planned, piece.Cover = span.Camera, cover
		}
		last := len(spans) - 1
		if last >= 0 && spans[last].Camera == piece.Camera && spans[last].Mirrored == piece.Mirrored && spans[last].Cover == piece.Cover {
			spans[last].TickEnd = piece.TickEnd
			continue
		}
		spans, framings = append(spans, piece), append(framings, chosen)
	}
	shots := []Shot{}
	for i, s := range spans {
		if s.Camera != CameraPOV {
			shots = append(shots, d.shot(framings[i], s.TickStart, s.TickEnd))
		}
	}
	return spans, shots
}

func (d director) choose(span, piece CameraSpan) (framing, Cover) {
	reason := Cover("")
	cameras := []Camera{span.Camera, nextCamera(span.Camera)}
	if d.world == nil {
		cameras = []Camera{CameraHombro}
		if span.Camera != CameraHombro {
			reason = CoverNoMesh
		}
	}
	for i, camera := range cameras {
		for _, mirrored := range []bool{false, true} {
			if i > 0 && mirrored {
				continue
			}
			f := framing{camera: camera, mirrored: mirrored, victim: d.victim(span.BajaTick), span: span}
			cover := d.cover(f, piece)
			if cover == "" {
				return f, reason
			}
			if reason == "" {
				reason = cover
			}
		}
	}
	if d.scene.DeathTick > 0 && piece.TickEnd > d.scene.DeathTick {
		return framing{camera: CameraHombro, victim: d.victim(span.BajaTick), span: span}, ""
	}
	return framing{camera: CameraPOV}, reason
}

func nextCamera(camera Camera) Camera {
	if camera == CameraHombro {
		return CameraFrontal
	}
	return CameraHombro
}

func (d director) victim(tick int) *KillPose {
	i := slices.IndexFunc(d.scene.Kills, func(k KillPose) bool { return k.Tick == tick })
	if i < 0 {
		return nil
	}
	return &d.scene.Kills[i]
}

func (d director) cover(f framing, piece CameraSpan) Cover {
	if f.camera == CameraContraplano && f.victim == nil {
		return CoverNoPosition
	}
	samples := (piece.TickEnd - piece.TickStart + SampleTicks - 1) / SampleTicks
	limit := min(d.set.CoveredSeconds*float64(d.tickRate)/SampleTicks, float64(samples-1))
	run, worst := 0, Cover("")
	for tick := piece.TickStart; tick < piece.TickEnd; tick += SampleTicks {
		found := d.between(d.pose(f, tick), tick)
		if found == "" {
			run, worst = 0, ""
			continue
		}
		if worst == "" {
			worst = found
		}
		if run++; float64(run) > limit {
			return worst
		}
	}
	return ""
}

func (d director) between(camera CameraSample, tick int) Cover {
	from, eye := Vec{camera[0], camera[1], camera[2]}, d.path.at(d.path.raw, tick).eye
	if d.world != nil && d.world.Blocked(from, eye) {
		return CoverWall
	}
	for _, smoke := range d.scene.Smokes {
		if tick < smoke.TickStart || tick >= smoke.TickEnd {
			continue
		}
		center := smoke.At
		center[2] += d.set.SmokeHeight
		if segmentDistance(from, eye, center) < d.set.SmokeRadius {
			return CoverSmoke
		}
	}
	return ""
}

func segmentDistance(from, to, point Vec) float64 {
	length, along := 0.0, 0.0
	for axis := range 3 {
		step := to[axis] - from[axis]
		length += step * step
		along += step * (point[axis] - from[axis])
	}
	if length > 0 {
		along = min(1, max(0, along/length))
	}
	total := 0.0
	for axis := range 3 {
		gap := from[axis] + along*(to[axis]-from[axis]) - point[axis]
		total += gap * gap
	}
	return math.Sqrt(total)
}
