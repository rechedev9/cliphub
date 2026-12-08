package telemetry

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestOpenStoreRejectsUnexpectedPageSize(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "telemetry.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	if _, err := db.Exec("PRAGMA page_size=8192; VACUUM; CREATE TABLE marker (id INTEGER)"); err != nil {
		t.Fatalf("set page size: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close database: %v", err)
	}
	if _, err := OpenStore(path); err == nil || !strings.Contains(err.Error(), "expected 4096") {
		t.Fatalf("OpenStore error = %v, want page-size rejection", err)
	}
}

func TestOpenStorePurgesLegacyFreeTextSchema(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "telemetry.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatalf("open legacy database: %v", err)
	}
	legacySchema := `
CREATE TABLE telemetry_events (
 id TEXT PRIMARY KEY, received_at INTEGER NOT NULL, occurred_at INTEGER NOT NULL,
 kind TEXT NOT NULL, support_code TEXT NOT NULL, session_id TEXT NOT NULL,
 release TEXT NOT NULL, component TEXT NOT NULL, name TEXT NOT NULL,
 stage TEXT NOT NULL, class TEXT NOT NULL, summary TEXT NOT NULL,
 fingerprint TEXT NOT NULL, os TEXT NOT NULL, arch TEXT NOT NULL,
 outcome TEXT NOT NULL, duration_ms INTEGER NOT NULL
);
INSERT INTO telemetry_events VALUES (
 'legacy', 1, 1, 'error', 'CH-AAAA-BBBB-CCCC-DDDD-EEEE', 'session',
 '1.0.0', 'renderer', 'route.error', 'renderer', 'exception',
 'C:/Users/Luis/secret.dem token=abc', 'content-derived', 'win32', 'x64', '', 0
);`
	if _, err := db.Exec(legacySchema); err != nil {
		t.Fatalf("seed legacy database: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close legacy database: %v", err)
	}
	store, err := OpenStore(path)
	if err != nil {
		t.Fatalf("OpenStore legacy migration: %v", err)
	}
	defer store.Close()
	var count, version int
	if err := store.db.QueryRow("SELECT COUNT(*) FROM telemetry_events").Scan(&count); err != nil {
		t.Fatalf("count migrated events: %v", err)
	}
	if err := store.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		t.Fatalf("read migrated version: %v", err)
	}
	var tableSQL string
	if err := store.db.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name='telemetry_events'").Scan(&tableSQL); err != nil {
		t.Fatalf("read migrated schema: %v", err)
	}
	if count != 0 || version != 3 || !strings.Contains(tableSQL, "CHECK (summary = '')") {
		t.Fatalf("legacy migration = count:%d version:%d schema:%s", count, version, tableSQL)
	}
}

func TestStoreInsertQuerySummaryAndRetention(t *testing.T) {
	t.Parallel()
	store, err := OpenStore(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	events := []Event{
		testEvent(now, KindError, "error-1"),
		testEvent(now.Add(time.Second), KindSpan, "span-1"),
		testEvent(now.Add(2*time.Second), KindSpan, "span-2"),
	}
	events[1].DurationMS = 100
	events[1].Class = ""
	events[1].Outcome = "ok"
	events[2].DurationMS = 300
	events[2].Class = ""
	events[2].Outcome = "ok"
	inserted, err := store.Insert(context.Background(), events, now, nil)
	if err != nil {
		t.Fatalf("Insert: %v", err)
	}
	if inserted != 3 {
		t.Fatalf("inserted = %d, want 3", inserted)
	}
	inserted, err = store.Insert(context.Background(), events, now, nil)
	if err != nil {
		t.Fatalf("duplicate Insert: %v", err)
	}
	if inserted != 0 {
		t.Fatalf("duplicate inserted = %d, want 0", inserted)
	}
	got, err := store.Incidents(context.Background(), IncidentQuery{
		SupportCode: "CH-ABCD-1234-5678-90AB-CDEF",
		Since:       now.Add(-time.Hour),
		Limit:       20,
	})
	if err != nil {
		t.Fatalf("Incidents: %v", err)
	}
	if len(got) != 3 || got[0].ID != events[2].ID {
		t.Fatalf("Incidents = %#v", got)
	}
	summary, err := store.Summary(context.Background(), now.Add(-time.Hour), now.Add(time.Hour))
	if err != nil {
		t.Fatalf("Summary: %v", err)
	}
	if summary.Storage.Events != 3 || summary.Storage.DatabaseBytes <= 0 || summary.Storage.MaxDatabaseBytes != 128<<20 {
		t.Fatalf("storage usage = %#v", summary.Storage)
	}
	if len(summary.Errors) != 1 || summary.Errors[0].Count != 1 {
		t.Fatalf("error groups = %#v", summary.Errors)
	}
	if len(summary.Spans) != 1 {
		t.Fatalf("span groups = %#v", summary.Spans)
	}
	span := summary.Spans[0]
	if span.Count != 2 || span.AverageMS != 200 || span.P95MS != 300 || span.MaximumMS != 300 {
		t.Fatalf("span group = %#v", span)
	}
	deleted, err := store.DeleteBefore(context.Background(), now.Add(time.Millisecond))
	if err != nil {
		t.Fatalf("DeleteBefore: %v", err)
	}
	if deleted != 3 {
		t.Fatalf("deleted = %d, want 3", deleted)
	}
}

func TestCancelledSummaryReleasesSingleConnection(t *testing.T) {
	t.Parallel()
	store, err := OpenStore(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := store.Summary(ctx, time.Now().Add(-time.Hour), time.Now()); err == nil {
		t.Fatal("Summary with cancelled context succeeded")
	}
	event := testEvent(time.Now(), KindError, "error-1")
	if inserted, err := store.Insert(context.Background(), []Event{event}, time.Now(), nil); err != nil || inserted != 1 {
		t.Fatalf("Insert after cancelled Summary = %d, %v", inserted, err)
	}
}

func TestRetentionFreelistReopensHighWaterAdmission(t *testing.T) {
	t.Parallel()
	store, err := OpenStore(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	events := make([]Event, 2_000)
	for index := range events {
		events[index] = testEvent(now, KindError, "error-1")
		events[index].ID = uuid.NewString()
		events[index].Fingerprint = strings.Repeat("a", 64)
	}
	if _, err := store.Insert(context.Background(), events, now, nil); err != nil {
		t.Fatalf("bulk Insert: %v", err)
	}
	var pagesBefore, freeBefore int64
	if err := store.db.QueryRow("PRAGMA page_count").Scan(&pagesBefore); err != nil {
		t.Fatalf("page_count: %v", err)
	}
	if err := store.db.QueryRow("PRAGMA freelist_count").Scan(&freeBefore); err != nil {
		t.Fatalf("freelist_count: %v", err)
	}
	store.highWaterPages = pagesBefore - freeBefore
	if !storagePagesAtHighWater(pagesBefore, freeBefore, store.highWaterPages) {
		t.Fatal("fixture did not reach its injected high-water")
	}
	if _, err := store.DeleteBefore(context.Background(), now.Add(time.Second)); err != nil {
		t.Fatalf("DeleteBefore: %v", err)
	}
	var pagesAfter, freeAfter int64
	if err := store.db.QueryRow("PRAGMA page_count").Scan(&pagesAfter); err != nil {
		t.Fatalf("page_count after delete: %v", err)
	}
	if err := store.db.QueryRow("PRAGMA freelist_count").Scan(&freeAfter); err != nil {
		t.Fatalf("freelist_count after delete: %v", err)
	}
	if freeAfter <= freeBefore || storagePagesAtHighWater(pagesAfter, freeAfter, store.highWaterPages) {
		t.Fatalf("retention did not reopen capacity: before=%d/%d after=%d/%d", pagesBefore, freeBefore, pagesAfter, freeAfter)
	}
	event := testEvent(now, KindError, "error-1")
	event.ID = uuid.NewString()
	if inserted, err := store.Insert(context.Background(), []Event{event}, now, nil); err != nil || inserted != 1 {
		t.Fatalf("Insert after retention = %d, %v", inserted, err)
	}
}

func testEvent(occurredAt time.Time, kind, seed string) Event {
	ids := map[string]string{
		"error-1": "b838ff59-f6a1-49fc-b11d-7478550238d1",
		"span-1":  "d2d95675-16a6-4490-8145-c62e8eb26520",
		"span-2":  "d34a517d-27fa-4428-87b2-4b28bb3e456b",
	}
	return Event{
		SchemaVersion: SchemaVersion,
		ID:            ids[seed],
		OccurredAt:    occurredAt,
		Kind:          kind,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     "a20a070d-c99f-4744-a613-5759d6ecc74c",
		Release:       "2.4.35",
		Component:     "electron",
		Name:          "desktop.boot_failed",
		Stage:         "boot",
		Class:         "boot_failed",
		OS:            "win32",
		Arch:          "x64",
	}
}

func TestVersionOneMigrationPreservesErrorsAndPersistsDiagnostics(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "telemetry.db")
	store, err := OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	old := testEvent(now, KindError, "error-1")
	if _, err := store.Insert(context.Background(), []Event{old}, now, nil); err != nil {
		t.Fatal(err)
	}
	// Recreate the deployed v1 schema around an existing label-only event.
	if _, err := store.db.Exec("DROP INDEX IF EXISTS telemetry_events_job_time; ALTER TABLE telemetry_events DROP COLUMN diagnostic_message; ALTER TABLE telemetry_events DROP COLUMN job_id; PRAGMA user_version=1"); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	store, err = OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	query := IncidentQuery{SupportCode: old.SupportCode, Since: now.Add(-time.Hour), Limit: 20}
	got, err := store.Incidents(context.Background(), query)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].ID != old.ID || got[0].Message != "" || got[0].JobID != "" {
		t.Fatalf("old event lost: %#v", got)
	}
	next := testEvent(now.Add(time.Second), KindError, "span-1")
	next.Message = "encoder failed opening C:\\Users\\Zach\\private.dem: token=secret"
	next.JobID = uuid.NewString()
	if _, err := store.Insert(context.Background(), []Event{next}, now, nil); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	store, err = OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	got, err = store.Incidents(context.Background(), query)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Message != diagnosticMessage(next.Message) || got[0].JobID != next.JobID || got[1].ID != old.ID {
		t.Fatalf("diagnostics did not survive restart: %#v", got)
	}
	if strings.Contains(got[0].Message, "Zach") || strings.Contains(got[0].Message, "secret") {
		t.Fatal("unfiltered diagnostic persisted")
	}
}

func TestVersionTwoMigrationPreservesEventsAndAllowsFunnel(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "telemetry.db")
	db, err := sql.Open("sqlite", databasePath)
	if err != nil {
		t.Fatal(err)
	}
	v2Schema := `
CREATE TABLE telemetry_events (
    id TEXT PRIMARY KEY,
    received_at INTEGER NOT NULL,
    occurred_at INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('error', 'span')),
    support_code TEXT NOT NULL,
    session_id TEXT NOT NULL,
    release TEXT NOT NULL,
    component TEXT NOT NULL,
    name TEXT NOT NULL,
    stage TEXT NOT NULL,
    class TEXT NOT NULL,
    summary TEXT NOT NULL CHECK (summary = ''),
    diagnostic_message TEXT NOT NULL DEFAULT '' CHECK (length(CAST(diagnostic_message AS BLOB)) <= 2048),
    job_id TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL,
    os TEXT NOT NULL,
    arch TEXT NOT NULL,
    outcome TEXT NOT NULL,
    duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0)
);
PRAGMA user_version=2;`
	if _, err := db.Exec(v2Schema); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := OpenStore(databasePath)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	now := time.Date(2026, 8, 29, 12, 0, 0, 0, time.UTC)
	ev := Event{
		SchemaVersion: SchemaVersion,
		ID:            uuid.NewString(),
		OccurredAt:    now,
		Kind:          KindFunnel,
		SupportCode:   "CH-ABCD-1234-5678-90AB-CDEF",
		SessionID:     uuid.NewString(),
		Release:       "2.4.35",
		Component:     "orchestrator",
		Name:          "funnel.demo_imported",
		Stage:         "funnel",
		Fingerprint:   strings.Repeat("b", 64),
		OS:            "win32",
		Arch:          "x64",
		Outcome:       "ok",
	}
	inserted, err := store.Insert(context.Background(), []Event{ev}, now, nil)
	if err != nil || inserted != 1 {
		t.Fatalf("Insert funnel after v2 migration = %d, %v", inserted, err)
	}
}

func TestStoreFunnelWeeklyAggregation(t *testing.T) {
	t.Parallel()
	store, err := OpenStore(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()
	week1Wed := time.Date(2026, 8, 19, 10, 0, 0, 0, time.UTC)
	week2Thu := time.Date(2026, 8, 27, 15, 0, 0, 0, time.UTC)
	userA := "CH-AAAA-1111-2222-3333-4444"
	userB := "CH-BBBB-1111-2222-3333-4444"
	sess1 := uuid.NewString()
	sess2 := uuid.NewString()
	sess3 := uuid.NewString()
	funnelEvent := func(at time.Time, user, sess, name, outcome string) Event {
		return Event{
			SchemaVersion: SchemaVersion,
			ID:            uuid.NewString(),
			OccurredAt:    at,
			Kind:          KindFunnel,
			SupportCode:   user,
			SessionID:     sess,
			Release:       "2.4.35",
			Component:     "orchestrator",
			Name:          name,
			Stage:         "funnel",
			Fingerprint:   strings.Repeat("c", 64),
			OS:            "win32",
			Arch:          "x64",
			Outcome:       outcome,
		}
	}
	events := []Event{
		funnelEvent(week1Wed, userA, sess1, "funnel.demo_imported", "ok"),
		funnelEvent(week2Thu, userA, sess2, "funnel.demo_imported", "ok"),
		funnelEvent(week2Thu.Add(time.Minute), userA, sess2, "funnel.demo_imported", "ok"),
		funnelEvent(week2Thu.Add(2*time.Minute), userB, sess3, "funnel.demo_imported", "ok"),
		funnelEvent(week2Thu.Add(3*time.Minute), userB, sess3, "funnel.capture_completed", "error"),
	}
	if _, err := store.Insert(context.Background(), events, week2Thu, nil); err != nil {
		t.Fatalf("Insert: %v", err)
	}
	report, err := store.Funnel(context.Background(), time.Date(2026, 8, 17, 0, 0, 0, 0, time.UTC), week2Thu.Add(time.Hour), 2)
	if err != nil {
		t.Fatalf("Funnel: %v", err)
	}
	if len(report.Weeks) != 2 {
		t.Fatalf("weeks = %d, want 2: %+v", len(report.Weeks), report.Weeks)
	}
	if report.Weeks[0].WeekStart != "2026-08-24" || report.Weeks[1].WeekStart != "2026-08-17" {
		t.Fatalf("week starts = %+v", report.Weeks)
	}
	if len(report.Weeks[0].Steps) != 2 {
		t.Fatalf("week 2 steps = %+v", report.Weeks[0].Steps)
	}
	imp := report.Weeks[0].Steps[1]
	if imp.Name != "funnel.demo_imported" || imp.Events != 3 || imp.UniqueUsers != 2 || imp.UniqueSessions != 2 {
		t.Fatalf("week 2 demo_imported = %+v", imp)
	}
}
