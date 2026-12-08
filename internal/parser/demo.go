package parser

import (
	"context"
	"errors"
	"fmt"
	"sync"

	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/rules"
)

// ErrTargetNotFound is returned when the requested target SteamID was never
// observed in the demo (neither as killer nor as victim). The CLI maps this
// to exit code 5.
var ErrTargetNotFound = errors.New("target steamid not found in demo")

type SegmentMode string

const (
	SegmentModeKills   SegmentMode = "kills"
	SegmentModeSmokes  SegmentMode = "smokes"
	SegmentModeUtility SegmentMode = "utility"
	SegmentModeRecap   SegmentMode = "recap"
	SegmentModeDeaths  SegmentMode = "deaths"
)

// KnownSegmentModes is the public CLI allowlist, in catalog order.
func KnownSegmentModes() []SegmentMode {
	return []SegmentMode{SegmentModeKills, SegmentModeSmokes, SegmentModeUtility, SegmentModeRecap, SegmentModeDeaths}
}

// ValidSegmentMode reports whether mode is a known public segment mode.
func ValidSegmentMode(mode SegmentMode) bool {
	switch mode {
	case SegmentModeKills, SegmentModeSmokes, SegmentModeUtility, SegmentModeRecap, SegmentModeDeaths:
		return true
	default:
		return false
	}
}

type RunOptions struct {
	SegmentMode SegmentMode
	// AlsoRecap, when set with SegmentModeKills, also builds the live-round
	// recap plan (freeze-end to round-end) from the same collector pass.
	AlsoRecap bool
}

// DualPlan is a kill-burst plan plus the sidecar recap and death plans from one parse.
type DualPlan struct {
	Kills  killplan.Plan
	Recap  killplan.Plan
	Deaths killplan.Plan
	Facts  recapplan.Facts
}

// RunWithContext drives the parser like RunWithOptions but aborts parsing when
// ctx is cancelled (e.g. an Asynq task deadline or a server shutdown), returning
// the context error instead of a partial plan. demoinfocs has no context-aware
// entry point, so a watcher goroutine calls p.Cancel() — which aborts
// ParseToEnd and drains its internal queues — when ctx is done.
//
// The caller still owns p and is responsible for Close(). The watcher is joined
// before this function returns, so Close() never races a Cancel() in flight.
func RunWithContext(ctx context.Context, p demoinfocs.Parser, target string, r rules.Rules, m PlanMeta, opts RunOptions) (killplan.Plan, error) {
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		select {
		case <-ctx.Done():
			p.Cancel()
		case <-stop:
		}
	})
	defer func() {
		close(stop)
		wg.Wait()
	}()

	plan, err := RunWithOptions(p, target, r, m, opts)
	if ctxErr := ctx.Err(); ctxErr != nil {
		return killplan.Plan{}, fmt.Errorf("parse demo: %w", ctxErr)
	}
	return plan, err
}

func RunWithOptions(p demoinfocs.Parser, target string, r rules.Rules, m PlanMeta, opts RunOptions) (killplan.Plan, error) {
	dual, err := RunDualWithOptions(p, target, r, m, opts)
	return dual.Kills, err
}

// RunDualWithOptions is RunWithOptions plus the optional recap sidecar.
func RunDualWithOptions(p demoinfocs.Parser, target string, r rules.Rules, m PlanMeta, opts RunOptions) (DualPlan, error) {
	watch := TrackFirstPacketTick(p)
	headerWatch := TrackDemoHeader(p)
	var dual DualPlan
	var err error
	switch opts.SegmentMode {
	case "", SegmentModeKills:
		dual, err = collectKills(p, target, r, m, SegmentModeKills, opts.AlsoRecap)
	case SegmentModeSmokes:
		dual.Kills, err = runSmokes(p, target, r, m)
	case SegmentModeUtility:
		dual.Kills, err = runUtility(p, target, r, m)
	case SegmentModeRecap:
		dual.Kills, err = runKillEvents(p, target, r, m, SegmentModeRecap)
		dual.Recap = dual.Kills
	case SegmentModeDeaths:
		dual.Kills, err = runKillEvents(p, target, r, m, SegmentModeDeaths)
	default:
		return DualPlan{}, fmt.Errorf("unknown segment mode %q", opts.SegmentMode)
	}
	if err != nil {
		return dual, err
	}
	if tick, seen := watch.Snapshot(); seen {
		dual.Kills.Demo.FirstFullPacketTick = &tick
		if len(dual.Recap.Segments) > 0 || dual.Recap.Demo.Tickrate > 0 {
			dual.Recap.Demo.FirstFullPacketTick = &tick
		}
	}
	if header, ok := headerWatch.Header(); ok {
		applyDemoHeader(&dual.Kills.Demo, header)
		if len(dual.Recap.Segments) > 0 || dual.Recap.Demo.Tickrate > 0 {
			applyDemoHeader(&dual.Recap.Demo, header)
		}
		if len(dual.Deaths.Segments) > 0 || dual.Deaths.Demo.Tickrate > 0 {
			applyDemoHeader(&dual.Deaths.Demo, header)
		}
	}
	return dual, nil
}

func applyDemoHeader(demo *killplan.Demo, header DemoHeader) {
	if demo.CS2Build == 0 {
		demo.CS2Build = header.BuildNum
	}
	if demo.PatchVersion == 0 {
		demo.PatchVersion = header.PatchVersion
	}
}

// RunKillsAndRecapWithContext parses once and returns kill bursts plus recap rounds.
func RunKillsAndRecapWithContext(ctx context.Context, p demoinfocs.Parser, target string, r rules.Rules, m PlanMeta) (DualPlan, error) {
	return runCancellable(ctx, p, func() (DualPlan, error) {
		return RunDualWithOptions(p, target, r, m, RunOptions{SegmentMode: SegmentModeKills, AlsoRecap: true})
	})
}

// RunKillsWithContext parses once and returns only the target's kill bursts:
// the extra players of a multi-POV job need no recap or deaths.
func RunKillsWithContext(ctx context.Context, p demoinfocs.Parser, target string, r rules.Rules, m PlanMeta) (killplan.Plan, error) {
	dual, err := runCancellable(ctx, p, func() (DualPlan, error) {
		return RunDualWithOptions(p, target, r, m, RunOptions{SegmentMode: SegmentModeKills})
	})
	return dual.Kills, err
}

func runCancellable(ctx context.Context, p demoinfocs.Parser, run func() (DualPlan, error)) (DualPlan, error) {
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		select {
		case <-ctx.Done():
			p.Cancel()
		case <-stop:
		}
	})
	defer func() {
		close(stop)
		wg.Wait()
	}()

	dual, err := run()
	if ctxErr := ctx.Err(); ctxErr != nil {
		return DualPlan{}, fmt.Errorf("parse demo: %w", ctxErr)
	}
	return dual, err
}
