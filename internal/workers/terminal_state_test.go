package workers

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/tasks"
	"github.com/rechedev9/cliphub/internal/terminalstate"
)

var errStoreDown = errors.New("database is locked")

type failingStatusRepo struct {
	*fakeRepo
	failOn job.Status
}

func (r *failingStatusRepo) UpdateStatus(ctx context.Context, id uuid.UUID, s job.Status, reason string) error {
	if s == r.failOn {
		return errStoreDown
	}
	return r.fakeRepo.UpdateStatus(ctx, id, s, reason)
}

type failingMetaRepo struct{ *fakeRepo }

func (r *failingMetaRepo) GetMeta(context.Context, uuid.UUID) (job.Job, error) {
	return job.Job{}, errStoreDown
}

type failingPlanRepo struct{ *fakeRepo }

func (r *failingPlanRepo) SetKillPlan(context.Context, uuid.UUID, killplan.Plan) error {
	return errStoreDown
}

type brokenJobStore struct {
	store.JobRepository
}

func (r *brokenJobStore) UpdateStatus(ctx context.Context, id uuid.UUID, s job.Status, reason string) error {
	if s == job.StatusParsing {
		return r.JobRepository.UpdateStatus(ctx, id, s, reason)
	}
	return errStoreDown
}

func (r *brokenJobStore) SetKillPlan(context.Context, uuid.UUID, killplan.Plan) error {
	return errStoreDown
}

func queuedParseJob(status job.Status) (*fakeRepo, *fakeStorage, uuid.UUID) {
	repo := newFakeRepo()
	files := newFakeStorage()
	id := uuid.New()
	repo.jobs[id] = &job.Job{ID: id, Status: status, DemoPath: "demos/test.dem", TargetSteamID: "76561198148986856", Rules: rules.Default()}
	return repo, files, id
}

func TestParseEndsFailedWhenMarkingParsingFails(t *testing.T) {
	repo, files, id := queuedParseJob(job.StatusQueued)
	w := NewParserWorker(&failingStatusRepo{fakeRepo: repo, failOn: job.StatusParsing}, files)

	if err := w.ProcessParseDemo(context.Background(), id); err == nil {
		t.Fatal("ProcessParseDemo = nil, want the store error")
	}
	if got := repo.jobs[id]; got.Status != job.StatusFailed || got.FailureReason == "" {
		t.Fatalf("status = %s %q, want failed with a reason", got.Status, got.FailureReason)
	}
}

func TestScanEndsFailedWhenMarkingScanningFails(t *testing.T) {
	repo, files, id := queuedParseJob(job.StatusQueued)
	w := NewParserWorker(&failingStatusRepo{fakeRepo: repo, failOn: job.StatusScanning}, files)

	if err := w.ProcessScanRoster(context.Background(), id); err == nil {
		t.Fatal("ProcessScanRoster = nil, want the store error")
	}
	if got := repo.jobs[id].Status; got != job.StatusFailed {
		t.Fatalf("status = %s, want failed", got)
	}
}

func TestParseEndsFailedWhenTheJobCannotBeRead(t *testing.T) {
	repo, files, id := queuedParseJob(job.StatusQueued)
	w := NewParserWorker(&failingMetaRepo{fakeRepo: repo}, files)

	if err := w.ProcessParseDemo(context.Background(), id); err == nil {
		t.Fatal("ProcessParseDemo = nil, want the store error")
	}
	if got := repo.jobs[id].Status; got != job.StatusFailed {
		t.Fatalf("status = %s, want failed", got)
	}
}

func TestParseEndsFailedWhenSavingThePlanFails(t *testing.T) {
	demo := loadRealDemo(t)
	repo, files, id := queuedParseJob(job.StatusQueued)
	repo.jobs[id].TargetSteamID = realDemoTargetSteamID(t, demo)
	files.files["demos/test.dem"] = demo
	w := NewParserWorker(&failingPlanRepo{fakeRepo: repo}, files)

	if err := w.ProcessParseDemo(context.Background(), id); err == nil {
		t.Fatal("ProcessParseDemo = nil, want the store error")
	}
	if got := repo.jobs[id].Status; got != job.StatusFailed {
		t.Fatalf("status = %s, want failed", got)
	}
}

func TestAParseFailureTheStoreRefusesIsReportedAsFailed(t *testing.T) {
	inner := store.NewMemoryJobRepository()
	j := &job.Job{ID: uuid.New(), Status: job.StatusQueued, DemoPath: "demos/missing.dem", Rules: rules.Default()}
	if err := inner.Create(context.Background(), j); err != nil {
		t.Fatal(err)
	}
	repo := terminalstate.NewJobs(&brokenJobStore{JobRepository: inner}, 0)
	w := NewParserWorker(repo, newFakeStorage())

	if err := w.ProcessParseDemo(context.Background(), j.ID); err == nil {
		t.Fatal("ProcessParseDemo = nil, want the parse error")
	}
	got, err := repo.Get(context.Background(), j.ID)
	if err != nil || got.Status != job.StatusFailed {
		t.Fatalf("reported status = %s (%v), want failed", got.Status, err)
	}
}

func renderVariantTaskFor(t *testing.T, id uuid.UUID) []byte {
	t.Helper()
	task, err := tasks.NewRenderVariantTask(id, editor.DefaultPreset().Name, "", 0, nil, renderplan.EditRequest{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return task.Payload()
}

func renderStateIn(t *testing.T, files *fakeStorage, terminal *terminalstate.Files, id uuid.UUID, variant string) renderplan.RenderVariantState {
	t.Helper()
	rc, err := terminal.Open(files, mustRenderVariantStatusKey(t, id, variant))
	if err != nil {
		t.Fatalf("render state for %s: %v", variant, err)
	}
	defer rc.Close()
	var state renderplan.RenderVariantState
	if err := json.NewDecoder(rc).Decode(&state); err != nil {
		t.Fatal(err)
	}
	return state
}

func TestRenderEndsFailedWhenTheJobCannotBeLoaded(t *testing.T) {
	files := newFakeStorage()
	repo, id := parsedRecordJob(files)
	w := NewRenderWorker(&failingRecordGetRepo{fakeRepo: repo, err: errStoreDown}, files, RenderWorkerConfig{WorkDir: t.TempDir()})
	task := asynq.NewTask(tasks.TypeRenderVariant, renderVariantTaskFor(t, id))

	if err := w.HandleRenderVariant(context.Background(), task); !errors.Is(err, errStoreDown) {
		t.Fatalf("HandleRenderVariant = %v, want the store error", err)
	}
	if state := renderStateIn(t, files, nil, id, editor.DefaultPreset().Name); state.Status != renderplan.RenderVariantStatusFailed || state.Error == "" {
		t.Fatalf("render state = %q %q, want failed with a message", state.Status, state.Error)
	}
}

func TestARenderFailureTheDiskRefusesIsReportedAsFailed(t *testing.T) {
	base := newFakeStorage()
	repo, id := parsedRecordJob(base)
	variant := editor.DefaultPreset().Name
	files := &failNPutStorage{fakeStorage: base, key: mustRenderVariantStatusKey(t, id, variant), err: errStoreDown, remaining: 1000}
	terminal := terminalstate.NewFiles(0)
	w := NewRenderWorker(&failingRecordGetRepo{fakeRepo: repo, err: errStoreDown}, files, RenderWorkerConfig{WorkDir: t.TempDir()})
	w.UseTerminalFiles(terminal)

	_ = w.HandleRenderVariant(context.Background(), asynq.NewTask(tasks.TypeRenderVariant, renderVariantTaskFor(t, id)))

	if state := renderStateIn(t, base, terminal, id, variant); state.Status != renderplan.RenderVariantStatusFailed {
		t.Fatalf("reported render state = %q, want failed", state.Status)
	}
}

func TestARecapCaptureWithoutARenderQueueEndsTheRenderFailed(t *testing.T) {
	files := newFakeStorage()
	repo, id := parsedRecordJob(files)
	w := newRecordWorkerForTest(repo, files, t)

	w.chainRecapRender(id, "")

	if state := renderStateIn(t, files, nil, id, editor.PresetGameplayPOV60); state.Status != renderplan.RenderVariantStatusFailed || state.Error == "" {
		t.Fatalf("recap render state = %q %q, want failed with a message", state.Status, state.Error)
	}
}

func TestARecapChainThatCannotPublishQueuedEndsTheRenderFailed(t *testing.T) {
	base := newFakeStorage()
	repo, id := parsedRecordJob(base)
	files := &failOncePutStorage{fakeStorage: base, key: mustRenderVariantStatusKey(t, id, editor.PresetGameplayPOV60), err: errStoreDown, armed: true}
	w := NewRecordWorker(repo, files, RecordWorkerConfig{WorkDir: t.TempDir()})
	enq := &fakeEnqueuer{}
	w.UseEnqueuer(enq)

	w.chainRecapRender(id, "")

	if len(enq.tasks) != 0 {
		t.Fatalf("enqueued %d tasks, want none", len(enq.tasks))
	}
	if state := renderStateIn(t, base, nil, id, editor.PresetGameplayPOV60); state.Status != renderplan.RenderVariantStatusFailed {
		t.Fatalf("recap render state = %q, want failed", state.Status)
	}
}
