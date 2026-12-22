package workers

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/storage"
)

type localCaptureAttempt struct {
	outDir string
	result recording.RecordingResult
}

func buildRecorderArgs(
	killPlanPath, demoPath string,
	cfg RecordWorkerConfig,
	recordPlan *killplan.Plan,
	portraitSafeKillfeed bool,
	expectedStream recording.StreamConfig,
	replayOnly []string,
	fullDemoPath, captureEncoder string,
) []string {
	args := []string{
		"--killplan", killPlanPath,
		"--demo", demoPath,
		"--hlae", cfg.HLAEPath,
		"--cs2", cfg.CS2Path,
		"--hud", cfg.HUDMode,
		"--timeout", captureTimeout(cfg.Timeout, recordPlan),
	}
	if portraitSafeKillfeed {
		args = append(args, "--portrait-safe-killfeed")
	}
	if expectedStream.FPS > 0 && expectedStream.FPS != recording.DefaultStreamConfig().FPS {
		args = append(args, "--fps", fmt.Sprint(expectedStream.FPS))
	}
	if expectedStream.VictimReplay {
		args = append(args, "--victim-replay")
	}
	if len(replayOnly) > 0 {
		args = append(args, "--replay-only", strings.Join(replayOnly, ","))
	}
	if fullDemoPath != "" {
		args = append(args, "--full-demo-plan", fullDemoPath)
	}
	if captureEncoder != "" {
		args = append(args, "--encoder", captureEncoder)
	}
	if cfg.FFmpegPath != "" {
		args = append(args, "--ffmpeg", cfg.FFmpegPath)
	}
	return args
}

func isCapturePictureInvalid(runErr error, result recording.RecordingResult) bool {
	if strings.Contains(result.Error, recording.PictureInvalidPrefix) {
		return true
	}
	return runErr != nil && strings.Contains(runErr.Error(), recording.PictureInvalidPrefix)
}

func invalidPictureSegmentIDs(runErr error, result recording.RecordingResult, plan *killplan.Plan) []string {
	inPlan := make(map[string]bool, len(plan.Segments))
	for _, s := range plan.Segments {
		inPlan[s.ID] = true
	}
	var out []string
	seen := make(map[string]bool)
	for _, id := range result.InvalidSegmentIDs {
		if inPlan[id] && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	if len(out) > 0 {
		return out
	}
	text := result.Error
	if runErr != nil {
		text += "\n" + runErr.Error()
	}
	for _, s := range plan.Segments {
		if strings.Contains(text, s.ID) && !seen[s.ID] {
			seen[s.ID] = true
			out = append(out, s.ID)
		}
	}
	if len(out) > 0 {
		return out
	}
	return killPlanSegmentIDs(plan)
}

func extractValidLocalCaptureAttempt(
	ctx context.Context,
	sourcePlan *killplan.Plan,
	fullDemo *recapplan.Document,
	demoPath string,
	expectedStream recording.StreamConfig,
	replayOnly []string,
	attemptOutDir string,
	result recording.RecordingResult,
	invalidIDs []string,
) (*localCaptureAttempt, []string) {
	if result.CaptureMode != recording.CaptureModeReal || !result.CaptureVerified {
		return nil, nil
	}
	invalidSet := make(map[string]bool, len(invalidIDs))
	for _, id := range invalidIDs {
		invalidSet[id] = true
	}
	var validIDs []string
	for _, seg := range result.Plan.Segments {
		if !invalidSet[seg.ID] {
			validIDs = append(validIDs, seg.ID)
		}
	}
	if len(validIDs) == 0 {
		return nil, nil
	}
	validPlan, err := filterKillPlanSegments(sourcePlan, validIDs)
	if err != nil {
		return nil, nil
	}
	validExpected, err := recording.NewPlanFromKillPlan(*validPlan, demoPath, attemptOutDir, expectedStream, fullDemo)
	if err != nil {
		return nil, nil
	}
	var validReplayOnly []string
	validSet := make(map[string]bool, len(validIDs))
	for _, id := range validIDs {
		validSet[id] = true
	}
	for _, id := range replayOnly {
		if validSet[id] {
			validReplayOnly = append(validReplayOnly, id)
		}
	}
	if err := validExpected.MarkReplayOnly(validReplayOnly); err != nil {
		return nil, nil
	}

	validResult := result
	validResult.Error = ""
	validResult.InvalidSegmentIDs = nil
	validResult.Plan = validExpected
	validResult.Script = filepath.Join(attemptOutDir, "recording.js")

	keepClipIDs := make(map[string]bool, len(validIDs)*3)
	for _, seg := range validExpected.Segments {
		keepClipIDs[seg.ID] = true
		if seg.VictimReplay != nil {
			keepClipIDs[recording.VictimReplayID(seg.ID)] = true
		}
		if seg.SecondCamera != nil {
			keepClipIDs[seg.SecondCamera.ID] = true
		}
	}
	var filteredArtifacts []recording.RecordingArtifact
	for _, artifact := range result.Artifacts {
		if keepClipIDs[artifact.SegmentID] {
			filteredArtifacts = append(filteredArtifacts, artifact)
		}
	}
	validResult.Artifacts = filteredArtifacts

	if len(result.Warnings) > 0 {
		var keptWarnings []string
		for _, w := range result.Warnings {
			mentionsInvalid := false
			for _, badID := range invalidIDs {
				if strings.Contains(w, badID) {
					mentionsInvalid = true
					break
				}
			}
			if !mentionsInvalid {
				keptWarnings = append(keptWarnings, w)
			}
		}
		validResult.Warnings = keptWarnings
	}

	if fullDemo != nil && result.FullDemoEvidence != nil {
		ev := *result.FullDemoEvidence
		ev.CertifiedEnds = make(map[string]int, len(keepClipIDs))
		for id, end := range result.FullDemoEvidence.CertifiedEnds {
			if keepClipIDs[id] {
				ev.CertifiedEnds[id] = end
			}
		}
		validResult.FullDemoEvidence = &ev
	}

	fp, err := recording.CaptureInputFingerprint(validResult.Plan)
	if err != nil {
		return nil, nil
	}
	validResult.CaptureInputFingerprint = fp
	validResult.CaptureRevision = uuid.NewString()
	if fullDemo != nil {
		if err := validResult.DigestSegmentFiles(ctx); err != nil {
			return nil, nil
		}
	}
	if err := recording.ValidateRecordingAttempt(validExpected, attemptOutDir, validResult); err != nil {
		return nil, nil
	}
	return &localCaptureAttempt{outDir: attemptOutDir, result: validResult}, validIDs
}

func narrowScopeForPictureRecapture(scope *recordScope, validIDs, invalidIDs []string) {
	validSet := make(map[string]bool, len(validIDs))
	for _, id := range validIDs {
		validSet[id] = true
	}
	requestedSet := make(map[string]bool, len(scope.requested))
	for _, id := range scope.requested {
		requestedSet[id] = true
	}

	var nextMissing []string
	seenMissing := make(map[string]bool)
	for _, id := range scope.missing {
		if validSet[id] {
			continue
		}
		if !seenMissing[id] {
			seenMissing[id] = true
			nextMissing = append(nextMissing, id)
		}
	}
	for _, id := range invalidIDs {
		if requestedSet[id] && !validSet[id] && !seenMissing[id] {
			seenMissing[id] = true
			nextMissing = append(nextMissing, id)
		}
	}
	scope.missing = nextMissing

	if len(scope.reuse.replayOnly) > 0 {
		var nextReplay []string
		for _, id := range scope.reuse.replayOnly {
			if !validSet[id] {
				nextReplay = append(nextReplay, id)
			}
		}
		scope.reuse.replayOnly = nextReplay
	}
}

func mergeCapturedAttempts(
	prev recording.RecordingResult,
	hasPrev bool,
	validAttempt *localCaptureAttempt,
	finalAttempt recording.RecordingResult,
	sourcePlan *killplan.Plan,
) (recording.RecordingResult, error) {
	merged, err := mergeAttemptResults(prev, hasPrev, validAttempt, finalAttempt, sourcePlan)
	if err == nil {
		recording.RefreshAudioWarnings(&merged)
	}
	return merged, err
}

func mergeAttemptResults(
	prev recording.RecordingResult,
	hasPrev bool,
	validAttempt *localCaptureAttempt,
	finalAttempt recording.RecordingResult,
	sourcePlan *killplan.Plan,
) (recording.RecordingResult, error) {
	durable := finalAttempt
	if validAttempt != nil {
		base := validAttempt.result
		if hasPrev && recordingProfilesCompatible(prev, base) {
			var err error
			base, err = mergeRecordingResults(prev, base, sourcePlan)
			if err != nil {
				return recording.RecordingResult{}, err
			}
			base.CaptureRevision = validAttempt.result.CaptureRevision
		}
		merged, err := mergeRecordingResults(base, finalAttempt, sourcePlan)
		if err != nil {
			return recording.RecordingResult{}, err
		}
		merged.CaptureRevision = finalAttempt.CaptureRevision
		if len(validAttempt.result.Warnings) > 0 || len(finalAttempt.Warnings) > 0 {
			merged.Warnings = slices.Concat(validAttempt.result.Warnings, finalAttempt.Warnings)
		}
		return merged, nil
	}
	if hasPrev && recordingProfilesCompatible(prev, finalAttempt) {
		merged, err := mergeRecordingResults(prev, finalAttempt, sourcePlan)
		if err != nil {
			return recording.RecordingResult{}, err
		}
		merged.CaptureRevision = finalAttempt.CaptureRevision
		return merged, nil
	}
	return durable, nil
}

func extraClipUploadTargets(jobID uuid.UUID, attempt *localCaptureAttempt) ([]recording.UploadTarget, error) {
	if attempt == nil {
		return nil, nil
	}
	targets, err := recording.NewUploadTargets(recording.NewUploadTargetsOptions{
		JobID:  jobID,
		OutDir: attempt.outDir,
		Result: attempt.result,
	})
	if err != nil {
		return nil, err
	}
	var clips []recording.UploadTarget
	for _, target := range targets {
		if target.SegmentID != "" {
			clips = append(clips, target)
		}
	}
	return clips, nil
}

func uploadFullDemoExtraAttempt(store storage.Storage, id uuid.UUID, attempt *localCaptureAttempt) error {
	if attempt == nil {
		return nil
	}
	for i := range attempt.result.Artifacts {
		if isSegmentClip(attempt.result.Artifacts[i]) && attempt.result.Artifacts[i].CaptureRevision == "" {
			attempt.result.Artifacts[i].CaptureRevision = attempt.result.CaptureRevision
		}
	}
	targets, err := recording.NewUploadTargets(recording.NewUploadTargetsOptions{
		JobID:  id,
		OutDir: attempt.outDir,
		Result: attempt.result,
	})
	if err != nil {
		return err
	}
	for _, target := range targets[:len(targets)-1] {
		if exists, err := store.Exists(target.Key); err != nil {
			return err
		} else if exists {
			return fmt.Errorf("capture revision already exists: %s", target.Key)
		}
		if err := uploadFile(store, target.Key, target.Path); err != nil {
			return err
		}
		if target.SegmentID == "" {
			attempt.result.ScriptStorageKey = target.Key
			continue
		}
		for i := range attempt.result.Artifacts {
			if attempt.result.Artifacts[i].SegmentID == target.SegmentID && isSegmentClip(attempt.result.Artifacts[i]) {
				attempt.result.Artifacts[i].StorageKey = target.Key
			}
		}
	}
	return nil
}

func checkRunErrAndResult(runErr error, readErr error, result recording.RecordingResult) error {
	if runErr != nil {
		return runErr
	}
	if readErr != nil {
		return fmt.Errorf("read recording result: %w", readErr)
	}
	if result.Error != "" {
		return errors.New(result.Error)
	}
	return nil
}
