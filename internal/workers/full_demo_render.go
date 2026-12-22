package workers

import (
	"context"
	"fmt"
	"path/filepath"
	"sort"
	"sync"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/captureretention"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/demooverlay"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/overlayassets"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/subtitles"
	"github.com/rechedev9/cliphub/internal/voicecomms"
)

func fullDemoExecutionArgs(path string) []string {
	// The editor CLI defaults to trimming kill clips 1.5 seconds after the
	// last kill. Full Demo timing belongs to the approved plan instead.
	// Full Demo is one chronological program even when the approved demo
	// contains only one round; the ordinary single-Short default is different.
	return []string{"--full-demo-execution", path, "--tail-trim=0", "--compile-segments"}
}

// fullDemoExecutionInput is the approved Full Demo a render plays, its stage folder and the subtitles it read.
type fullDemoExecutionInput struct {
	job       job.Job
	snapshot  recapplan.Snapshot
	dir       string
	ffmpeg    string
	subtitles *subtitles.Track
}

func (w *RenderWorker) materializeFullDemoExecution(ctx context.Context, in fullDemoExecutionInput) (string, error) {
	j, snapshot, dir, ffmpeg := in.job, in.snapshot, in.dir, in.ffmpeg
	execution := editor.FullDemoExecution{SchemaVersion: "1.0", Approved: snapshot, Assets: []editor.FullDemoLocalMedia{}, VoiceTracks: []editor.FullDemoLocalVoice{}}
	if snapshot.Document.Options.Overlays.HUDTheme != "" {
		telemetry, err := w.materializeFullDemoHUD(ctx, j, snapshot.Document, dir)
		if err != nil {
			return "", err
		}
		execution.HUDTelemetry = telemetry
	}
	if snapshot.Document.Options.Capture.ClipHubRadar {
		radar, err := w.materializeFullDemoRadar(ctx, fullDemoRadarInput{job: j, document: snapshot.Document, dir: dir})
		if err != nil {
			return "", err
		}
		execution.Radar = radar
	}
	for _, ref := range snapshot.Document.Options.AssetReferences() {
		id, err := uuid.Parse(ref.ID)
		if err != nil {
			return "", err
		}
		path := filepath.Join(dir, "asset-"+id.String()+".media")
		key := mediaassets.MediaKey(id)
		if snapshot.Document.Options.IsOverlayImage(ref) {
			key = overlayassets.MediaKey(id)
		}
		if err := materializeStorageFile(w.storage, key, path); err != nil {
			return "", err
		}
		execution.Assets = append(execution.Assets, editor.FullDemoLocalMedia{Ref: ref, Path: path})
	}
	if snapshot.Document.Options.Audio.Voice.Enabled && snapshot.Document.Voice.Availability == voicecomms.Available {
		var extraction voicecomms.StoredExtraction
		var err error
		if snapshot.Document.Voice.ExtractorVersion == voicecomms.TeamSpeakExtractorVersion {
			extraction, err = voicecomms.LoadStoredByIndex(ctx, w.storage, snapshot.Document.Voice.IndexRef, snapshot.Document.Voice.IndexHash, voicecomms.TeamSpeakExtractorVersion)
		} else {
			extraction, err = voicecomms.EnsureStored(ctx, w.storage, j.ID, j.DemoPath, snapshot.Document.Input.DemoSHA256, snapshot.Document.Input.TargetSteamID64, ffmpeg)
		}
		if err != nil {
			return "", err
		}
		if extraction.IndexHash != snapshot.Document.Voice.IndexHash {
			return "", fmt.Errorf("full_demo_plan_stale: voice extraction identity changed")
		}
		for i, track := range extraction.Result.Index.Tracks {
			path := filepath.Join(dir, fmt.Sprintf("voice-%02d.ogg", i))
			if err := materializeStorageFile(w.storage, track.Path, path); err != nil {
				return "", err
			}
			execution.VoiceTracks = append(execution.VoiceTracks, editor.FullDemoLocalVoice{SteamID64: track.SteamID64, StorageKey: track.Path, SHA256: extraction.TrackHashes[track.Path], Path: path})
		}
	}
	execution.Subtitles = in.subtitles
	execution.Previous = w.previousFullDemo(j, snapshot, dir)
	path := filepath.Join(dir, "full-demo-execution.json")
	return path, writeJSONFile(path, execution)
}

func (w *RenderWorker) verifyFullDemoCaptureContent(ctx context.Context, id uuid.UUID, result recording.RecordingResult) error {
	type item struct {
		key  string
		hash string
	}
	var items []item
	for _, artifact := range result.Artifacts {
		if !isSegmentClip(artifact) {
			continue
		}
		if len(artifact.ContentSHA256) != 64 {
			return recording.MarkNotReusable(fmt.Errorf("captured segment lacks a content digest"))
		}
		key, err := result.SegmentClipKey(id, artifact.SegmentID)
		if err != nil {
			return err
		}
		items = append(items, item{key, artifact.ContentSHA256})
	}
	if len(items) == 0 {
		return nil
	}
	jobs := 4
	if jobs > len(items) {
		jobs = len(items)
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var (
		wg       sync.WaitGroup
		once     sync.Once
		firstErr error
	)
	sem := make(chan struct{}, jobs)
	for i := range items {
		wg.Add(1)
		sem <- struct{}{}
		go func(it item) {
			defer wg.Done()
			defer func() { <-sem }()
			if err := mediaassets.VerifyContent(ctx, w.storage, it.key, it.hash, 8<<30); err != nil {
				once.Do(func() {
					firstErr = recording.MarkNotReusable(err)
					cancel()
				})
			}
		}(items[i])
	}
	wg.Wait()
	return firstErr
}

// releaseFullDemoCaptures frees the clips of the Full Demos outside the retention;
// rendered, whose render just finished, does not count as busy.
func (w *RenderWorker) releaseFullDemoCaptures(ctx context.Context, rendered uuid.UUID) {
	if w.cfg.KeepFullDemoCaptures {
		return
	}
	keep, err := captureretention.Load(w.storage)
	if err == nil {
		_, err = captureretention.Apply(captureretention.ApplyOptions{Store: w.storage, Keep: keep, Busy: func(id uuid.UUID) bool {
			if id == rendered {
				return false
			}
			j, err := w.repo.GetMeta(ctx, id)
			return err != nil || captureretention.InFlight(j.Status)
		}})
	}
	if err != nil {
		logWorkerError(rendered, "release full demo captures", err)
	}
}

func effectiveFullDemo(result recording.RecordingResult, snapshot recapplan.Snapshot) (recapplan.Document, error) {
	effective, err := recapplan.ApplyCertifiedEnds(snapshot, result.FullDemoEvidence.CertifiedEnds)
	if err != nil {
		return recapplan.Document{}, err
	}
	return recapplan.WithCameraEvidence(effective, result.UsableFullDemoCameras(effective))
}

func fullDemoRenderFingerprint(result recording.RecordingResult, variant string, snapshot recapplan.Snapshot) (string, error) {
	if err := recording.ValidateUploadResult(result); err != nil {
		return "", err
	}
	if result.FullDemoEvidence == nil {
		return "", fmt.Errorf("pov_contract_failed: missing Full Demo capture evidence")
	}
	effective, err := effectiveFullDemo(result, snapshot)
	if err != nil {
		return "", err
	}
	if err := result.ValidateFullDemoFrames(effective); err != nil {
		return "", recording.MarkNotReusable(err)
	}
	type input struct {
		SegmentID, ContentSHA256 string
		StartTick, EndTick       int
	}
	inputs := []input{}
	for _, artifact := range result.Artifacts {
		if !isSegmentClip(artifact) {
			continue
		}
		if len(artifact.ContentSHA256) != 64 {
			return "", fmt.Errorf("captured segment lacks content SHA-256")
		}
		for _, segment := range result.Plan.Segments {
			if segment.ID == artifact.SegmentID {
				inputs = append(inputs, input{segment.ID, artifact.ContentSHA256, segment.TickStart, result.FullDemoEvidence.CertifiedEnds[segment.ID]})
				break
			}
		}
	}
	cameras, err := fullDemoCameraInputs(result, effective)
	if err != nil {
		return "", err
	}
	for _, camera := range cameras {
		inputs = append(inputs, input(camera))
	}
	sort.Slice(inputs, func(i, j int) bool { return inputs[i].SegmentID < inputs[j].SegmentID })
	// Timing changes must invalidate rendered overlays without invalidating
	// the source captures or unaffected renders with the roster disabled.
	var introWindow *[2]float64
	if effective.Options.Overlays.Roster {
		introWindow = &[2]float64{demooverlay.IntroOverlayStart(), demooverlay.IntroOverlayEnd()}
	}
	policy := "full-demo-render-v1"
	if effective.Options.HasBumpers() {
		policy += "/bumper-transitions-v1"
	}
	if snapshot.Document.Options.Overlays.HUDTheme != "" {
		policy += "/" + customhud.Version
	}
	if effective.Options.Capture.ClipHubRadar {
		policy += "/radar-utility-v3"
	}
	if effective.Options.Overlays.Halftime || effective.Options.Overlays.Subscribe {
		policy += "/" + fullDemoStoryOverlayPolicy
	}
	if len(effective.Options.RoundTitles) > 0 {
		policy += "/round-titles-v1"
	}
	if effective.Hook != nil {
		policy += "/" + fullDemoHookPolicy
	}
	if effective.SecondCamera != nil {
		policy += "/" + fullDemoSecondCameraPolicy
	}
	return recapplan.HashValue(struct {
		Policy, Variant, EffectivePlanHash string
		Captures                           []input
		IntroWindow                        *[2]float64 `json:"intro_window,omitempty"`
	}{policy, variant, effective.PlanHash, inputs, introWindow})
}
