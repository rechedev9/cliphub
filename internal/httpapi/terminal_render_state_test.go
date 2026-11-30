package httpapi

import (
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/terminalstate"
)

func TestARenderStateTheDiskRefusesIsStillReported(t *testing.T) {
	local, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	id := uuid.New()
	variant := editor.DefaultPreset().Name
	key, err := renderplan.RenderVariantStateKey(id, variant)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHandlers(store.NewMemoryJobRepository(), &failingPutStorage{Local: local, failKey: key}, nil, WithTerminalFiles(terminalstate.NewFiles(0)))
	loadout, err := renderplan.LoadoutForVariant(variant)
	if err != nil {
		t.Fatal(err)
	}
	failed, err := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID: id, Loadout: loadout, Status: renderplan.RenderVariantStatusFailed, Error: "write failed: disk full",
	})
	if err != nil {
		t.Fatal(err)
	}

	if err := h.writeRenderVariantState(failed); err != nil {
		t.Fatalf("writeRenderVariantState = %v, want nil once kept in memory", err)
	}
	got, found, err := h.readRenderVariantState(id, variant)
	if err != nil || !found || got.Status != renderplan.RenderVariantStatusFailed {
		t.Fatalf("readRenderVariantState = %+v found=%v err=%v, want the failed state", got, found, err)
	}
}
