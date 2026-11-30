package workers

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tasks"
	"github.com/rechedev9/cliphub/internal/terminalstate"
)

func (w *RecordWorker) UseTerminalFiles(files *terminalstate.Files) {
	w.terminal = files
}

func (w *RenderWorker) UseTerminalFiles(files *terminalstate.Files) {
	w.terminal = files
}

func readRenderState(store storage.Storage, terminal *terminalstate.Files, id uuid.UUID, variant string) (*renderplan.RenderVariantState, bool, error) {
	key, err := renderplan.RenderVariantStateKey(id, variant)
	if err != nil {
		return nil, false, err
	}
	rc, err := terminal.Open(store, key)
	if err != nil {
		if storage.IsNotExist(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	defer rc.Close()
	var state renderplan.RenderVariantState
	if err := json.NewDecoder(rc).Decode(&state); err != nil {
		return nil, false, err
	}
	return &state, true, nil
}

func writeRenderState(store storage.Storage, terminal *terminalstate.Files, state renderplan.RenderVariantState) error {
	key, err := renderplan.RenderVariantStateKey(state.JobID, state.Variant)
	if err != nil {
		return err
	}
	b, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	return terminal.Put(store, key, b)
}

func (w *RenderWorker) readRenderVariantState(id uuid.UUID, variant string) (*renderplan.RenderVariantState, bool, error) {
	return readRenderState(w.storage, w.terminal, id, variant)
}

func (w *RenderWorker) writeRenderVariantState(state renderplan.RenderVariantState) error {
	return writeRenderState(w.storage, w.terminal, state)
}

func (w *RenderWorker) failRenderWithoutJob(id uuid.UUID, variant string, edit renderplan.EditRequest, err error) error {
	recordStageFailure(id, obs.StageWorker, tasks.TypeRenderVariant, errorClass(tasks.TypeRenderVariant, err), err)
	logWorkerError(id, tasks.TypeRenderVariant, err)
	if errors.Is(err, job.ErrNotFound) {
		return err
	}
	loadout, loadoutErr := renderplan.LoadoutForVariant(variant)
	if loadoutErr != nil {
		return errors.Join(err, loadoutErr)
	}
	previous, _, _ := w.readRenderVariantState(id, variant)
	state, stateErr := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID:    id,
		Loadout:  loadout,
		Status:   renderplan.RenderVariantStatusFailed,
		Error:    renderplan.RenderVariantFailureMessage(editor.Result{}, err),
		Previous: previous,
	})
	if stateErr != nil {
		return errors.Join(err, stateErr)
	}
	state.KeepPublishedArtifacts(previous)
	if writeErr := w.writeOwnedRenderState(state, renderplan.NormalizeEditRequest(edit).FullDemo); writeErr != nil {
		return fmt.Errorf("%w; write failed render state: %v", err, writeErr)
	}
	return err
}

func (w *RecordWorker) readRenderVariantState(id uuid.UUID, variant string) (*renderplan.RenderVariantState, bool, error) {
	return readRenderState(w.storage, w.terminal, id, variant)
}

func (w *RecordWorker) writeQueuedRenderState(id uuid.UUID, variant string, fullDemo ...*recapplan.Snapshot) error {
	return w.writeVariantState(id, variant, renderplan.RenderVariantStatusQueued, "", fullDemo...)
}

func (w *RecordWorker) writeFailedRenderState(id uuid.UUID, variant, message string) error {
	return w.writeVariantState(id, variant, renderplan.RenderVariantStatusFailed, message)
}

func (w *RecordWorker) writeVariantState(id uuid.UUID, variant, status, message string, fullDemo ...*recapplan.Snapshot) error {
	loadout, err := renderplan.LoadoutForVariant(variant)
	if err != nil {
		return err
	}
	previous, _, err := w.readRenderVariantState(id, variant)
	if err != nil {
		return fmt.Errorf("read previous render state: %w", err)
	}
	state, err := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID:    id,
		Loadout:  loadout,
		Status:   status,
		Error:    message,
		Previous: previous,
	})
	if err != nil {
		return err
	}
	if len(fullDemo) != 0 {
		state.FullDemo = fullDemo[0]
	}
	return writeRenderState(w.storage, w.terminal, state)
}

func (w *RecordWorker) chainRecapRender(id uuid.UUID, demoSource string) {
	queued, err := w.enqueueRecapRender(id, demoSource)
	if err != nil && !errors.Is(err, asynq.ErrDuplicateTask) {
		w.failRecapRender(id, queued, err)
		return
	}
	logWorkerTransition(id, tasks.TypeRenderVariant, job.StatusRecorded)
}

func (w *RecordWorker) enqueueRecapRender(id uuid.UUID, demoSource string) (bool, error) {
	if w.enqueuer == nil {
		return false, errors.New("render queue is not configured")
	}
	if strings.TrimSpace(demoSource) == "" {
		demoSource = loadFullDemoSource(w.storage, id)
	}
	edit := renderplan.RecapEditRequestWithSource(demoSource)
	task, err := tasks.NewRenderVariantTask(id, editor.PresetGameplayPOV60, "", 0, nil, edit, nil)
	if err != nil {
		return false, fmt.Errorf("build recap render task: %w", err)
	}
	queued := false
	_, err = w.enqueuer.EnqueueWithTransition(task, func(decision error) error {
		switch {
		case decision == nil:
			if err := w.writeQueuedRenderState(id, editor.PresetGameplayPOV60); err != nil {
				return err
			}
			queued = true
			return nil
		case errors.Is(decision, asynq.ErrDuplicateTask):
			return nil
		default:
			return w.writeFailedRenderState(id, editor.PresetGameplayPOV60, fmt.Sprintf("enqueue render: %v", decision))
		}
	}, asynq.Unique(chainedRenderUniqueTTL))
	return queued, err
}

func (w *RecordWorker) failRecapRender(id uuid.UUID, queued bool, err error) {
	logWorkerError(id, "enqueue recap render", err)
	recordStageFailure(id, obs.StageWorker, tasks.TypeRenderVariant, errorClass(tasks.TypeRenderVariant, err), err)
	if queued {
		return
	}
	if writeErr := w.writeFailedRenderState(id, editor.PresetGameplayPOV60, fmt.Sprintf("enqueue render: %v", err)); writeErr != nil {
		logWorkerError(id, "mark recap render failed", writeErr)
	}
}
