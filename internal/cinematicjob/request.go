package cinematicjob

import (
	"errors"
	"fmt"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

type Request struct {
	Plan    cinematic.Plan     `json:"plan"`
	Pasadas []cinematic.Pasada `json:"pasadas"`
	Music   string             `json:"music,omitempty"`
	Preview *Stretch           `json:"preview,omitempty"`
}

const MaxPreviewSeconds = 15

type Stretch struct {
	FirstFrame int `json:"first_frame"`
	EndFrame   int `json:"end_frame"`
}

func (s Stretch) Valid(plan cinematic.Plan) bool {
	return s.FirstFrame >= 0 && s.EndFrame > s.FirstFrame && s.EndFrame <= plan.TotalFrames && s.EndFrame-s.FirstFrame <= MaxPreviewSeconds*plan.OutputFPS
}

func (r Request) Validate() error {
	if len(r.Pasadas) == 0 || r.Pasadas[0].Kind != cinematic.PasadaPOV || r.Plan.TotalFrames < 1 || r.Plan.OutputFPS < 1 {
		return errors.New("a Cinemática needs a plan and its POV pasada")
	}
	if (r.Music == "") != (r.Plan.Music == nil) {
		return errors.New("the music file and the plan's music must come together")
	}
	if r.Preview != nil && !r.Preview.Valid(r.Plan) {
		return fmt.Errorf("a preview covers up to %d s of the plan", MaxPreviewSeconds)
	}
	for _, pasada := range r.Pasadas {
		if err := pasada.Validate(); err != nil {
			return err
		}
	}
	return nil
}
