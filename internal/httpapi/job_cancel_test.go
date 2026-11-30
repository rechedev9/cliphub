package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
)

type cancelingQueue struct {
	fakeQueue
	canceled []uuid.UUID
	stops    bool
}

func (q *cancelingQueue) CancelJob(id uuid.UUID) bool {
	q.canceled = append(q.canceled, id)
	return q.stops
}

func newCancelFixture(t *testing.T, status job.Status) (*Handlers, *fakeRepo, *cancelingQueue, uuid.UUID) {
	t.Helper()
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	repo := newFakeRepo()
	id := uuid.New()
	repo.jobs[id] = job.Job{ID: id, Status: status}
	queue := &cancelingQueue{}
	return NewHandlers(repo, store, queue), repo, queue, id
}

func postCancel(h *Handlers, id uuid.UUID) *httptest.ResponseRecorder {
	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodPost, "/api/jobs/"+id.String()+"/cancel", nil))
	return rw
}

func TestCancelEndsAStalledScanFailedWhenNoWorkerHoldsIt(t *testing.T) {
	h, repo, queue, id := newCancelFixture(t, job.StatusScanning)
	rw := postCancel(h, id)
	if rw.Code != http.StatusOK {
		t.Fatalf("status = %d, body=%s", rw.Code, rw.Body.String())
	}
	if len(queue.canceled) != 1 || queue.canceled[0] != id {
		t.Fatalf("queue cancel calls = %v, want [%s]", queue.canceled, id)
	}
	got := repo.jobs[id]
	if got.Status != job.StatusFailed || !strings.HasPrefix(got.FailureReason, "cancelled:") {
		t.Fatalf("job = %s %q, want failed with a cancelled: reason", got.Status, got.FailureReason)
	}
}

func TestCancelEndsAStalledRenderFailed(t *testing.T) {
	h, _, _, id := newCancelFixture(t, job.StatusComposed)
	variant := renderplan.LoadoutCatalog()[0].Variant
	if err := h.writeRenderVariantState(renderplan.RenderVariantState{JobID: id, Variant: variant, Status: renderplan.RenderVariantStatusRendering}); err != nil {
		t.Fatal(err)
	}
	if rw := postCancel(h, id); rw.Code != http.StatusOK {
		t.Fatalf("status = %d, body=%s", rw.Code, rw.Body.String())
	}
	state, ok, err := h.readRenderVariantState(id, variant)
	if err != nil || !ok {
		t.Fatalf("render state: ok=%v err=%v", ok, err)
	}
	if state.Status != renderplan.RenderVariantStatusFailed || !strings.HasPrefix(state.Error, "cancelled:") {
		t.Fatalf("render state = %s %q, want failed with a cancelled: error", state.Status, state.Error)
	}
}

func TestCancelRefusesAJobWithNothingInFlight(t *testing.T) {
	h, repo, _, id := newCancelFixture(t, job.StatusParsed)
	if rw := postCancel(h, id); rw.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409; body=%s", rw.Code, rw.Body.String())
	}
	if got := repo.jobs[id].Status; got != job.StatusParsed {
		t.Fatalf("job status = %s, want parsed untouched", got)
	}
}
