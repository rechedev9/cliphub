package terminalstate

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/store"
)

type Jobs struct {
	store.JobRepository
	backoff time.Duration
	mu      sync.Mutex
	failed  map[uuid.UUID]string
}

func NewJobs(inner store.JobRepository, backoff time.Duration) *Jobs {
	return &Jobs{JobRepository: inner, backoff: backoff, failed: map[uuid.UUID]string{}}
}

func (r *Jobs) UpdateStatus(ctx context.Context, id uuid.UUID, s job.Status, reason string) error {
	if s != job.StatusFailed {
		err := r.JobRepository.UpdateStatus(ctx, id, s, reason)
		if err == nil {
			r.forget(id)
		}
		return err
	}
	err := retry(ctx, r.backoff, func() error { return r.JobRepository.UpdateStatus(ctx, id, s, reason) })
	if err == nil || errors.Is(err, job.ErrNotFound) {
		if err == nil {
			r.forget(id)
		}
		return err
	}
	r.mu.Lock()
	r.failed[id] = reason
	r.mu.Unlock()
	log.Printf("jobs: job=%s failed status kept in memory after %d writes failed: %v", id, writeAttempts, err)
	recordKeptInMemory(id.String(), "job_failure_kept_in_memory", err)
	return nil
}

func (r *Jobs) Delete(ctx context.Context, id uuid.UUID) error {
	err := r.JobRepository.Delete(ctx, id)
	if err == nil {
		r.forget(id)
	}
	return err
}

func (r *Jobs) Get(ctx context.Context, id uuid.UUID) (job.Job, error) {
	j, err := r.JobRepository.Get(ctx, id)
	return r.overlay(j), err
}

func (r *Jobs) GetMeta(ctx context.Context, id uuid.UUID) (job.Job, error) {
	j, err := r.JobRepository.GetMeta(ctx, id)
	return r.overlay(j), err
}

func (r *Jobs) GetStatus(ctx context.Context, id uuid.UUID) (job.Status, string, int, error) {
	status, reason, segments, err := r.JobRepository.GetStatus(ctx, id)
	if kept, ok := r.reason(id); ok && err == nil {
		return job.StatusFailed, kept, 0, nil
	}
	return status, reason, segments, err
}

func (r *Jobs) GetStatuses(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]job.StatusRow, error) {
	rows, err := r.JobRepository.GetStatuses(ctx, ids)
	for id := range rows {
		if kept, ok := r.reason(id); ok {
			rows[id] = job.StatusRow{Status: job.StatusFailed, FailureReason: kept}
		}
	}
	return rows, err
}

func (r *Jobs) List(ctx context.Context, limit int) ([]job.Job, error) {
	jobs, err := r.JobRepository.List(ctx, limit)
	return r.overlayAll(jobs), err
}

func (r *Jobs) ListBySeries(ctx context.Context, series string) ([]job.Job, error) {
	jobs, err := r.JobRepository.ListBySeries(ctx, series)
	return r.overlayAll(jobs), err
}

func (r *Jobs) ListByStatus(ctx context.Context, status job.Status) ([]job.Job, error) {
	jobs, err := r.JobRepository.ListByStatus(ctx, status)
	if err != nil {
		return jobs, err
	}
	out := make([]job.Job, 0, len(jobs))
	listed := map[uuid.UUID]bool{}
	for _, j := range jobs {
		if _, ok := r.reason(j.ID); ok && status != job.StatusFailed {
			continue
		}
		listed[j.ID] = true
		out = append(out, r.overlay(j))
	}
	if status != job.StatusFailed {
		return out, nil
	}
	for _, id := range r.keptIDs() {
		if listed[id] {
			continue
		}
		j, err := r.GetMeta(ctx, id)
		if err != nil {
			continue
		}
		out = append(out, j)
	}
	return out, nil
}

func (r *Jobs) overlay(j job.Job) job.Job {
	if kept, ok := r.reason(j.ID); ok {
		j.Status = job.StatusFailed
		j.FailureReason = kept
		j.FailureCode = obs.ClassOf(kept)
	}
	return j
}

func (r *Jobs) overlayAll(jobs []job.Job) []job.Job {
	for i := range jobs {
		jobs[i] = r.overlay(jobs[i])
	}
	return jobs
}

func (r *Jobs) reason(id uuid.UUID) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	reason, ok := r.failed[id]
	return reason, ok
}

func (r *Jobs) keptIDs() []uuid.UUID {
	r.mu.Lock()
	defer r.mu.Unlock()
	ids := make([]uuid.UUID, 0, len(r.failed))
	for id := range r.failed {
		ids = append(ids, id)
	}
	return ids
}

func (r *Jobs) forget(id uuid.UUID) {
	r.mu.Lock()
	delete(r.failed, id)
	r.mu.Unlock()
}
