package terminalstate

import (
	"context"
	"time"

	"github.com/rechedev9/cliphub/internal/obs"
)

const writeAttempts = 3

func retry(ctx context.Context, backoff time.Duration, write func() error) error {
	var err error
	for attempt := 0; attempt < writeAttempts; attempt++ {
		if attempt > 0 && backoff > 0 {
			select {
			case <-ctx.Done():
				return err
			case <-time.After(backoff * time.Duration(attempt)):
			}
		}
		if err = write(); err == nil {
			return nil
		}
	}
	return err
}

func recordKeptInMemory(jobID, class string, err error) {
	rec := obs.Default()
	if rec == nil {
		return
	}
	_ = rec.RecordError(obs.Event{
		JobID:   jobID,
		Stage:   obs.StageWorker,
		Task:    "terminal_state",
		Class:   class,
		Message: err.Error(),
	})
}
