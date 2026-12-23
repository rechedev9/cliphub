package reconcile

import (
	"errors"
	"fmt"

	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/storage"
)

func sweepInterruptedCinematics(files storage.Storage, jobs []job.Job) (int, error) {
	var errs []error
	swept := 0
	for _, j := range jobs {
		failed, err := cinematicjob.FailActive(files, j.ID, "Studio closed while the Cinemática was in progress; start it again")
		if err != nil {
			errs = append(errs, fmt.Errorf("job %s: %w", j.ID, err))
		}
		if failed {
			swept++
		}
	}
	return swept, errors.Join(errs...)
}
