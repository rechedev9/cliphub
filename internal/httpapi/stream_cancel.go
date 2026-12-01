package httpapi

import (
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

func (h *Handlers) CancelStreamJob(w http.ResponseWriter, r *http.Request) {
	release := h.lockStreamJobRequest(r)
	defer release()
	j, ok := h.loadStreamJob(w, r)
	if !ok {
		return
	}
	out := cancelJobResponse{}
	if canceler, ok := h.queue.(JobCanceler); ok {
		out.Stopped = canceler.CancelJob(j.ID)
	}
	if j.Status == streamclips.StatusAcquiring || j.Status == streamclips.StatusRendering {
		if err := h.streamRepo.UpdateStatus(r.Context(), j.ID, streamclips.StatusFailed, cancelledReason); err != nil {
			internalError(w, "cancel stream job", err)
			return
		}
		out.Job = true
	}
	renders, err := h.failActiveStreamRenders(j.ID)
	if err != nil {
		internalError(w, "cancel stream renders", err)
		return
	}
	out.Renders = renders
	out.Cancelled = out.Stopped || out.Job || len(out.Renders) > 0
	if !out.Cancelled {
		writeCodedError(w, http.StatusConflict, "nothing_to_cancel", fmt.Sprintf("stream job is %s and has no work in flight to cancel", j.Status))
		return
	}
	h.streamRenderBoard.Clear(j.ID)
	recordStreamCancelled(j.ID, out)
	writeJSON(w, http.StatusOK, out)
}

func (h *Handlers) failActiveStreamRenders(id uuid.UUID) ([]string, error) {
	var failed []string
	for _, variant := range streamclips.VariantNames() {
		state, ok, err := h.readStreamRenderState(id, variant)
		if err != nil {
			return failed, fmt.Errorf("read %s stream render state: %w", variant, err)
		}
		if !ok || (state.Status != streamclips.StatusQueued && state.Status != streamclips.StatusRendering) {
			continue
		}
		state.Fail(cancelledReason, time.Now().UTC())
		if err := h.writeStreamRenderState(state); err != nil {
			return failed, fmt.Errorf("write %s stream render state: %w", variant, err)
		}
		failed = append(failed, variant)
	}
	return failed, nil
}

func recordStreamCancelled(id uuid.UUID, out cancelJobResponse) {
	rec := obs.Default()
	if rec == nil {
		return
	}
	_ = rec.RecordError(obs.Event{
		JobID:   id.String(),
		Stage:   obs.StageWorker,
		Task:    "cancel_stream",
		Class:   obs.ClassCancelled,
		Message: fmt.Sprintf("user cancelled stalled stream work: worker stopped=%t job=%t renders=%v", out.Stopped, out.Job, out.Renders),
	})
}
