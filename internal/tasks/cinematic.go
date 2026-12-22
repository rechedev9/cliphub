package tasks

import (
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/cinematicjob"
)

const TypeCinematic = "cinematic:generate"

type CinematicPayload struct {
	JobID   uuid.UUID            `json:"job_id"`
	RunID   uuid.UUID            `json:"run_id"`
	Request cinematicjob.Request `json:"request"`
}

func NewCinematicTask(p CinematicPayload) (*asynq.Task, error) {
	if p.JobID == uuid.Nil || p.RunID == uuid.Nil {
		return nil, errors.New("a Cinemática task needs a job and a run")
	}
	if err := p.Request.Validate(); err != nil {
		return nil, err
	}
	payload, err := json.Marshal(p)
	if err != nil {
		return nil, err
	}
	return asynq.NewTask(TypeCinematic, payload), nil
}
