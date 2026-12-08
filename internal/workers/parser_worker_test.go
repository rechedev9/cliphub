package workers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"
	demoinfocs "github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tactical"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
	"github.com/rechedev9/cliphub/internal/tasks"
)

// in-memory fakes -------------------------------------------------------

type fakeRepo struct {
	jobs           map[uuid.UUID]*job.Job
	lastStatusSeen job.Status
}

func newFakeRepo() *fakeRepo { return &fakeRepo{jobs: map[uuid.UUID]*job.Job{}} }

// newFakeJobRepo seeds a fakeRepo with the given jobs, for tests that only
// need to exercise ProcessParseDemo/ProcessScanRoster against a fixed job.
func newFakeJobRepo(jobs ...job.Job) *fakeRepo {
	f := newFakeRepo()
	for i := range jobs {
		j := jobs[i]
		f.jobs[j.ID] = &j
	}
	return f
}

// only returns the single job seeded into the repo, for tests that seed
// exactly one.
func (f *fakeRepo) only() job.Job {
	for _, j := range f.jobs {
		return *j
	}
	return job.Job{}
}

// lastStatus returns the most recent status passed to UpdateStatus.
func (f *fakeRepo) lastStatus() job.Status { return f.lastStatusSeen }
func (f *fakeRepo) Get(_ context.Context, id uuid.UUID) (job.Job, error) {
	j, ok := f.jobs[id]
	if !ok {
		return job.Job{}, job.ErrNotFound
	}
	return *j, nil
}

// GetMeta mirrors the production lean read: it returns the job without its kill
// plan, so a test fails if the parser or compose worker ever relies on KillPlan
// from the metadata path.
func (f *fakeRepo) GetMeta(_ context.Context, id uuid.UUID) (job.Job, error) {
	j, ok := f.jobs[id]
	if !ok {
		return job.Job{}, job.ErrNotFound
	}
	meta := *j
	meta.KillPlan = nil
	return meta, nil
}
func (f *fakeRepo) UpdateStatus(_ context.Context, id uuid.UUID, s job.Status, reason string) error {
	f.lastStatusSeen = s
	j := f.jobs[id]
	if j == nil {
		return job.ErrNotFound
	}
	j.Status = s
	j.FailureReason = reason
	j.FailureCode = obs.ClassOf(reason)
	return nil
}
func (f *fakeRepo) SetKillPlan(_ context.Context, id uuid.UUID, p killplan.Plan) error {
	f.jobs[id].KillPlan = &p
	return nil
}

type fakeStorage struct{ files map[string][]byte }

func newFakeStorage() *fakeStorage { return &fakeStorage{files: map[string][]byte{}} }
func (f *fakeStorage) Put(key string, r io.Reader) error {
	b, _ := io.ReadAll(r)
	f.files[key] = b
	return nil
}
func (f *fakeStorage) Open(key string) (io.ReadCloser, error) {
	b, ok := f.files[key]
	if !ok {
		return nil, os.ErrNotExist
	}
	return io.NopCloser(bytes.NewReader(b)), nil
}
func (f *fakeStorage) Exists(key string) (bool, error) {
	_, ok := f.files[key]
	return ok, nil
}
func (f *fakeStorage) Delete(key string) error {
	delete(f.files, key)
	return nil
}

// real demo helper ------------------------------------------------------

func loadRealDemo(t *testing.T) []byte {
	t.Helper()
	path := os.Getenv("TEST_DEMO_PATH")
	if path == "" {
		path = filepath.Join("..", "..", "testdata", "lavked-vs-tnc-m2-nuke.dem")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Skipf("no test demo at %s: %v", path, err)
	}
	return b
}

func realDemoTargetSteamID(t *testing.T, demo []byte) string {
	t.Helper()
	if target := os.Getenv("TEST_DEMO_TARGET_STEAMID"); target != "" {
		return target
	}
	if os.Getenv("TEST_DEMO_PATH") == "" {
		return "76561198148986856" // maaryy in the default fixture
	}
	p := demoinfocs.NewParser(bytes.NewReader(demo))
	defer p.Close()
	result, err := parser.RosterScan(p)
	if err != nil {
		t.Fatalf("scan TEST_DEMO_PATH roster for target: %v", err)
	}
	for _, player := range result.Players {
		if player.Kills > 0 {
			return player.SteamID64
		}
	}
	t.Fatal("TEST_DEMO_PATH roster has no player with a kill; set TEST_DEMO_TARGET_STEAMID explicitly")
	return ""
}

func TestParserWorkerRunsAgainstRealDemo(t *testing.T) {
	demo := loadRealDemo(t)
	targetSteamID := realDemoTargetSteamID(t, demo)
	repo := newFakeRepo()
	store := newFakeStorage()

	id := uuid.New()
	repo.jobs[id] = &job.Job{
		ID:            id,
		Status:        job.StatusQueued,
		DemoPath:      "demos/test.dem",
		DemoSHA256:    "fake",
		TargetSteamID: targetSteamID,
		Rules:         rules.Default(),
	}
	_ = store.Put("demos/test.dem", bytes.NewReader(demo))

	w := NewParserWorker(repo, store)

	payload, _ := json.Marshal(tasks.ParseDemoPayload{JobID: id})
	if err := w.HandleParseDemo(context.Background(), asynq.NewTask(tasks.TypeParseDemo, payload)); err != nil {
		t.Fatalf("HandleParseDemo error = %v", err)
	}

	got := repo.jobs[id]
	if got.Status != job.StatusParsed {
		t.Errorf("Status = %v, want StatusParsed", got.Status)
	}
	if got.KillPlan == nil {
		t.Fatal("KillPlan = nil after successful parse")
	}
	if got.KillPlan.Stats.SegmentsCreated == 0 {
		t.Error("SegmentsCreated = 0, expected > 0 (parser regression)")
	}
	// The job skipped the roster scan; the Full Demo render fails without roster.json.
	var roster parser.RosterResult
	if err := json.Unmarshal(store.files[artifacts.RosterKey(id)], &roster); err != nil || len(roster.Players) == 0 {
		t.Fatalf("roster after a targeted parse: players=%d err=%v", len(roster.Players), err)
	}
	t.Logf("SegmentsCreated=%d TotalKillsTarget=%d KillsAfterFilters=%d",
		got.KillPlan.Stats.SegmentsCreated,
		got.KillPlan.Stats.TotalKillsTarget,
		got.KillPlan.Stats.KillsAfterFilters)
	facts, found, err := recapplan.LoadFacts(store, id)
	if err != nil || !found || facts.TargetSteamID64 != targetSteamID || len(facts.Rounds) == 0 {
		t.Fatalf("full demo facts missing or invalid: found=%v rounds=%d err=%v", found, len(facts.Rounds), err)
	}
	zeroKills := 0
	for _, round := range facts.Rounds {
		if len(round.Kills) == 0 {
			zeroKills++
		}
		t.Logf("FullDemo round=%d start=%d live=%d end=%d kills=%d evidence=%s", round.Number, round.StartTick, round.FreezeEndTick, round.RoundEndTick, len(round.Kills), round.Evidence)
	}
	t.Logf("FullDemo rounds=%d zero_kill_rounds=%d complete=%v crosshair_samples=%d warnings=%v", len(facts.Rounds), zeroKills, facts.Complete, len(facts.Crosshairs), facts.Warnings)
}

func TestParserWorkerScansRosterAgainstRealDemo(t *testing.T) {
	demo := loadRealDemo(t)
	repo := newFakeRepo()
	store := newFakeStorage()

	id := uuid.New()
	repo.jobs[id] = &job.Job{
		ID:         id,
		Status:     job.StatusQueued,
		DemoPath:   "demos/test.dem",
		DemoSHA256: "fake",
		Rules:      rules.Default(),
	}
	_ = store.Put("demos/test.dem", bytes.NewReader(demo))

	w := NewParserWorker(repo, store)
	payload, _ := json.Marshal(tasks.ScanRosterPayload{JobID: id})
	if err := w.HandleScanRoster(context.Background(), asynq.NewTask(tasks.TypeScanRoster, payload)); err != nil {
		t.Fatalf("HandleScanRoster error = %v", err)
	}

	if got := repo.jobs[id].Status; got != job.StatusScanned {
		t.Errorf("Status = %v, want StatusScanned", got)
	}
	raw, ok := store.files[artifacts.RosterKey(id)]
	if !ok {
		t.Fatal("roster artifact missing after scan")
	}
	var doc struct {
		Players []parser.PlayerStat `json:"players"`
		Match   parser.MatchInfo    `json:"match"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Players) == 0 {
		t.Fatal("roster has no players, expected > 0 (regression)")
	}
	if doc.Match.Map == "" {
		t.Error("roster artifact match.map is empty, want the demo header's map name")
	}
	if doc.Match.Rounds <= 0 {
		t.Errorf("roster artifact match.rounds = %d, want > 0", doc.Match.Rounds)
	}
}

func TestParserWorkerMarksJobFailedOnUnknownTarget(t *testing.T) {
	demo := loadRealDemo(t)
	repo := newFakeRepo()
	store := newFakeStorage()

	id := uuid.New()
	repo.jobs[id] = &job.Job{
		ID:            id,
		Status:        job.StatusQueued,
		DemoPath:      "demos/test.dem",
		TargetSteamID: "1", // not in demo
		Rules:         rules.Default(),
	}
	_ = store.Put("demos/test.dem", bytes.NewReader(demo))

	w := NewParserWorker(repo, store)
	payload, _ := json.Marshal(tasks.ParseDemoPayload{JobID: id})
	// A missing target stays missing on a retry, so the first of two attempts ends the job.
	err := w.HandleParseDemo(tasks.WithTaskAttempt(context.Background(), 0, 1), asynq.NewTask(tasks.TypeParseDemo, payload))
	if !errors.Is(err, asynq.SkipRetry) {
		t.Fatalf("HandleParseDemo error = %v, want it to wrap asynq.SkipRetry", err)
	}

	got := repo.jobs[id]
	if got.Status != job.StatusFailed {
		t.Errorf("Status = %v, want StatusFailed", got.Status)
	}
	if got.FailureReason == "" {
		t.Errorf("FailureReason empty, want a message")
	}
}

func TestProcessScanRoster_BadDemoMarksFailed(t *testing.T) {
	repo := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusQueued, DemoPath: "demos/missing.dem"})
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatalf("storage: %v", err)
	}
	w := NewParserWorker(repo, store)

	got := w.ProcessScanRoster(context.Background(), repo.only().ID)
	if got == nil {
		t.Fatalf("got nil error, want failure opening missing demo")
	}
	if repo.lastStatus() != job.StatusFailed {
		t.Errorf("got status %v, want %v", repo.lastStatus(), job.StatusFailed)
	}
}

// A demo the parser cannot read fails the same way on a retry, so the first
// attempt already ends the job; a missing file may still appear and keeps its retry.
func TestProcessScanRosterEndsUnreadableDemoOnFirstAttempt(t *testing.T) {
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatalf("storage: %v", err)
	}
	garbage := append([]byte("PBDEMS2\x00"), bytes.Repeat([]byte{0x01}, 4096)...)
	if err := store.Put("demos/garbage.dem", bytes.NewReader(garbage)); err != nil {
		t.Fatalf("Put error = %v", err)
	}
	firstOfTwo := tasks.WithTaskAttempt(context.Background(), 0, 1)

	unreadable := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusQueued, DemoPath: "demos/garbage.dem"})
	err = NewParserWorker(unreadable, store).ProcessScanRoster(firstOfTwo, unreadable.only().ID)
	if !errors.Is(err, asynq.SkipRetry) {
		t.Fatalf("unreadable demo error = %v, want it to wrap asynq.SkipRetry", err)
	}
	if unreadable.lastStatus() != job.StatusFailed {
		t.Fatalf("unreadable demo status = %v, want %v", unreadable.lastStatus(), job.StatusFailed)
	}

	if err := store.Put("demos/empty.dem", bytes.NewReader(nil)); err != nil {
		t.Fatalf("Put error = %v", err)
	}
	empty := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusQueued, DemoPath: "demos/empty.dem"})
	err = NewParserWorker(empty, store).ProcessScanRoster(firstOfTwo, empty.only().ID)
	if !errors.Is(err, asynq.SkipRetry) || obs.ClassOf(err.Error()) != obs.ClassTruncatedDemo {
		t.Fatalf("empty demo error = %v, want a %s failure that wraps asynq.SkipRetry", err, obs.ClassTruncatedDemo)
	}

	missing := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusQueued, DemoPath: "demos/missing.dem"})
	err = NewParserWorker(missing, store).ProcessScanRoster(firstOfTwo, missing.only().ID)
	if err == nil || errors.Is(err, asynq.SkipRetry) {
		t.Fatalf("missing demo error = %v, want a retryable error", err)
	}
	if missing.lastStatus() == job.StatusFailed {
		t.Fatal("missing demo was marked failed before its last attempt")
	}
}

func TestAParseThatRanOutOfTimeIsRecordedAsATimeout(t *testing.T) {
	repo := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusScanning})
	cause := fmt.Errorf("scan roster: parsing demo: %w", context.DeadlineExceeded)

	err := NewParserWorker(repo, newFakeStorage()).recordParserFailure(context.Background(), repo.only().ID, tasks.TypeScanRoster, cause)

	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error = %v, want it to keep context.DeadlineExceeded", err)
	}
	if got := repo.only().FailureCode; got != obs.ClassParseTimeout {
		t.Fatalf("failure code = %q (reason %q), want %q", got, repo.only().FailureReason, obs.ClassParseTimeout)
	}
}

func TestAFirstAttemptThatRanOutOfTimeIsNotYetAParseTimeout(t *testing.T) {
	repo := newFakeJobRepo(job.Job{ID: uuid.New(), Status: job.StatusScanning})
	cause := fmt.Errorf("scan roster: parsing demo: %w", context.DeadlineExceeded)
	firstOfTwo := tasks.WithTaskAttempt(context.Background(), 0, 1)

	err := NewParserWorker(repo, newFakeStorage()).recordParserFailure(firstOfTwo, repo.only().ID, tasks.TypeScanRoster, cause)

	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error = %v, want it to keep context.DeadlineExceeded for the retry", err)
	}
	if class := obs.ClassOf(err.Error()); class == obs.ClassParseTimeout {
		t.Fatalf("first attempt error = %v, classed %q before the second attempt ran", err, class)
	}
	if repo.lastStatus() == job.StatusFailed {
		t.Fatal("the job failed before its second attempt")
	}

	lastOfTwo := tasks.WithTaskAttempt(context.Background(), 1, 1)
	err = NewParserWorker(repo, newFakeStorage()).recordParserFailure(lastOfTwo, repo.only().ID, tasks.TypeScanRoster, cause)
	if class := obs.ClassOf(err.Error()); class != obs.ClassParseTimeout {
		t.Fatalf("second attempt error = %v classed %q, want %q", err, class, obs.ClassParseTimeout)
	}
}

func TestOpenDemoUsesLocalFileDirectly(t *testing.T) {
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatalf("storage: %v", err)
	}
	const key = "demos/direct.dem"
	want := []byte("demo bytes")
	if err := store.Put(key, bytes.NewReader(want)); err != nil {
		t.Fatalf("Put error = %v", err)
	}
	wantPath, err := store.ResolvePath(key)
	if err != nil {
		t.Fatalf("ResolvePath error = %v", err)
	}

	demo, cleanup, err := NewParserWorker(nil, store).openDemo(key)
	if err != nil {
		t.Fatalf("openDemo error = %v", err)
	}
	if got, want := demo.Name(), wantPath; got != want {
		cleanup()
		t.Fatalf("demo path = %q, want original storage path %q", got, want)
	}
	got, err := io.ReadAll(demo)
	if err != nil {
		cleanup()
		t.Fatalf("ReadAll error = %v", err)
	}
	cleanup()
	if !bytes.Equal(got, want) {
		t.Fatalf("demo content = %q, want %q", got, want)
	}
	if _, err := os.Stat(wantPath); err != nil {
		t.Fatalf("source file after cleanup: %v", err)
	}
}

func TestOpenDemoCopiesGenericReaderToTemporaryFile(t *testing.T) {
	store := newFakeStorage()
	const key = "demos/copied.dem"
	want := []byte("demo bytes")
	store.files[key] = want

	demo, cleanup, err := NewParserWorker(nil, store).openDemo(key)
	if err != nil {
		t.Fatalf("openDemo error = %v", err)
	}
	tempPath := demo.Name()
	got, err := io.ReadAll(demo)
	if err != nil {
		cleanup()
		t.Fatalf("ReadAll error = %v", err)
	}
	cleanup()
	if !bytes.Equal(got, want) {
		t.Fatalf("demo content = %q, want %q", got, want)
	}
	if _, err := os.Stat(tempPath); !os.IsNotExist(err) {
		t.Fatalf("temporary demo after cleanup error = %v, want not exist", err)
	}
}

func TestParserWorkerWritesMomentsArtifact(t *testing.T) {
	repo := newFakeRepo()
	store := newFakeStorage()
	w := NewParserWorker(repo, store)
	id := uuid.New()
	plan := minimalKillPlan()

	key, err := w.writeMoments(id, plan)
	if err != nil {
		t.Fatalf("writeMoments error = %v", err)
	}
	if key != moments.ArtifactKey(id) {
		t.Fatalf("moments key = %q, want %q", key, moments.ArtifactKey(id))
	}
	var doc moments.Document
	if err := json.Unmarshal(store.files[key], &doc); err != nil {
		t.Fatal(err)
	}
	if got, want := doc.JobID, id; got != want {
		t.Fatalf("JobID = %s, want %s", got, want)
	}
	if len(doc.Moments) != 1 {
		t.Fatalf("moments len = %d, want 1", len(doc.Moments))
	}
}

func TestParserWorkerEnqueuesTacticalAnalysis(t *testing.T) {
	store := newFakeStorage()
	enq := &fakeEnqueuer{}
	w := NewParserWorker(newFakeRepo(), store)
	w.UseEnqueuer(enq)
	id := uuid.New()

	w.enqueueTactical(id)

	if len(enq.tasks) != 1 || enq.tasks[0].Type() != tasks.TypeAnalyzeTactical {
		t.Fatalf("enqueued = %+v, want one %s task", enq.tasks, tasks.TypeAnalyzeTactical)
	}
	var payload tasks.AnalyzeTacticalPayload
	if err := json.Unmarshal(enq.tasks[0].Payload(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.JobID != id || payload.SampleHZ != tactical.DefaultSampleHZ {
		t.Fatalf("payload = %+v, want job %s sample_hz %.1f", payload, id, float64(tactical.DefaultSampleHZ))
	}
	var st artifacts.TacticalStatus
	if err := json.Unmarshal(store.files[artifacts.TacticalStatusKey(id)], &st); err != nil {
		t.Fatalf("status missing: %v", err)
	}
	if st.State != artifacts.TacticalStateQueued {
		t.Fatalf("state = %q, want %q", st.State, artifacts.TacticalStateQueued)
	}
}

func TestParserWorkerTacticalEnqueueIsBestEffortAndDeduplicated(t *testing.T) {
	id := uuid.New()
	store := newFakeStorage()
	existing := artifacts.TacticalStatus{
		State:         artifacts.TacticalStateRunning,
		SchemaVersion: tacticalplan.SchemaVersion,
		SampleHZ:      tactical.DefaultSampleHZ,
	}
	if err := putJSONToStorage(store, artifacts.TacticalStatusKey(id), existing); err != nil {
		t.Fatal(err)
	}
	w := NewParserWorker(newFakeRepo(), store)
	w.UseEnqueuer(&fakeEnqueuer{err: asynq.ErrDuplicateTask})
	w.enqueueTactical(id)

	var st artifacts.TacticalStatus
	if err := json.Unmarshal(store.files[artifacts.TacticalStatusKey(id)], &st); err != nil {
		t.Fatal(err)
	}
	if st.State != artifacts.TacticalStateRunning {
		t.Fatalf("state overwritten on duplicate = %q, want %q", st.State, artifacts.TacticalStateRunning)
	}

	w.UseEnqueuer(&fakeEnqueuer{err: errors.New("queue full")})
	w.enqueueTactical(id)

	readyStore := newFakeStorage()
	_ = putJSONToStorage(readyStore, artifacts.TacticalStatusKey(id), artifacts.TacticalStatus{
		State:         artifacts.TacticalStateReady,
		SchemaVersion: tacticalplan.SchemaVersion,
		SampleHZ:      tactical.DefaultSampleHZ,
	})
	_ = readyStore.Put(artifacts.TacticalIndexKey(id), bytes.NewReader([]byte("{}")))
	_ = readyStore.Put(artifacts.TacticalPositionsKey(id), bytes.NewReader([]byte("pos")))
	enq := &fakeEnqueuer{}
	wReady := NewParserWorker(newFakeRepo(), readyStore)
	wReady.UseEnqueuer(enq)
	wReady.enqueueTactical(id)
	if len(enq.tasks) != 0 {
		t.Fatalf("enqueued = %d when tactical already ready, want 0", len(enq.tasks))
	}
}

func TestParserWorkerParseDemoEnqueuesTacticalAnalysis(t *testing.T) {
	demo := loadRealDemo(t)
	targetSteamID := realDemoTargetSteamID(t, demo)
	repo := newFakeRepo()
	store := newFakeStorage()
	id := uuid.New()
	repo.jobs[id] = &job.Job{
		ID:            id,
		Status:        job.StatusQueued,
		DemoPath:      "demos/test.dem",
		DemoSHA256:    "fake",
		TargetSteamID: targetSteamID,
		Rules:         rules.Default(),
	}
	_ = store.Put("demos/test.dem", bytes.NewReader(demo))

	enq := &fakeEnqueuer{}
	w := NewParserWorker(repo, store)
	w.UseEnqueuer(enq)

	if err := w.ProcessParseDemo(context.Background(), id); err != nil {
		t.Fatalf("ProcessParseDemo error = %v", err)
	}
	if repo.jobs[id].Status != job.StatusParsed {
		t.Fatalf("Status = %v, want StatusParsed", repo.jobs[id].Status)
	}
	if len(enq.tasks) != 1 || enq.tasks[0].Type() != tasks.TypeAnalyzeTactical {
		t.Fatalf("enqueued = %+v, want one %s task", enq.tasks, tasks.TypeAnalyzeTactical)
	}
}
