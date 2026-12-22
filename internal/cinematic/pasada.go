package cinematic

import (
	"errors"
	"fmt"
	"math"
)

const PasadaVersion = "cinematic-pasada-v1"

type PasadaKind string

const (
	PasadaPOV      PasadaKind = "pov"
	PasadaExternal PasadaKind = "external"
)

type Pasada struct {
	Version     string     `json:"version"`
	Kind        PasadaKind `json:"kind"`
	DemoSHA256  string     `json:"demo_sha256"`
	SteamID64   string     `json:"steamid64"`
	Round       int        `json:"round"`
	TickRate    int        `json:"tick_rate"`
	TickStart   int        `json:"tick_start"`
	TickEnd     int        `json:"tick_end"`
	LiveEndTick int        `json:"live_end_tick"`
	FPS         int        `json:"fps"`
	SampleTicks int        `json:"sample_ticks,omitempty"`
	Shots       []Shot     `json:"shots,omitempty"`
}

func Pasadas(plan Plan, external External, steamID64 string) []Pasada {
	pov := Pasada{
		Version: PasadaVersion, Kind: PasadaPOV, DemoSHA256: plan.DemoSHA256, SteamID64: steamID64, Round: plan.Options.Round, TickRate: plan.TickRate,
		TickStart: external.Capture.TickStart, TickEnd: external.Capture.TickEnd, LiveEndTick: external.Capture.TickEnd - 1, FPS: plan.CaptureFPS,
	}
	if external.DeathTick > 0 {
		pov.LiveEndTick = min(pov.LiveEndTick, external.DeathTick-1)
	}
	if len(external.Shots) == 0 {
		return []Pasada{pov}
	}
	outside := pov
	outside.Kind, outside.SampleTicks, outside.Shots = PasadaExternal, SampleTicks, external.Shots
	return []Pasada{pov, outside}
}

func (p Pasada) ID() string {
	return fmt.Sprintf("cinematic-r%02d-%s", p.Round, p.Kind)
}

func (p Pasada) Validate() error {
	if p.Version != PasadaVersion {
		return fmt.Errorf("pasada version must be %q, got %q", PasadaVersion, p.Version)
	}
	if p.Round < 1 || p.TickRate < 1 || p.FPS < 1 {
		return errors.New("pasada needs a round, a tick rate and a frame rate")
	}
	if p.TickStart < 1 || p.TickEnd <= p.TickStart || p.LiveEndTick <= p.TickStart || p.LiveEndTick >= p.TickEnd {
		return fmt.Errorf("pasada window %d-%d, live until %d, is not valid", p.TickStart, p.TickEnd, p.LiveEndTick)
	}
	switch p.Kind {
	case PasadaPOV:
		if len(p.Shots) > 0 {
			return errors.New("the POV pasada has no camera shots")
		}
		return nil
	case PasadaExternal:
		return p.validateShots()
	default:
		return fmt.Errorf("unknown pasada kind %q", p.Kind)
	}
}

func (p Pasada) validateShots() error {
	if len(p.Shots) == 0 || p.SampleTicks < 1 {
		return errors.New("the external pasada needs camera shots")
	}
	end := p.TickStart
	for i, shot := range p.Shots {
		if shot.TickStart < end || shot.TickEnd <= shot.TickStart || shot.TickEnd > p.TickEnd {
			return fmt.Errorf("camera shot %d covers %d-%d out of order", i, shot.TickStart, shot.TickEnd)
		}
		end = shot.TickEnd
		if !(shot.FOV > 1 && shot.FOV < 170) {
			return fmt.Errorf("camera shot %d has a field of view of %g", i, shot.FOV)
		}
		if (len(shot.Samples)-1)*p.SampleTicks < shot.TickEnd-shot.TickStart {
			return fmt.Errorf("camera shot %d has %d samples for %d ticks", i, len(shot.Samples), shot.TickEnd-shot.TickStart)
		}
		for _, sample := range shot.Samples {
			for _, value := range sample {
				if math.IsNaN(value) || math.IsInf(value, 0) {
					return fmt.Errorf("camera shot %d has a sample that is not a number", i)
				}
			}
		}
	}
	return nil
}
