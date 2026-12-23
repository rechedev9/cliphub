package main

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type generateCinematicIn struct {
	planCinematicIn
	Approve     string  `json:"approve,omitempty" jsonschema:"approval_code from a first call, only after the user agreed"`
	PreviewFrom float64 `json:"preview_from_seconds,omitempty" jsonschema:"with preview_to_seconds, render only that stretch of the video at 540p from the existing recording"`
	PreviewTo   float64 `json:"preview_to_seconds,omitempty" jsonschema:"end of the preview, at most 15 s after preview_from_seconds"`
}

func registerCinematicGenerateTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "generate_cinematic", Meta: appToolMeta(jobProgressAppURI),
		Description: "Make the Cinemática plan_cinematic plans with the same options: record the player's POV and the outside cameras, then edit and mix the video. " +
			"This opens CS2 full screen and records for minutes; a new track, intensity, cards or counter reuses the recording. Calling again after a failure or a cancel_job keeps what was already recorded. " +
			startApprovalHint + ` With preview_from_seconds and preview_to_seconds it only renders that stretch at 540p and needs a recording of the round. Follow with wait_for_job and variant "cinematic".`},
		func(ctx context.Context, req *mcp.CallToolRequest, in generateCinematicIn) (*mcp.CallToolResult, generateOut, error) {
			if err := in.check(); err != nil {
				return nil, generateOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, generateOut{}, toolError(err)
			}
			proposal, err := c.GetCinematicPlan(ctx, in.query())
			if err != nil {
				return nil, generateOut{}, toolError(err)
			}
			start := tuiclient.CinematicStart{Round: proposal.Plan.Options.Round, SongID: in.Music, Intensity: in.Intensity, Cards: !in.NoCards, Counter: in.Counter}
			summary := cinematicSummary(proposal.Plan)
			if in.PreviewFrom != 0 || in.PreviewTo != 0 {
				fps := float64(proposal.Plan.OutputFPS)
				stretch := cinematicjob.Stretch{FirstFrame: int(in.PreviewFrom * fps), EndFrame: min(int(in.PreviewTo*fps), proposal.Plan.TotalFrames)}
				if !stretch.Valid(proposal.Plan) {
					return nil, generateOut{}, errors.New("a preview needs preview_from_seconds before preview_to_seconds, inside the video and at most 15 s long")
				}
				start.Preview = &stretch
				summary = fmt.Sprintf("Montar una vista previa a 540p de la Cinemática, del segundo %.1f al %.1f, con lo ya grabado. No abre CS2.", in.PreviewFrom, in.PreviewTo)
			}
			ok, err := sessionApprovals.approve(req, approvalSpec{Tool: "generate_cinematic", JobID: in.JobID, Request: start, Summary: summary, Given: in.Approve, Auto: autoStart})
			if err != nil {
				return nil, generateOut{}, err
			}
			if ok.Ask != nil {
				return ok.Ask, generateOut{}, nil
			}
			if !ok.Approved {
				return nil, generateOut{NeedsApproval: true, ApprovalCode: ok.Code, Summary: summary}, nil
			}
			doc, err := c.StartCinematic(ctx, in.JobID, start)
			if err != nil {
				return nil, generateOut{}, toolError(err)
			}
			status := cinematicjob.StatusQueued
			if doc.Run != nil {
				status = doc.Run.Status
			}
			return nil, startedOut(summary, tuiclient.EnqueueResponse{ID: in.JobID, Status: status}, cinematicjob.Variant), nil
		})
}

func cinematicSummary(plan cinematic.Plan) string {
	bajas := 0
	for _, accent := range plan.Accents {
		bajas += len(accent.Victims)
	}
	return fmt.Sprintf("Grabar una Cinemática de %s en %s, ronda %d, %s, %.0f s, intensidad %s. CS2 se abrirá a pantalla completa y grabará durante varios minutos.",
		quotedName(plan.Player, "el jugador"), quotedName(plan.Map, "la demo"), plan.Options.Round, plural(bajas, "baja", "bajas"), plan.DurationSeconds, plan.Options.Intensity)
}

var cinematicPercent = map[string]int{
	cinematicjob.PhaseCapturingPOV:      10,
	cinematicjob.PhaseCapturingExternal: 40,
	cinematicjob.PhaseEditing:           65,
	cinematicjob.PhaseMixing:            85,
	cinematicjob.PhaseValidating:        95,
}

func cinematicJobOut(jobID string, doc cinematicjob.Document) jobOut {
	out := jobOut{JobID: jobID}
	run := doc.Run
	if run == nil {
		out.Status, out.Note = "none", "No Cinemática was started for this job."
		return out
	}
	out.Status, out.Running = cleanName(run.Status), run.Active()
	if out.Running {
		out.Stage, out.Percent = cleanName(run.Phase), cinematicPercent[run.Phase]
	}
	if run.Status == cinematicjob.StatusFailed {
		out.FailureCode, out.FailureReason = "cinematic_failed", cleanText(run.Error, maxErrorRunes)
	}
	if run.Preview && run.Status == cinematicjob.StatusReady {
		out.Note = "The 540p stretch is ready: Studio plays it on the Cinemática screen of this video."
	}
	return out
}

func cinematicName(round int) string {
	return "cinematic-r" + fmt.Sprintf("%02d", round)
}

func cinematicRoundOf(name string) (int, error) {
	digits, ok := strings.CutPrefix(name, "cinematic-r")
	round, err := strconv.Atoi(digits)
	if !ok || err != nil || round < 1 {
		return 0, errors.New("name must be a Cinemática name from list_videos")
	}
	return round, nil
}

func addCinematicVideos(ctx context.Context, c *tuiclient.Client, jobID, origin string, out *listVideosOut) {
	doc, err := c.GetCinematic(ctx, jobID)
	if err != nil {
		out.Note = "The Cinemática videos of this job could not be read: " + toolError(err).Error()
		return
	}
	for _, video := range doc.Videos {
		v := videoOut{Variant: cinematicjob.Variant, Name: cinematicName(video.Round), Status: cinematicjob.StatusReady, DurationSeconds: video.Seconds}
		if origin != "" {
			v.URL = cinematicVideoURL(origin, jobID, video.Round)
		}
		out.Videos = append(out.Videos, v)
	}
	if run := doc.Run; run != nil && !run.Preview && run.Status != cinematicjob.StatusReady {
		out.OtherRenders = append(out.OtherRenders, renderNote{Variant: cinematicjob.Variant, Status: cleanName(run.Status), Error: cleanText(run.Error, maxErrorRunes)})
	}
}
