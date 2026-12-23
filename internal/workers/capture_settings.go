package workers

import (
	"log"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/recording"
)

func restoreAfterFailedCapture(cs2Path string, jobID uuid.UUID, task string) {
	if err := recording.RestoreCaptureSettings(cs2Path); err != nil {
		log.Printf("worker job=%s task=%s restore the CS2 settings: %v", jobID, task, err)
	}
}
