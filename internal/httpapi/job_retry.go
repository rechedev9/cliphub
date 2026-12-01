package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/tasks"
)

type failedReleaser interface {
	ReleaseFailed(ctx context.Context, id uuid.UUID, next job.Status) error
}

func (h *Handlers) RetryJob(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	plan := job.PlanRetry(j)
	if !plan.OK {
		writeError(w, http.StatusConflict, "job cannot be retried")
		return
	}
	releaser, ok := h.repo.(failedReleaser)
	if !ok {
		internalError(w, "retry job", errors.New("job store cannot release a failed job"))
		return
	}
	if err := releaser.ReleaseFailed(r.Context(), j.ID, plan.Next); err != nil {
		writeRetryReleaseError(w, err)
		return
	}
	status := plan.Next
	if plan.Task == job.RetryParse {
		if err := h.repo.SetParseInputs(r.Context(), j.ID, job.ParseInputs{
			TargetSteamID: j.TargetSteamID,
			MultiPOV:      j.MultiPOV,
			Rules:         j.Rules,
		}); err != nil {
			internalError(w, "retry parse inputs", err)
			return
		}
		status = job.StatusParsing
	}
	if err := h.enqueueRetry(j.ID, plan.Task); err != nil {
		internalError(w, "enqueue retry", err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{"id": j.ID, "status": status})
}

func (h *Handlers) enqueueRetry(id uuid.UUID, task job.RetryTask) error {
	var tk *asynq.Task
	var err error
	switch task {
	case job.RetryNone:
		return nil
	case job.RetryScan:
		tk, err = tasks.NewScanRosterTask(id)
	case job.RetryParse:
		tk, err = tasks.NewParseDemoTask(id)
	default:
		return errors.New("unknown retry task")
	}
	if err != nil {
		return err
	}
	_, err = h.queue.EnqueueWithTransition(tk, func(decision error) error {
		return h.persistJobQueueDecision(id, string(task), decision)
	})
	return err
}

func writeRetryReleaseError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, job.ErrNotFound):
		writeError(w, http.StatusNotFound, "job not found")
	case errors.Is(err, job.ErrConflict):
		writeError(w, http.StatusConflict, "job cannot be retried")
	default:
		internalError(w, "release failed job", err)
	}
}
