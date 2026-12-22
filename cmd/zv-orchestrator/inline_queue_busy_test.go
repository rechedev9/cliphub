package main

import (
	"context"
	"slices"
	"testing"

	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/tasks"
)

func TestInlineQueueReportsRunningAndWaitingWork(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	block := func(context.Context, *asynq.Task) error {
		started <- struct{}{}
		<-release
		return nil
	}
	done := func(context.Context, *asynq.Task) error { return nil }
	q := newInlineQueue(map[string]taskHandler{tasks.TypeRecordDemo: block, tasks.TypeRenderVariant: done}, 1)
	ctx, cancel := context.WithCancel(context.Background())
	q.Start(ctx)
	t.Cleanup(func() {
		cancel()
		if err := q.Shutdown(context.Background()); err != nil {
			t.Errorf("Shutdown: %v", err)
		}
	})
	if got := q.Busy(); len(got) != 0 {
		t.Fatalf("idle queue is busy: %v", got)
	}

	for _, taskType := range []string{tasks.TypeRecordDemo, tasks.TypeRenderVariant} {
		if _, err := q.Enqueue(asynq.NewTask(taskType, nil)); err != nil {
			t.Fatalf("Enqueue(%s): %v", taskType, err)
		}
	}
	<-started

	if got, want := q.Busy(), []string{"capture", "render"}; !slices.Equal(got, want) {
		t.Errorf("Busy = %v, want %v", got, want)
	}
	close(release)
}
