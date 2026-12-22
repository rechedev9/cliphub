package cinematicjob

import (
	"errors"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

type Request struct {
	Plan    cinematic.Plan     `json:"plan"`
	Pasadas []cinematic.Pasada `json:"pasadas"`
	Music   string             `json:"music,omitempty"`
}

func (r Request) Validate() error {
	if len(r.Pasadas) == 0 || r.Pasadas[0].Kind != cinematic.PasadaPOV || r.Plan.TotalFrames < 1 || r.Plan.OutputFPS < 1 {
		return errors.New("a Cinemática needs a plan and its POV pasada")
	}
	if (r.Music == "") != (r.Plan.Music == nil) {
		return errors.New("the music file and the plan's music must come together")
	}
	for _, pasada := range r.Pasadas {
		if err := pasada.Validate(); err != nil {
			return err
		}
	}
	return nil
}
