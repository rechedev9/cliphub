package httpapi

import (
	"net/http"
	"slices"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

func applyCaptureOverrides(hudMode string, edit renderplan.EditRequest) (string, bool) {
	if edit.CaptureHUD != "" {
		hudMode = edit.CaptureHUD
	}
	if edit.NativeHUD {
		hudMode = "gameplay"
	}
	return hudMode, edit.MatchRecap
}

func (h *Handlers) requireRecapPlan(w http.ResponseWriter, j job.Job) bool {
	if rejectMultiPOVFullDemo(w, j) {
		return false
	}
	plan, found, err := recapplan.Load(h.storage, j.ID)
	if err != nil {
		internalError(w, "load recap plan", err)
		return false
	}
	if !found {
		writeError(w, http.StatusConflict, "recap plan not ready")
		return false
	}
	if len(plan.Segments) == 0 {
		writeError(w, http.StatusConflict, "recap plan has no rounds")
		return false
	}
	return true
}

// validatePlaySelection checks the plays a capture records and its pre-roll, which recuts the plays of one player only.
func (h *Handlers) validatePlaySelection(w http.ResponseWriter, j job.Job, ids []string, edit renderplan.EditRequest) bool {
	if err := renderplan.ValidatePreRoll(edit.PreRollSeconds); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return false
	}
	if edit.PreRollSeconds != 0 && j.IsMultiPOV() {
		writeCodedError(w, http.StatusBadRequest, multiPOVSelectionCode, "the pre-roll is for a video of one player")
		return false
	}
	if edit.SeparateShorts && j.KillPlan != nil && len(parser.PreRollIDs(*j.KillPlan, edit.PreRollSeconds, ids)) < len(ids) {
		writeError(w, http.StatusBadRequest, "pre_roll_seconds merges selected plays; use 3 for separate Shorts")
		return false
	}
	return h.validateSegmentSelection(w, j, ids, edit.DeathReel)
}

// sameCapture reports whether two intents would enqueue the same record task. Music and post-capture
// edit choices never change the capture, so a re-drive that differs only there is the queue's duplicate.
func sameCapture(a, b renderplan.GenerateIntent) bool {
	// A click must be able to record, so it never joins a queued task that may not.
	if a.NoCapture != b.NoCapture {
		return false
	}
	// Admission deduplicates the complete approved intent. A music-only change
	// may reuse capture later, but it must not silently adopt an older render.
	if a.Edit.FullDemo != nil || b.Edit.FullDemo != nil {
		return a.Edit.FullDemo != nil && b.Edit.FullDemo != nil && a.Edit.FullDemo.Document.PlanHash == b.Edit.FullDemo.Document.PlanHash && a.Variant == b.Variant
	}
	ca, okA := captureRequestFor(a)
	cb, okB := captureRequestFor(b)
	return okA && okB && ca.hudMode == cb.hudMode && ca.useRecapPlan == cb.useRecapPlan && ca.useDeathPlan == cb.useDeathPlan &&
		ca.portraitSafeKillfeed == cb.portraitSafeKillfeed && ca.capture120FPS == cb.capture120FPS && ca.victimReplay == cb.victimReplay && ca.preRollSeconds == cb.preRollSeconds &&
		slices.Equal(ca.segmentIDs, cb.segmentIDs)
}

type captureRequest struct {
	hudMode              string
	segmentIDs           []string
	portraitSafeKillfeed bool
	useRecapPlan         bool
	useDeathPlan         bool
	capture120FPS        bool
	victimReplay         bool
	preRollSeconds       int
}

// captureRequestFor derives the capture-time choices of an intent the same way
// StartGenerate does when it builds the record task.
func captureRequestFor(intent renderplan.GenerateIntent) (captureRequest, bool) {
	preset, ok := editor.PresetByName(intent.Variant)
	if !ok {
		return captureRequest{}, false
	}
	hudMode, useRecapPlan := applyCaptureOverrides(preset.HUDMode, intent.Edit)
	segmentIDs := intent.SegmentIDs
	if useRecapPlan || len(segmentIDs) == 0 {
		segmentIDs = nil
	}
	return captureRequest{
		hudMode:              hudMode,
		segmentIDs:           segmentIDs,
		portraitSafeKillfeed: capturePortraitSafeKillfeed(preset.KillfeedSource, intent.Edit),
		useRecapPlan:         useRecapPlan,
		useDeathPlan:         !useRecapPlan && intent.Edit.DeathReel,
		capture120FPS:        intent.Edit.Capture120FPS,
		victimReplay:         intent.Edit.VictimReplay && !useRecapPlan,
		preRollSeconds:       intent.Edit.PreRollSeconds,
	}, true
}

// capturePortraitSafeKillfeed brings CS2's notices into the 9:16 crop, unless the editor draws a centered
// killfeed and the native ones must stay outside it; a 16:9 video made from a Short keeps the Short's framing.
func capturePortraitSafeKillfeed(killfeedSource bool, edit renderplan.EditRequest) bool {
	return edit.PortraitSafeKillfeed || killfeedSource && edit.Format == renderplan.FormatShort9x16 && !edit.CenteredKillfeed
}
