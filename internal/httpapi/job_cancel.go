package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

const cancelledReason = obs.PrefixCancelled + " the user cancelled work that had stopped making progress"

type JobCanceler interface {
	CancelJob(uuid.UUID) bool
}

type cancelJobResponse struct {
	Cancelled bool     `json:"cancelled"`
	Stopped   bool     `json:"stopped"`
	Job       bool     `json:"job"`
	Renders   []string `json:"renders,omitempty"`
}

func (h *Handlers) CancelJob(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	out := cancelJobResponse{}
	if canceler, ok := h.queue.(JobCanceler); ok {
		out.Stopped = canceler.CancelJob(j.ID)
	}
	if jobIsInFlight(j.Status) {
		if err := h.repo.UpdateStatus(r.Context(), j.ID, job.StatusFailed, cancelledReason); err != nil {
			internalError(w, "cancel job", err)
			return
		}
		out.Job = true
	}
	renders, err := h.failActiveRenders(j.ID)
	if err != nil {
		internalError(w, "cancel job renders", err)
		return
	}
	out.Renders = renders
	cinematicStopped, err := cinematicjob.FailActive(h.storage, j.ID, cancelledReason)
	if err != nil {
		internalError(w, "cancel the Cinemática", err)
		return
	}
	if cinematicStopped {
		out.Renders = append(out.Renders, cinematicjob.Variant)
	}
	if err := h.failActiveGenerateRun(j.ID); err != nil {
		internalError(w, "cancel generate run", err)
		return
	}
	out.Cancelled = out.Stopped || out.Job || len(out.Renders) > 0
	if !out.Cancelled {
		writeCodedError(w, http.StatusConflict, "nothing_to_cancel", fmt.Sprintf("job is %s and has no work in flight to cancel", j.Status))
		return
	}
	recordJobCancelled(j.ID, out)
	writeJSON(w, http.StatusOK, out)
}

func (h *Handlers) failActiveRenders(id uuid.UUID) ([]string, error) {
	h.renderStateMu.Lock()
	defer h.renderStateMu.Unlock()
	var failed []string
	for _, loadout := range renderplan.LoadoutCatalog() {
		state, ok, err := h.readRenderVariantState(id, loadout.Variant)
		if err != nil {
			return failed, fmt.Errorf("read %s render state: %w", loadout.Variant, err)
		}
		if !ok || (state.Status != renderplan.RenderVariantStatusQueued && state.Status != renderplan.RenderVariantStatusRendering) {
			continue
		}
		state.Status = renderplan.RenderVariantStatusFailed
		state.Error = cancelledReason
		state.UpdatedAt = time.Now().UTC()
		if err := h.writeRenderVariantState(*state); err != nil {
			return failed, fmt.Errorf("write %s render state: %w", loadout.Variant, err)
		}
		failed = append(failed, loadout.Variant)
	}
	return failed, nil
}

func (h *Handlers) failActiveGenerateRun(id uuid.UUID) error {
	intent, ok, err := h.generateIntents.Read(id)
	if err != nil || !ok || intent.ActiveRunID == uuid.Nil {
		return err
	}
	_, err = h.generateIntents.Fail(id, intent.ActiveRunID, errors.New(cancelledReason), nil)
	return err
}

func recordJobCancelled(id uuid.UUID, out cancelJobResponse) {
	rec := obs.Default()
	if rec == nil {
		return
	}
	_ = rec.RecordError(obs.Event{
		JobID:   id.String(),
		Stage:   obs.StageWorker,
		Task:    "cancel_job",
		Class:   obs.ClassCancelled,
		Message: fmt.Sprintf("user cancelled stalled work: worker stopped=%t job=%t renders=%v", out.Stopped, out.Job, out.Renders),
	})
}
