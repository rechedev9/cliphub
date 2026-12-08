package main

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	tasktypes "github.com/rechedev9/cliphub/internal/tasks"
)

func TestInlineQueueDeduplicatesTacticalTaskPerJob(t *testing.T) {
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	var runs atomic.Int32
	queue := startTestInlineQueue(t, map[string]taskHandler{
		tasktypes.TypeAnalyzeTactical: func(context.Context, *asynq.Task) error {
			runs.Add(1)
			select {
			case started <- struct{}{}:
			default:
			}
			<-release
			return nil
		},
	}, 1)

	id := uuid.New()
	first, err := tasktypes.NewAnalyzeTacticalTask(id, 8)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := queue.EnqueueWithTransition(first, func(error) error { return nil }, asynq.Unique(time.Hour)); err != nil {
		t.Fatalf("first enqueue: %v", err)
	}
	<-started

	second, err := tasktypes.NewAnalyzeTacticalTask(id, 16)
	if err != nil {
		t.Fatal(err)
	}
	_, err = queue.EnqueueWithTransition(second, func(error) error { return nil }, asynq.Unique(time.Hour))
	if !errors.Is(err, asynq.ErrDuplicateTask) {
		t.Fatalf("second enqueue err = %v, want ErrDuplicateTask", err)
	}
	close(release)
	if runs.Load() != 1 {
		t.Fatalf("runs = %d, want 1", runs.Load())
	}
}
