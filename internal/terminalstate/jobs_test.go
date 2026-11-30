package terminalstate

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/store"
)

var errDiskFull = errors.New("disk full")

type brokenFailureWrites struct {
	store.JobRepository
	failedWrites int
	remaining    int
}

func (r *brokenFailureWrites) UpdateStatus(ctx context.Context, id uuid.UUID, s job.Status, reason string) error {
	if s == job.StatusFailed {
		r.failedWrites++
		if r.remaining != 0 {
			r.remaining--
			return errDiskFull
		}
	}
	return r.JobRepository.UpdateStatus(ctx, id, s, reason)
}

func seededJob(t *testing.T, status job.Status) (store.JobRepository, uuid.UUID) {
	t.Helper()
	return seededJobIn(t, store.NewMemoryJobRepository(), status)
}

func jobRepositoriesUnderTest(t *testing.T) map[string]store.JobRepository {
	t.Helper()
	sqlite, err := store.NewSQLiteJobRepository(filepath.Join(t.TempDir(), "jobs.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlite.Close() })
	return map[string]store.JobRepository{"memory": store.NewMemoryJobRepository(), "sqlite": sqlite}
}

func seededJobIn(t *testing.T, repo store.JobRepository, status job.Status) (store.JobRepository, uuid.UUID) {
	t.Helper()
	j := &job.Job{ID: uuid.New(), Status: status, DemoPath: "demos/a.dem", DemoSHA256: "sha", Rules: rules.Default()}
	if err := repo.Create(context.Background(), j); err != nil {
		t.Fatal(err)
	}
	return repo, j.ID
}

func TestAFailedStatusWriteIsRetried(t *testing.T) {
	inner, id := seededJob(t, job.StatusParsing)
	broken := &brokenFailureWrites{JobRepository: inner, remaining: 2}
	repo := NewJobs(broken, 0)

	if err := repo.UpdateStatus(context.Background(), id, job.StatusFailed, "parse failed"); err != nil {
		t.Fatalf("UpdateStatus = %v, want nil after a retry", err)
	}
	got, err := inner.Get(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != job.StatusFailed || broken.failedWrites != 3 {
		t.Fatalf("stored status = %s after %d writes, want failed after 3", got.Status, broken.failedWrites)
	}
}

func TestAFailedStatusTheStoreRefusesIsReportedFromMemory(t *testing.T) {
	for name, repo := range jobRepositoriesUnderTest(t) {
		t.Run(name, func(t *testing.T) {
			failedStatusIsReportedFromMemory(t, repo)
		})
	}
}

func failedStatusIsReportedFromMemory(t *testing.T, base store.JobRepository) {
	inner, id := seededJobIn(t, base, job.StatusParsing)
	repo := NewJobs(&brokenFailureWrites{JobRepository: inner, remaining: -1}, 0)
	ctx := context.Background()

	if err := repo.UpdateStatus(ctx, id, job.StatusFailed, "save plan: disk full"); err != nil {
		t.Fatalf("UpdateStatus = %v, want nil once the failure is kept in memory", err)
	}

	got, err := repo.Get(ctx, id)
	if err != nil || got.Status != job.StatusFailed || got.FailureReason != "save plan: disk full" {
		t.Fatalf("Get = %s %q %v, want failed with the reason", got.Status, got.FailureReason, err)
	}
	meta, _ := repo.GetMeta(ctx, id)
	status, reason, _, _ := repo.GetStatus(ctx, id)
	rows, _ := repo.GetStatuses(ctx, []uuid.UUID{id})
	listed, _ := repo.List(ctx, 10)
	failed, _ := repo.ListByStatus(ctx, job.StatusFailed)
	parsing, _ := repo.ListByStatus(ctx, job.StatusParsing)
	if meta.Status != job.StatusFailed || status != job.StatusFailed || reason != "save plan: disk full" {
		t.Fatalf("GetMeta = %s, GetStatus = %s %q, want failed", meta.Status, status, reason)
	}
	if rows[id].Status != job.StatusFailed || len(listed) != 1 || listed[0].Status != job.StatusFailed {
		t.Fatalf("GetStatuses = %+v, List = %+v, want failed", rows, listed)
	}
	if len(failed) != 1 || failed[0].ID != id || len(parsing) != 0 {
		t.Fatalf("ListByStatus failed = %d, parsing = %d, want 1 and 0", len(failed), len(parsing))
	}
}

func TestANewStatusReplacesTheFailureKeptInMemory(t *testing.T) {
	inner, id := seededJob(t, job.StatusParsing)
	repo := NewJobs(&brokenFailureWrites{JobRepository: inner, remaining: -1}, 0)
	ctx := context.Background()
	_ = repo.UpdateStatus(ctx, id, job.StatusFailed, "disk full")

	if err := repo.UpdateStatus(ctx, id, job.StatusQueued, ""); err != nil {
		t.Fatal(err)
	}
	got, _ := repo.Get(ctx, id)
	if got.Status != job.StatusQueued {
		t.Fatalf("status after a retry = %s, want queued", got.Status)
	}
}

func TestAMissingJobIsNotKeptAsFailed(t *testing.T) {
	repo := NewJobs(store.NewMemoryJobRepository(), 0)
	id := uuid.New()

	if err := repo.UpdateStatus(context.Background(), id, job.StatusFailed, "gone"); !errors.Is(err, job.ErrNotFound) {
		t.Fatalf("UpdateStatus = %v, want ErrNotFound", err)
	}
	if _, err := repo.Get(context.Background(), id); !errors.Is(err, job.ErrNotFound) {
		t.Fatalf("Get = %v, want ErrNotFound", err)
	}
}
