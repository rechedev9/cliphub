package httpapi

import (
	"testing"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

func TestSameCaptureIgnoresHookModeAndVariants(t *testing.T) {
	base := renderplan.GenerateIntent{
		Variant:    editor.PresetViral60Clean,
		SegmentIDs: []string{"seg-001", "seg-002"},
		Edit:       renderplan.NormalizeEditRequest(renderplan.EditRequest{HookMode: renderplan.HookModeNone}),
	}
	bestKill := base
	bestKill.Edit = renderplan.NormalizeEditRequest(renderplan.EditRequest{HookMode: renderplan.HookModeBestKill})
	if !sameCapture(base, bestKill) {
		t.Fatal("sameCapture returned false when only hook mode differed")
	}
	variants := base
	variants.Edit = renderplan.NormalizeEditRequest(renderplan.EditRequest{
		HookVariants: []string{renderplan.HookModeNone, renderplan.HookModeBestKill, renderplan.HookModeText},
	})
	if !sameCapture(base, variants) {
		t.Fatal("sameCapture returned false when only hook_variants differed")
	}
}
