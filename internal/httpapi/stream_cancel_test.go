package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

func newStreamCancelFixture(t *testing.T, status streamclips.Status) (*Handlers, *fakeStreamRepo, *cancelingQueue, uuid.UUID) {
	t.Helper()
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	repo := newFakeStreamRepo()
	id := uuid.New()
	repo.jobs[id] = streamclips.Job{ID: id, Status: status}
	queue := &cancelingQueue{}
	h := NewHandlers(newFakeRepo(), store, queue, WithStreamRepository(repo), WithStreamJobLocks(streamclips.NewJobLocks()))
	return h, repo, queue, id
}

func postStreamCancel(h *Handlers, id uuid.UUID) *httptest.ResponseRecorder {
	rw := httptest.NewRecorder()
	Routes(h).ServeHTTP(rw, httptest.NewRequest(http.MethodPost, "/api/stream-jobs/"+id.String()+"/cancel", nil))
	return rw
}

func TestCancelEndsAStalledStreamRenderFailed(t *testing.T) {
	h, repo, queue, id := newStreamCancelFixture(t, streamclips.StatusRendering)
	variant := streamclips.VariantNames()[0]
	state, err := streamclips.NewRenderState(id, variant, streamclips.StatusRendering, nil, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.writeStreamRenderState(state); err != nil {
		t.Fatal(err)
	}
	rw := postStreamCancel(h, id)
	if rw.Code != http.StatusOK {
		t.Fatalf("status = %d, body=%s", rw.Code, rw.Body.String())
	}
	if len(queue.canceled) != 1 || queue.canceled[0] != id {
		t.Fatalf("queue cancel calls = %v, want [%s]", queue.canceled, id)
	}
	got := repo.jobs[id]
	if got.Status != streamclips.StatusFailed || !strings.HasPrefix(got.FailureReason, "cancelled:") {
		t.Fatalf("job = %s %q, want failed with a cancelled: reason", got.Status, got.FailureReason)
	}
	written, ok, err := h.readStreamRenderState(id, variant)
	if err != nil || !ok {
		t.Fatalf("render state: ok=%v err=%v", ok, err)
	}
	if written.Status != streamclips.StatusFailed || !strings.HasPrefix(written.Error, "cancelled:") {
		t.Fatalf("render state = %s %q, want failed with a cancelled: error", written.Status, written.Error)
	}
}

func TestCancelRefusesAReadyStream(t *testing.T) {
	h, repo, _, id := newStreamCancelFixture(t, streamclips.StatusReady)
	if rw := postStreamCancel(h, id); rw.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409; body=%s", rw.Code, rw.Body.String())
	}
	if got := repo.jobs[id].Status; got != streamclips.StatusReady {
		t.Fatalf("job status = %s, want ready untouched", got)
	}
}
