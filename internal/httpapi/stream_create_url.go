package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/tasks"
	"github.com/rechedev9/cliphub/internal/vodfetch"
)

func (h *Handlers) createStreamJobFromURL(w http.ResponseWriter, r *http.Request) {
	if !h.requireYtdlpEnabled(w) {
		return
	}
	var req createStreamJobFromURLRequest
	if err := decodeSingleJSONBody(w, r, &req, false); err != nil {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			writeError(w, http.StatusRequestEntityTooLarge, "stream job JSON is too large")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid stream job JSON")
		return
	}
	source, err := vodfetch.ValidateSource(req.SourceURL)
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, "invalid_source_url", "invalid source_url: "+err.Error())
		return
	}
	kind, err := streamclips.ParseSourceKind(req.SourceKind)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.SourceKind == "" {
		kind = sourceKindOfURL(req.SourceURL)
	}
	if mismatch := sourceKindMismatch(kind, req.SourceURL); mismatch != "" {
		writeCodedError(w, http.StatusBadRequest, "source_kind_mismatch", mismatch)
		return
	}
	if err := streamclips.ValidateLayout(req.Variant); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	id := uuid.New()
	j := &streamclips.Job{
		ID:              id,
		Status:          streamclips.StatusAcquiring,
		SourcePath:      streamclips.SourceKey(id),
		SourceURL:       source.AcquisitionURL,
		PublicSourceURL: source.PublicURL,
		Title:           req.Title,
		SourceKind:      kind,
	}
	plan := h.newStreamEditPlan(req.Variant)
	if urlKind, err := vodfetch.ClassifySource(j.SourceURL); err == nil && (urlKind == vodfetch.SourceKickClip || urlKind == vodfetch.SourceKickVOD) {
		plan.StreamerBanner.Platform = streamclips.StreamerBannerPlatformKick
	}
	if err := h.streamRepo.Create(r.Context(), j); err != nil {
		internalError(w, "create stream job", err)
		return
	}
	if err := h.writeStreamEditPlanArtifact(j.ID, plan); err != nil {
		if markErr := h.streamRepo.UpdateStatus(r.Context(), j.ID, streamclips.StatusFailed, "write default stream edit plan: "+err.Error()); markErr != nil {
			err = errors.Join(err, markErr)
		}
		internalError(w, "write default stream edit plan", err)
		return
	}

	task, err := tasks.NewStreamAcquireTask(j.ID)
	if err != nil {
		internalError(w, "build stream acquire task", err)
		return
	}
	if _, err := h.queue.EnqueueWithTransition(task, func(decision error) error {
		return h.persistStreamAcquireQueueDecision(j.ID, decision)
	}, asynq.MaxRetry(0)); err != nil {
		internalError(w, "enqueue stream acquire task", err)
		return
	}
	h.recordFunnel("funnel.job_created")

	writeJSON(w, http.StatusAccepted, map[string]any{
		"id":     j.ID,
		"status": j.Status,
		"probe":  j.Probe,
	})
}

func sourceKindMismatch(kind streamclips.SourceKind, rawURL string) string {
	urlKind, err := vodfetch.ClassifySource(rawURL)
	if err != nil {
		return ""
	}
	switch {
	case kind == streamclips.SourceKindClip && (urlKind == vodfetch.SourceTwitchVOD || urlKind == vodfetch.SourceKickVOD):
		return "source_url is a full VOD, not a clip"
	case kind == streamclips.SourceKindVOD && (urlKind == vodfetch.SourceTwitchClip || urlKind == vodfetch.SourceKickClip):
		return "source_url is a clip, not a full VOD"
	default:
		return ""
	}
}

func sourceKindOfURL(rawURL string) streamclips.SourceKind {
	urlKind, err := vodfetch.ClassifySource(rawURL)
	if err == nil && (urlKind == vodfetch.SourceTwitchVOD || urlKind == vodfetch.SourceKickVOD) {
		return streamclips.SourceKindVOD
	}
	return streamclips.SourceKindClip
}

func (h *Handlers) persistStreamAcquireQueueDecision(id uuid.UUID, decision error) error {
	if decision == nil {
		return nil
	}
	markCtx, markCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer markCancel()
	if err := h.streamRepo.UpdateStatus(markCtx, id, streamclips.StatusFailed, "enqueue stream acquire task: "+decision.Error()); err != nil {
		return fmt.Errorf("mark stream job failed after acquire queue decision: %w", err)
	}
	return nil
}
