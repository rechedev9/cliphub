package parser

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"sync"

	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/common"
	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/events"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/demosafe"
)

const cinematicSmokeSeconds = 22

type CinematicSceneOptions struct {
	SteamID64 string
	TickRate  int
	TickStart int
	TickEnd   int
}

func ExtractCinematicScene(ctx context.Context, demo io.Reader, opts CinematicSceneOptions) (cinematic.Scene, error) {
	target, err := strconv.ParseUint(opts.SteamID64, 10, 64)
	if err != nil || target == 0 || opts.TickRate < 1 || opts.TickEnd <= opts.TickStart {
		return cinematic.Scene{}, errors.New("cinematic scene needs a player, a tick rate and a window")
	}
	p, err := demosafe.NewParser(demo)
	if err != nil {
		return cinematic.Scene{}, fmt.Errorf("cinematic scene: %w", err)
	}
	defer p.Close()
	s := newSceneSampler(target, opts)
	s.register(p)
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		select {
		case <-ctx.Done():
			p.Cancel()
		case <-stop:
		}
	})
	err = demosafe.Recover(func() error {
		for {
			more, err := p.ParseNextFrame()
			if err != nil {
				return err
			}
			tick := p.GameState().IngameTick()
			if !more || tick > opts.TickEnd {
				return nil
			}
			if tick >= opts.TickStart {
				s.frame(tick, p.GameState().Participants().Playing())
			}
		}
	})
	close(stop)
	wg.Wait()
	if ctxErr := ctx.Err(); ctxErr != nil {
		return cinematic.Scene{}, fmt.Errorf("cinematic scene: %w", ctxErr)
	}
	if err != nil && !errors.Is(err, demoinfocs.ErrUnexpectedEndOfDemo) {
		return cinematic.Scene{}, fmt.Errorf("cinematic scene: %w", err)
	}
	return s.scene, nil
}

type sceneSampler struct {
	target     uint64
	smokeTicks int
	open       map[int]int
	scene      cinematic.Scene
}

func newSceneSampler(target uint64, opts CinematicSceneOptions) *sceneSampler {
	return &sceneSampler{
		target: target, smokeTicks: cinematicSmokeSeconds * opts.TickRate, open: map[int]int{},
		scene: cinematic.Scene{TickStart: opts.TickStart, TickEnd: opts.TickEnd},
	}
}

func (s *sceneSampler) register(p demoinfocs.Parser) {
	tick := func() int { return p.GameState().IngameTick() }
	p.RegisterEventHandler(func(events.RoundStart) { s.clearSmokes(tick()) })
	p.RegisterEventHandler(func(e events.SmokeStart) {
		s.smokeStart(e.GrenadeEntityID, cinematic.Vec{e.Position.X, e.Position.Y, e.Position.Z}, tick())
	})
	p.RegisterEventHandler(func(e events.SmokeExpired) { s.smokeEnd(e.GrenadeEntityID, tick()) })
	p.RegisterEventHandler(func(e events.Kill) {
		if tick() < s.scene.TickStart || e.Killer == nil || e.Victim == nil || e.Killer.SteamID64 != s.target || e.Killer.Team == e.Victim.Team {
			return
		}
		if feet, ok := safeFeet(e.Victim); ok {
			s.scene.Kills = append(s.scene.Kills, cinematic.KillPose{Tick: tick(), Feet: feet})
		}
	})
}

func (s *sceneSampler) smokeStart(entity int, at cinematic.Vec, tick int) {
	if _, burning := s.open[entity]; burning {
		return
	}
	s.open[entity] = len(s.scene.Smokes)
	s.scene.Smokes = append(s.scene.Smokes, cinematic.Smoke{At: at, TickStart: tick, TickEnd: tick + s.smokeTicks})
}

func (s *sceneSampler) smokeEnd(entity, tick int) {
	if at, burning := s.open[entity]; burning {
		s.scene.Smokes[at].TickEnd = min(s.scene.Smokes[at].TickEnd, tick)
		delete(s.open, entity)
	}
}

func (s *sceneSampler) clearSmokes(tick int) {
	for entity := range s.open {
		s.smokeEnd(entity, tick)
	}
}

func (s *sceneSampler) frame(tick int, playing []*common.Player) {
	var target *common.Player
	for _, p := range playing {
		if p != nil && p.SteamID64 == s.target {
			target = p
		}
	}
	if target == nil {
		return
	}
	if !safeAlive(target) {
		s.died(tick)
		return
	}
	feet, okFeet := safeFeet(target)
	eye, okEye := safeEyePosition(target)
	yaw, pitch, okView := safeViewAngles(target)
	if okFeet && okEye && okView {
		s.add(cinematic.PathSample{Tick: tick, Feet: feet, Eye: eye, Yaw: yaw, Pitch: pitch})
	}
}

func (s *sceneSampler) died(tick int) {
	if s.scene.DeathTick == 0 && len(s.scene.Path) > 0 {
		s.scene.DeathTick = tick
	}
}

func (s *sceneSampler) add(sample cinematic.PathSample) {
	if s.scene.DeathTick > 0 {
		return
	}
	if last := len(s.scene.Path) - 1; last >= 0 && s.scene.Path[last].Tick >= sample.Tick {
		return
	}
	s.scene.Path = append(s.scene.Path, sample)
}
