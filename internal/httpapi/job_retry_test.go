package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/tasks"
)

func newRetryFixture(status job.Status, reason string) (*Handlers, *fakeRepo, *fakeQueue, uuid.UUID) {
	repo := newFakeRepo()
	id := uuid.New()
	repo.jobs[id] = job.Job{ID: id, Status: status, FailureReason: reason}
	queue := &fakeQueue{}
	return NewHandlers(repo, newFakeStorage(), queue), repo, queue, id
}

func postRetry(h *Handlers, id uuid.UUID) *httptest.ResponseRecorder {
	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodPost, "/api/jobs/"+id.String()+"/retry", nil))
	return rw
}

func TestRetryRefusesARunningJobAndADemoItCannotFix(t *testing.T) {
	h, repo, queue, id := newRetryFixture(job.StatusParsing, "")
	if rw := postRetry(h, id); rw.Code != http.StatusConflict {
		t.Fatalf("running = %d, body=%s", rw.Code, rw.Body.String())
	}
	repo.jobs[id] = job.Job{ID: id, Status: job.StatusFailed, FailureReason: "demo_incompatible: old build"}
	if rw := postRetry(h, id); rw.Code != http.StatusConflict {
		t.Fatalf("incompatible = %d, body=%s", rw.Code, rw.Body.String())
	}
	if repo.jobs[id].Status != job.StatusFailed || len(queue.enqueued) != 0 {
		t.Fatalf("refused retry changed job to %s or enqueued %d", repo.jobs[id].Status, len(queue.enqueued))
	}
}

func TestRetryReanalysesAnInterruptedScan(t *testing.T) {
	h, repo, queue, id := newRetryFixture(job.StatusFailed, "interrupted: the orchestrator restarted mid-scanning")
	rw := postRetry(h, id)
	if rw.Code != http.StatusAccepted {
		t.Fatalf("status = %d, body=%s", rw.Code, rw.Body.String())
	}
	if repo.jobs[id].Status != job.StatusQueued || repo.jobs[id].FailureReason != "" {
		t.Fatalf("job = %s %q", repo.jobs[id].Status, repo.jobs[id].FailureReason)
	}
	if len(queue.enqueued) != 1 || queue.enqueued[0].Type() != tasks.TypeScanRoster {
		t.Fatalf("enqueued = %v", queue.enqueued)
	}
}

func TestRetryRestoresACaptureFailureWithoutEnqueueing(t *testing.T) {
	h, repo, queue, id := newRetryFixture(job.StatusFailed, "steam_not_running: Steam")
	stored := repo.jobs[id]
	stored.TargetSteamID = "76561198000000000"
	stored.KillPlan = &killplan.Plan{}
	repo.jobs[id] = stored
	rw := postRetry(h, id)
	if rw.Code != http.StatusAccepted {
		t.Fatalf("status = %d, body=%s", rw.Code, rw.Body.String())
	}
	if repo.jobs[id].Status != job.StatusParsed {
		t.Fatalf("status = %s, want parsed", repo.jobs[id].Status)
	}
	if len(queue.enqueued) != 0 {
		t.Fatalf("enqueued %d tasks, want none", len(queue.enqueued))
	}
}
