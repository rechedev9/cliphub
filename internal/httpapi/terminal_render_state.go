package httpapi

import (
	"fmt"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/terminalstate"
)

func WithTerminalFiles(files *terminalstate.Files) Option {
	return func(h *Handlers) {
		h.terminal = files
	}
}

func (h *Handlers) readRenderVariantState(id uuid.UUID, variant string) (*renderplan.RenderVariantState, bool, error) {
	state, found, err := terminalstate.ReadRenderState(h.storage, h.terminal, id, variant)
	if err != nil || !found {
		return nil, false, err
	}
	if state.JobID != id || state.Variant != variant {
		return nil, false, fmt.Errorf("render state identity does not match request")
	}
	return state, true, nil
}

func (h *Handlers) writeRenderVariantState(state renderplan.RenderVariantState) error {
	if err := terminalstate.WriteRenderState(h.storage, h.terminal, state); err != nil {
		return err
	}
	h.publishEvent(events.TopicVideos, string(state.Status), state.JobID.String())
	h.publishEvent(events.TopicJobs, "render_"+string(state.Status), state.JobID.String())
	return nil
}
