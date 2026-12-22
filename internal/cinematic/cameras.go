package cinematic

import "math"

const SampleTicks = 2

type CameraParams struct {
	FOV           float64 `json:"fov"`
	Distance      float64 `json:"distance"`
	DistanceSwing float64 `json:"distance_swing,omitempty"`
	Height        float64 `json:"height"`
	SideDegrees   float64 `json:"side_degrees"`
	DriftDegrees  float64 `json:"drift_degrees,omitempty"`
	AimDistance   float64 `json:"aim_distance,omitempty"`
	AimEyePart    float64 `json:"aim_eye_part,omitempty"`
	PitchDown     float64 `json:"pitch_down_degrees,omitempty"`
	PitchMin      float64 `json:"pitch_min_degrees,omitempty"`
	PitchMax      float64 `json:"pitch_max_degrees,omitempty"`
}

type CameraSet struct {
	Frontal               CameraParams `json:"frontal"`
	Hombro                CameraParams `json:"hombro"`
	Contraplano           CameraParams `json:"contraplano"`
	SmoothPositionSeconds float64      `json:"smooth_position_seconds"`
	SmoothAngleSeconds    float64      `json:"smooth_angle_seconds"`
	SmokeRadius           float64      `json:"smoke_radius"`
	SmokeHeight           float64      `json:"smoke_height"`
	CoveredSeconds        float64      `json:"covered_seconds"`
	StretchSeconds        float64      `json:"stretch_seconds"`
}

func DefaultCameras() CameraSet {
	return CameraSet{
		Frontal:               CameraParams{FOV: 36, Distance: 78, DistanceSwing: 12, Height: 43, SideDegrees: 14, DriftDegrees: 8, AimEyePart: 0.9},
		Hombro:                CameraParams{FOV: 55, Distance: 91, Height: 12, SideDegrees: 14, AimDistance: 600, PitchDown: 6, PitchMin: 8, PitchMax: 16},
		Contraplano:           CameraParams{FOV: 50, Distance: 64, Height: 70, SideDegrees: 24, AimEyePart: 1},
		SmoothPositionSeconds: 0.12,
		SmoothAngleSeconds:    0.3,
		SmokeRadius:           180,
		SmokeHeight:           60,
		CoveredSeconds:        0.1,
		StretchSeconds:        2.5,
	}
}

func (s CameraSet) of(camera Camera) CameraParams {
	switch camera {
	case CameraFrontal:
		return s.Frontal
	case CameraContraplano:
		return s.Contraplano
	default:
		return s.Hombro
	}
}

type CameraSample [5]float64

type Shot struct {
	Camera    Camera         `json:"camera"`
	Mirrored  bool           `json:"mirrored,omitempty"`
	TickStart int            `json:"tick_start"`
	TickEnd   int            `json:"tick_end"`
	FOV       float64        `json:"fov"`
	Samples   []CameraSample `json:"samples"`
}

type framing struct {
	camera   Camera
	mirrored bool
	victim   *KillPose
	span     CameraSpan
}

func (d director) pose(f framing, tick int) CameraSample {
	params := d.set.of(f.camera)
	player := d.path.at(d.path.smooth, tick)
	side := 1.0
	if f.mirrored {
		side = -1
	}
	anchor, heading, distance, angle := player.feet, player.yaw, params.Distance, params.SideDegrees
	aim := player.feet
	aim[2] += (player.eye[2] - player.feet[2]) * params.AimEyePart
	base := anchor[2]
	switch f.camera {
	case CameraFrontal:
		progress := 2*float64(tick-f.span.TickStart)/float64(f.span.TickEnd-f.span.TickStart) - 1
		distance -= params.DistanceSwing * progress
		angle += params.DriftDegrees * progress
	case CameraContraplano:
		anchor = f.victim.Feet
		base = anchor[2]
		shooter := d.path.at(d.path.smooth, f.span.BajaTick).feet
		heading = degrees(math.Atan2(anchor[1]-shooter[1], anchor[0]-shooter[0]))
	default:
		heading += 180
		aim, base = ahead(player, params.AimDistance), player.eye[2]
	}
	facing := radians(heading + side*angle)
	eye := Vec{anchor[0] + math.Cos(facing)*distance, anchor[1] + math.Sin(facing)*distance, base + params.Height}
	pitch, yaw := look(eye, aim)
	pitch += params.PitchDown
	if params.PitchMax > 0 {
		pitch = min(params.PitchMax, max(params.PitchMin, pitch))
	}
	return CameraSample{round3(eye[0]), round3(eye[1]), round3(eye[2]), round3(pitch), round3(yaw)}
}

func (d director) shot(f framing, from, to int) Shot {
	shot := Shot{Camera: f.camera, Mirrored: f.mirrored, TickStart: from, TickEnd: to, FOV: d.set.of(f.camera).FOV}
	for tick := from; tick < to+SampleTicks; tick += SampleTicks {
		sample := d.pose(f, tick)
		if last := len(shot.Samples) - 1; last >= 0 {
			sample[4] = round3(turn(shot.Samples[last][4], sample[4]))
		}
		shot.Samples = append(shot.Samples, sample)
	}
	return shot
}

func ahead(player pathPoint, distance float64) Vec {
	yaw, pitch := radians(player.yaw), radians(player.pitch)
	return Vec{
		player.eye[0] + math.Cos(yaw)*math.Cos(pitch)*distance,
		player.eye[1] + math.Sin(yaw)*math.Cos(pitch)*distance,
		player.eye[2] - math.Sin(pitch)*distance,
	}
}

func look(from, to Vec) (pitch, yaw float64) {
	x, y, z := to[0]-from[0], to[1]-from[1], to[2]-from[2]
	return -degrees(math.Atan2(z, math.Hypot(x, y))), degrees(math.Atan2(y, x))
}

func radians(v float64) float64 { return v * math.Pi / 180 }
func degrees(v float64) float64 { return v * 180 / math.Pi }
