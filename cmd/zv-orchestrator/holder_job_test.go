package main

import (
	"errors"
	"testing"

	"github.com/rechedev9/cliphub/internal/obs"
)

func TestAFailedJoinToStudiosJobIsJournaled(t *testing.T) {
	rec, err := obs.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	recordHolderJobFailure(rec, errors.New("open Studio process 4100: access denied"))
	events, err := obs.ReadJournal(rec.JournalPath())
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].Class != obs.ClassHolderJobUnavailable || events[0].Stage != obs.StageWorker {
		t.Fatalf("journal = %+v, want one worker holder_job_unavailable event", events)
	}
}

func TestAJoinWithoutAnErrorJournalsNothing(t *testing.T) {
	rec, err := obs.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	recordHolderJobFailure(rec, nil)
	events, err := obs.ReadJournal(rec.JournalPath())
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 0 {
		t.Fatalf("journal = %+v, want empty", events)
	}
}
