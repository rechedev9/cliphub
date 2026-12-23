package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematiccapture"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/mapgeo"
	"github.com/rechedev9/cliphub/internal/mediaassets"
)

const cinematicSceneTimeout = 5 * time.Minute

var cinematicSlot = make(chan struct{}, 1)

func (h *Handlers) cinematicPlan(ctx context.Context, j job.Job, in cinematic.Input) (cinematic.Plan, *cinematic.External, error) {
	source := mapgeo.Source{CS2Exe: h.cs2Path(), Map: in.Map}
	if plan, external, ok := h.storedCinematicPlan(j, in, source); ok {
		return plan, external, nil
	}
	select {
	case cinematicSlot <- struct{}{}:
	case <-ctx.Done():
		return cinematic.Plan{}, nil, ctx.Err()
	}
	defer func() { <-cinematicSlot }()
	if plan, external, ok := h.storedCinematicPlan(j, in, source); ok {
		return plan, external, nil
	}
	external, err := h.resolveCinematicExternal(ctx, j, cinematiccapture.Request{Input: in, SteamID64: j.KillPlan.Target.SteamID64, Map: source})
	if errors.Is(err, cinematic.ErrNoBajas) {
		return cinematic.Plan{}, nil, err
	}
	if err != nil {
		log.Printf("httpapi: check the cameras of round %d of job %s: %v", in.Options.Round, j.ID, err)
		plan, err := cinematic.Build(in)
		return plan.Unchecked(), nil, err
	}
	plan, err := external.Plan(in)
	return plan, &external, err
}

func (h *Handlers) storedCinematicPlan(j job.Job, in cinematic.Input, source mapgeo.Source) (cinematic.Plan, *cinematic.External, bool) {
	stored, err := h.storage.Open(artifacts.CinematicExternalKey(j.ID, in.Options.Round))
	if err != nil {
		return cinematic.Plan{}, nil, false
	}
	defer stored.Close()
	var external cinematic.External
	if err := json.NewDecoder(stored).Decode(&external); err != nil || external.MapKey != cinematiccapture.MapKey(source) {
		return cinematic.Plan{}, nil, false
	}
	plan, err := external.Plan(in)
	return plan, &external, err == nil
}

func (h *Handlers) resolveCinematicExternal(ctx context.Context, j job.Job, req cinematiccapture.Request) (cinematic.External, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cinematicSceneTimeout)
	defer cancel()
	if j.DemoPath == "" {
		return cinematic.External{}, errors.New("the job has no stored demo")
	}
	if err := mediaassets.VerifyContent(ctx, h.storage, j.DemoPath, req.Input.DemoSHA256, 8<<30); err != nil {
		return cinematic.External{}, err
	}
	demo, err := h.storage.Open(j.DemoPath)
	if err != nil {
		return cinematic.External{}, err
	}
	defer demo.Close()
	external, err := cinematiccapture.Resolve(ctx, demo, req)
	if err != nil {
		return cinematic.External{}, err
	}
	if external.MapKey != cinematiccapture.MapKey(req.Map) {
		return external, nil
	}
	raw, err := json.Marshal(external)
	if err != nil {
		return cinematic.External{}, err
	}
	if err := h.storage.Put(artifacts.CinematicExternalKey(j.ID, req.Input.Options.Round), bytes.NewReader(raw)); err != nil {
		return cinematic.External{}, fmt.Errorf("store the cinematic cameras: %w", err)
	}
	return external, nil
}
