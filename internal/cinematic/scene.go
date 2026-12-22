package cinematic

import (
	"math"
	"slices"
)

type Vec [3]float64

type PathSample struct {
	Tick  int
	Feet  Vec
	Eye   Vec
	Yaw   float64
	Pitch float64
}

type KillPose struct {
	Tick int
	Feet Vec
}

type Smoke struct {
	At        Vec
	TickStart int
	TickEnd   int
}

type Scene struct {
	TickStart int
	TickEnd   int
	DeathTick int
	Path      []PathSample
	Kills     []KillPose
	Smokes    []Smoke
}

func SceneWindow(in Input) (start, end int) {
	if len(in.Round.Bajas) == 0 {
		return 0, 0
	}
	order := func(a, b Baja) int { return a.Tick - b.Tick }
	return captureBounds(slices.MinFunc(in.Round.Bajas, order).Tick, slices.MaxFunc(in.Round.Bajas, order).Tick, in)
}

func (s Scene) AliveIn(round Round) Round {
	if s.DeathTick > 0 && (round.DeathTick <= 0 || s.DeathTick < round.DeathTick) {
		round.DeathTick = s.DeathTick
	}
	return round
}

type pathPoint struct {
	feet, eye  Vec
	yaw, pitch float64
}

type playerPath struct {
	start  int
	raw    []pathPoint
	smooth []pathPoint
}

func newPlayerPath(samples []PathSample, tickRate int, set CameraSet) playerPath {
	points := make([]pathPoint, len(samples))
	for i, s := range samples {
		points[i] = pathPoint{feet: s.Feet, eye: s.Eye, yaw: s.Yaw, pitch: turn(0, s.Pitch)}
		if i > 0 {
			points[i].yaw = turn(points[i-1].yaw, s.Yaw)
		}
	}
	path := playerPath{start: samples[0].Tick}
	i := 0
	for tick := path.start; tick <= samples[len(samples)-1].Tick; tick += SampleTicks {
		for i+1 < len(samples) && samples[i+1].Tick <= tick {
			i++
		}
		point := points[i]
		if i+1 < len(samples) {
			point = mix(points[i], points[i+1], float64(tick-samples[i].Tick)/float64(samples[i+1].Tick-samples[i].Tick))
		}
		path.raw = append(path.raw, point)
	}
	steps := float64(tickRate) / SampleTicks
	position, angle := gaussian(path.raw, set.SmoothPositionSeconds*steps), gaussian(path.raw, set.SmoothAngleSeconds*steps)
	path.smooth = position
	for i := range path.smooth {
		path.smooth[i].yaw, path.smooth[i].pitch = angle[i].yaw, angle[i].pitch
	}
	return path
}

func (p playerPath) at(points []pathPoint, tick int) pathPoint {
	index := float64(tick-p.start) / SampleTicks
	if index <= 0 {
		return points[0]
	}
	i := int(index)
	if i >= len(points)-1 {
		return points[len(points)-1]
	}
	return mix(points[i], points[i+1], index-float64(i))
}

func gaussian(points []pathPoint, sigma float64) []pathPoint {
	reach := int(math.Ceil(3 * sigma))
	weights := make([]float64, reach+1)
	for i := range weights {
		weights[i] = math.Exp(-float64(i*i) / (2 * sigma * sigma))
	}
	out := make([]pathPoint, len(points))
	for i := range points {
		var sum pathPoint
		total := 0.0
		for j := max(0, i-reach); j <= min(len(points)-1, i+reach); j++ {
			weight := weights[max(i-j, j-i)]
			total += weight
			sum = add(sum, points[j], weight)
		}
		out[i] = add(pathPoint{}, sum, 1/total)
	}
	return out
}

func add(to, point pathPoint, weight float64) pathPoint {
	for axis := range 3 {
		to.feet[axis] += point.feet[axis] * weight
		to.eye[axis] += point.eye[axis] * weight
	}
	to.yaw += point.yaw * weight
	to.pitch += point.pitch * weight
	return to
}

func mix(a, b pathPoint, part float64) pathPoint {
	return add(add(pathPoint{}, a, 1-part), b, part)
}

func turn(from, to float64) float64 {
	return from + math.Remainder(to-from, 360)
}
