package editor

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/recording"
)

type shortPackOptions struct {
	OutputDir      string
	ResultPath     string
	PackPath       string
	FFprobePath    string
	CoversEnabled  bool
	SkipExisting   bool
	ValidateVideos bool
	RenderJobs     int
	Progress       *ProgressTracker
}

func renderShortPack(ctx context.Context, manifest *Manifest, result *Result, opts shortPackOptions) error {
	pack := shortPackRenderer{
		manifest: manifest,
		result:   result,
		opts:     opts,
	}
	if err := pack.render(ctx); err != nil {
		return pack.fail(err)
	}
	if err := pack.writeOutputs(); err != nil {
		return pack.fail(err)
	}
	return nil
}

type shortPackRenderer struct {
	manifest *Manifest
	result   *Result
	opts     shortPackOptions
	previous *Result
	encode   *encodeProgressState
	// timing records the per-short, per-stage intervals the render already
	// measures. It is evidence only: nothing about scheduling, the pool size or
	// when a render job slot is released depends on it.
	timing *shortPackTimingCollector
	shortMu []sync.Mutex
}

// normalizeRenderJobs resolves the configured concurrency: 0 means automatic.
func normalizeRenderJobs(jobs int) int {
	if jobs > 0 {
		return jobs
	}
	auto := runtime.NumCPU() / 2
	if auto < 1 {
		return 1
	}
	if auto > 4 {
		return 4
	}
	return auto
}

func (p *shortPackRenderer) render(ctx context.Context) error {
	if p.opts.SkipExisting {
		p.previous = readReusableResult(p.opts.ResultPath)
	}
	if p.opts.Progress != nil {
		p.opts.Progress.Set("Montando cortes y ritmo", progressPrepPercent)
		p.encode = newEncodeProgressState(buildEncodeProgressPlan(p.manifest.Shorts), p.opts.Progress, "Montando cortes y ritmo")
	}
	count := len(p.manifest.Shorts)
	p.shortMu = make([]sync.Mutex, count)
	p.timing = newShortPackTimingCollector(count)
	warnings := make([][]string, count)
	overlappedQC := make([][]string, count)
	encode := func(ctx context.Context, i int) error {
		p.timing.beginSlot(i)
		defer p.timing.finishSlot(i)
		return p.renderShort(ctx, i, &p.manifest.Shorts[i], &overlappedQC[i])
	}
	post := func(ctx context.Context, i int) error {
		return p.finishShort(ctx, i, &warnings[i], overlappedQC[i])
	}
	err := runShortPools(ctx, count, normalizeRenderJobs(p.opts.RenderJobs), encode, post)
	for i, w := range warnings {
		p.snapshotTiming(i)
		p.result.Warnings = append(p.result.Warnings, w...)
	}
	return err
}

func runShortPools(parent context.Context, count, jobs int, encode, post func(context.Context, int) error) error {
	ctx, cancel := context.WithCancelCause(parent)
	defer cancel(nil)
	jobs = min(count, max(1, jobs))
	inputs := make(chan int)
	ready := make(chan int, jobs)
	var encoders, consumers sync.WaitGroup
	for range min(jobs, 2) {
		consumers.Go(func() {
			for i := range ready {
				if ctx.Err() != nil {
					return
				}
				if err := post(ctx, i); err != nil {
					cancel(err)
					return
				}
			}
		})
	}
	for range jobs {
		encoders.Go(func() {
			for i := range inputs {
				if ctx.Err() != nil {
					return
				}
				if err := encode(ctx, i); err != nil {
					cancel(err)
					return
				}
				select {
				case ready <- i:
				case <-ctx.Done():
					return
				}
			}
		})
	}
schedule:
	for i := range count {
		select {
		case inputs <- i:
		case <-ctx.Done():
			break schedule
		}
	}
	close(inputs)
	encoders.Wait()
	close(ready)
	consumers.Wait()
	return context.Cause(ctx)
}

func (p *shortPackRenderer) finishShort(ctx context.Context, i int, warn *[]string, overlappedQC []string) error {
	short := &p.manifest.Shorts[i]
	if err := p.probeShort(ctx, i, short, warn); err != nil {
		return err
	}

	var coverWarn []string
	var wg sync.WaitGroup
	if p.opts.CoversEnabled {
		wg.Go(func() {
			p.renderCover(ctx, i, short, &coverWarn)
			p.renderCoverSheet(ctx, i, short, &coverWarn)
		})
	}
	var err error
	if short.FullDemo == nil {
		err = p.runQualityCheck(ctx, i, short, warn)
	} else {
		*warn = append(*warn, overlappedQC...)
	}
	wg.Wait()
	*warn = append(*warn, coverWarn...)
	if err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return p.publishShort(ctx, i, short, warn)
}

func (p *shortPackRenderer) renderShort(ctx context.Context, i int, short *ShortEdit, overlappedQC *[]string) error {
	if err := os.MkdirAll(filepath.Dir(short.Output), 0o750); err != nil {
		return err
	}
	performance := &RenderPerformance{KillfeedProbeMS: short.killfeedProbeMS}
	p.result.Shorts[i].Performance = performance
	if short.FullDemo != nil {
		// Only Full Demo renders attach a timing collector. The snapshot runs on
		// every return path, so success and failure both keep their evidence.
		var timing *fullDemoTimingCollector
		ctx, timing = withFullDemoTimingCollector(ctx)
		defer timing.snapshotInto(performance)
	}
	if short.FullDemo == nil && validatedExistingArtifact(p.previous, p.result.Shorts[i], short.Output, "video") {
		p.result.Shorts[i].RenderSkipped = true
		performance.Reused = true
		if p.encode != nil {
			p.encode.markDone(i)
		}
	} else {
		started := time.Now()
		var fullProgress fullDemoProgress
		if short.FullDemo != nil && p.encode != nil {
			fullProgress = func(stage string, fraction float64) {
				p.encode.setStageFraction(i, stage, fraction)
			}
		}
		expectedDuration := expectedShortDuration(*short)
		var err error
		if short.FullDemo != nil {
			short.FullDemo.ProgramLoudness, err = p.renderFullDemoProgram(ctx, i, short, expectedDuration, fullProgress.within(0, .94))
		} else {
			var onFraction func(float64)
			if p.encode != nil {
				onFraction = func(fraction float64) {
					p.encode.setFraction(i, fraction)
				}
			}
			err = runFFmpegAtomicWithProgress(ctx, short.FFmpegCommand, "short edit", short.RenderLogPath, short.Output, expectedDuration, onFraction)
		}
		if short.FullDemo != nil {
			if err == nil {
				var diagnostics *fullDemoDeliveryDiagnostics
				if overlappedQC != nil && len(short.QualityCommand) > 0 {
					diagnostics = &fullDemoDeliveryDiagnostics{SegmentID: short.SegmentID, Filters: qualityCheckFilters(*short)}
				}
				frames := short.FullDemo.Effective.Timeline[len(short.FullDemo.Effective.Timeline)-1].EndFrame
				var outcome *fullDemoDeliveryOutcome
				outcome, err = verifyFullDemoDeliveryWithDiagnostics(fullDemoTimingScope(ctx, "delivery", i, -1, expectedDuration), short.fullDemo.ffmpeg, p.opts.FFprobePath, short.Output, frames, fullProgress.within(.94, 1), diagnostics)
				if err == nil {
					outcome.Evidence.VideoFingerprint = short.fullDemo.videoFingerprint
					short.FullDemo.Delivery = outcome.Evidence
					outcome.Artifact.SegmentID = short.SegmentID
					short.OutputArtifact = outcome.Artifact
					if diagnostics != nil {
						// Full Demo shares one process for the mandatory complete
						// delivery decode and the optional quality filters, so this
						// keeps the compatibility field but records the combined
						// elapsed process time (including the optional-setup retry).
						// It overlaps RenderMS and is not additive to it; the shared
						// interval is separately visible as the delivery stage in
						// RenderPerformance.FullDemoTiming.
						p.updatePerformance(i, func(performance *RenderPerformance) {
							performance.QualityCheckMS = outcome.DecodeMS
						})
						if short.QualityLogPath != "" {
							if writeErr := writeLogFile(short.QualityLogPath, outcome.QualityLog); writeErr != nil {
								*overlappedQC = append(*overlappedQC, fmt.Sprintf("quality log %s: %v", short.SegmentID, writeErr))
							}
						}
						*overlappedQC = append(*overlappedQC, outcome.QualityWarnings...)
					}
				}
			}
			if err == nil {
				err = short.FullDemo.ValidateCompleted()
			}
			if err == nil {
				err = removeFullDemoTemporaryFiles(filepath.Dir(short.Output), []string{fullDemoProgramPath(*short), fullDemoProgramAudioPath(*short)})
			}
		}
		// The encode span is exactly the interval RenderMS reports: one clock
		// read serves both, so the evidence can never disagree with the counter.
		finished := time.Now()
		performance.RenderMS = finished.Sub(started).Milliseconds()
		p.timing.record(ctx, i, shortPackStageEncode, "", started, finished, err)
		if err != nil {
			return err
		}
		if p.encode != nil {
			p.encode.markDone(i)
		}
	}
	return nil
}

func (p *shortPackRenderer) probeShort(ctx context.Context, i int, short *ShortEdit, warn *[]string) error {
	performance := p.result.Shorts[i].Performance
	artifact := short.OutputArtifact
	if short.FullDemo == nil {
		probeStarted := time.Now()
		artifact = p.probeArtifact(ctx, short.SegmentID, "short", "video", short.Output)
		probeFinished := time.Now()
		performance.ProbeMS = probeFinished.Sub(probeStarted).Milliseconds()
		p.timing.recordOutcome(i, shortPackStageProbe, shortPackProbeOutput, probeStarted, probeFinished, artifactProbeOutcome(artifact))
	}
	performance.OutputBytes = artifact.SizeBytes
	performance.MediaDurationSeconds = artifact.DurationSeconds
	if performance.MediaDurationSeconds <= 0 {
		performance.MediaDurationSeconds = short.DurationSeconds
	}
	performance.RenderSecondsPerMediaSecond = renderSecondsPerMediaSecond(performance.RenderMS, performance.MediaDurationSeconds)
	p.result.Shorts[i].OutputArtifact = artifact
	p.manifest.Shorts[i].OutputArtifact = artifact
	if p.opts.ValidateVideos {
		if short.FullDemo == nil {
			if err := validateShortDelivery(*short, artifact, p.opts.FFprobePath); err != nil {
				return fmt.Errorf("short %s: %w", short.SegmentID, err)
			}
		}
		*warn = append(*warn, validateShortArtifact(artifact, outputFPS(*short), short.OutputFormat)...)
	}
	return nil
}

func (p *shortPackRenderer) publishShort(ctx context.Context, i int, short *ShortEdit, warn *[]string) error {
	started := time.Now()
	err := publishShort(*short)
	p.timing.record(ctx, i, shortPackStagePublish, "", started, time.Now(), err)
	if err != nil {
		return err
	}
	p.shortMu[i].Lock()
	source := p.result.Shorts[i].OutputArtifact
	p.shortMu[i].Unlock()
	artifact := p.derivedArtifact(source, "publish", short.PublishPath)
	p.shortMu[i].Lock()
	p.result.Shorts[i].PublishArtifact = artifact
	p.manifest.Shorts[i].PublishArtifact = artifact
	p.shortMu[i].Unlock()
	if p.opts.ValidateVideos {
		*warn = append(*warn, validateShortArtifact(artifact, outputFPS(*short), short.OutputFormat)...)
	}
	return nil
}

// derivedArtifact repoints an already-probed artifact at a different role and
// path that is known to hold identical bytes (a hardlink or byte-for-byte
// copy of the original), re-statting only the size at the new path instead of
// re-running ffprobe.
func (p *shortPackRenderer) derivedArtifact(base recording.RecordingArtifact, role, path string) recording.RecordingArtifact {
	artifact := base
	artifact.Role = role
	artifact.Path = path
	artifact.SizeBytes = 0
	if info, err := os.Stat(path); err == nil {
		artifact.SizeBytes = info.Size()
	}
	return artifact
}

func (p *shortPackRenderer) runQualityCheck(ctx context.Context, i int, short *ShortEdit, warn *[]string) error {
	if len(short.QualityCommand) == 0 {
		return nil
	}
	started := time.Now()
	strict := p.opts.ValidateVideos && short.OutputArtifact.VideoStreams > 0
	var output string
	var err error
	if strict {
		output, err = decodeShortDelivery(ctx, *short, warn)
	} else {
		output, err = runFFmpegOutput(ctx, short.QualityCommand, "quality check")
	}
	finished := time.Now()
	p.updatePerformance(i, func(performance *RenderPerformance) {
		performance.QualityCheckMS = finished.Sub(started).Milliseconds()
	})
	p.timing.record(ctx, i, shortPackStageQualityCheck, "", started, finished, err)
	if short.QualityLogPath != "" {
		if writeErr := writeLogFile(short.QualityLogPath, output); writeErr != nil {
			*warn = append(*warn, fmt.Sprintf("quality log %s: %v", short.SegmentID, writeErr))
		}
	}
	if err != nil {
		if strict {
			return fmt.Errorf("short %s delivery decode: %w", short.SegmentID, err)
		}
		*warn = append(*warn, fmt.Sprintf("quality check %s: %v", short.SegmentID, err))
		return nil
	}
	*warn = append(*warn, QualityWarningsFromFFmpegLog(short.SegmentID, output)...)
	return nil
}

func (p *shortPackRenderer) renderCover(ctx context.Context, i int, short *ShortEdit, warn *[]string) {
	p.shortMu[i].Lock()
	current := p.result.Shorts[i]
	p.shortMu[i].Unlock()
	if validatedExistingArtifact(p.previous, current, short.CoverPath, "cover") {
		artifact := p.probeCover(ctx, i, short.SegmentID, "cover", short.CoverPath, short.OutputFormat, warn)
		p.shortMu[i].Lock()
		p.result.Shorts[i].CoverSkipped = true
		p.result.Shorts[i].CoverArtifact = artifact
		p.shortMu[i].Unlock()
		return
	}
	started := time.Now()
	err := runFFmpegAtomic(ctx, short.CoverCommand, "cover extract", "", short.CoverPath)
	finished := time.Now()
	p.updatePerformance(i, func(performance *RenderPerformance) {
		performance.CoverMS = finished.Sub(started).Milliseconds()
	})
	p.timing.record(ctx, i, shortPackStageCover, "", started, finished, err)
	if err != nil {
		*warn = append(*warn, fmt.Sprintf("cover %s: %v", short.SegmentID, err))
		return
	}
	artifact := p.probeCover(ctx, i, short.SegmentID, "cover", short.CoverPath, short.OutputFormat, warn)
	p.shortMu[i].Lock()
	p.result.Shorts[i].CoverArtifact = artifact
	p.shortMu[i].Unlock()
}

func (p *shortPackRenderer) renderCoverSheet(ctx context.Context, i int, short *ShortEdit, warn *[]string) {
	if short.CoverSheetPath == "" {
		return
	}
	p.shortMu[i].Lock()
	current := p.result.Shorts[i]
	p.shortMu[i].Unlock()
	if validatedExistingArtifact(p.previous, current, short.CoverSheetPath, "cover-sheet") {
		artifact := p.probeCover(ctx, i, short.SegmentID, "cover-sheet", short.CoverSheetPath, short.OutputFormat, warn)
		p.shortMu[i].Lock()
		p.result.Shorts[i].CoverSheetSkipped = true
		p.result.Shorts[i].CoverSheetArtifact = artifact
		p.shortMu[i].Unlock()
		return
	}
	started := time.Now()
	err := runFFmpegAtomic(ctx, short.CoverSheetCommand, "cover sheet", "", short.CoverSheetPath)
	finished := time.Now()
	p.updatePerformance(i, func(performance *RenderPerformance) {
		performance.CoverSheetMS = finished.Sub(started).Milliseconds()
	})
	p.timing.record(ctx, i, shortPackStageCoverSheet, "", started, finished, err)
	if err != nil {
		*warn = append(*warn, fmt.Sprintf("cover sheet %s: %v", short.SegmentID, err))
		return
	}
	artifact := p.probeCover(ctx, i, short.SegmentID, "cover-sheet", short.CoverSheetPath, short.OutputFormat, warn)
	p.shortMu[i].Lock()
	p.result.Shorts[i].CoverSheetArtifact = artifact
	p.shortMu[i].Unlock()
}

// copyPreparedCommand refreshes the result clone with the prepared short's
// FFmpeg command under the per-short lock. Result shorts are cloned before
// preparation runs, and preparation may rebuild the command (Full Demo overlay
// consolidation switches program assembly to a video copy), so the result must
// be refreshed before assembly for accurate evidence and reuse validation.
func (p *shortPackRenderer) copyPreparedCommand(i int, short *ShortEdit) {
	if short == nil {
		return
	}
	p.shortMu[i].Lock()
	defer p.shortMu[i].Unlock()
	p.result.Shorts[i].FFmpegCommand = append([]string(nil), short.FFmpegCommand...)
}

func (p *shortPackRenderer) updatePerformance(i int, update func(*RenderPerformance)) {
	p.shortMu[i].Lock()
	defer p.shortMu[i].Unlock()
	performance := p.result.Shorts[i].Performance
	if performance == nil {
		performance = &RenderPerformance{}
		p.result.Shorts[i].Performance = performance
	}
	update(performance)
}

func renderSecondsPerMediaSecond(renderMS int64, mediaSeconds float64) float64 {
	if renderMS <= 0 || mediaSeconds <= 0 {
		return 0
	}
	return float64(renderMS) / 1000 / mediaSeconds
}

func (p *shortPackRenderer) probeCover(ctx context.Context, i int, segmentID, role, path, outputFormat string, warn *[]string) recording.RecordingArtifact {
	started := time.Now()
	artifact := p.probeArtifact(ctx, segmentID, role, "image", path)
	p.timing.recordOutcome(i, shortPackStageProbe, role, started, time.Now(), artifactProbeOutcome(artifact))
	*warn = append(*warn, ValidateCoverArtifact(artifact, outputFormat)...)
	return artifact
}

// artifactProbeOutcome reports the probe outcome without copying any of the
// probe's text into the timing evidence: a failed probe is recorded as "error",
// never with its message.
func artifactProbeOutcome(artifact recording.RecordingArtifact) string {
	if artifact.ProbeError != "" {
		return "error"
	}
	return "ok"
}

// snapshotTiming attaches this short's timing evidence once its render job slot
// has been released and every stage has returned. It only fills an existing
// performance record, so a short that failed before one was created keeps the
// exact result shape it had before.
func (p *shortPackRenderer) snapshotTiming(i int) {
	metrics := p.timing.snapshot(i)
	if metrics == nil {
		return
	}
	p.shortMu[i].Lock()
	defer p.shortMu[i].Unlock()
	if performance := p.result.Shorts[i].Performance; performance != nil {
		performance.ShortPackTiming = metrics
	}
}

func (p *shortPackRenderer) probeArtifact(ctx context.Context, segmentID, role, artifactType, path string) recording.RecordingArtifact {
	artifact := recording.RecordingArtifact{
		SegmentID: segmentID,
		Role:      role,
		Type:      artifactType,
		Path:      path,
	}
	if info, err := os.Stat(path); err == nil {
		artifact.SizeBytes = info.Size()
	}
	if p.opts.FFprobePath != "" {
		recording.ProbeArtifact(ctx, p.opts.FFprobePath, &artifact)
	}
	return artifact
}

func (p *shortPackRenderer) writeOutputs() error {
	if err := writeFullDemoDocuments(p.opts.OutputDir, p.manifest.Shorts); err != nil {
		return err
	}
	if p.opts.Progress != nil {
		p.opts.Progress.Set("Montando cortes y ritmo", progressFinalizeStart)
	}
	p.manifest.Warnings = append([]string(nil), p.result.Warnings...)
	if err := WriteManifest(filepath.Join(p.opts.OutputDir, "edit-manifest.json"), *p.manifest); err != nil {
		return err
	}
	if err := WritePackManifest(p.opts.PackPath, PackManifestFromManifest(*p.manifest, *p.result)); err != nil {
		return err
	}
	if err := WritePublishGallery(p.manifest.GalleryPath, *p.manifest); err != nil {
		return err
	}
	if err := WriteResult(p.opts.ResultPath, *p.result); err != nil {
		return err
	}
	if p.opts.Progress != nil {
		p.opts.Progress.Flush("Vídeo terminado", progressFinalizeEnd)
	}
	return nil
}

func (p *shortPackRenderer) fail(err error) error {
	p.result.Error = err.Error()
	// A real render that failed did not complete, so it is not executed even
	// though it started; keep the artifact honest about partial work.
	p.result.Executed = false
	_ = WriteResult(p.opts.ResultPath, *p.result)
	return err
}

func runFFmpegWithOptionalLog(ctx context.Context, command []string, label, logPath string) error {
	output, err := runFFmpegOutput(ctx, command, label)
	if err != nil && logPath != "" {
		if strings.TrimSpace(output) == "" {
			output = err.Error() + "\n"
		}
		_ = writeLogFile(logPath, output)
	}
	return err
}

func runFFmpegAtomic(ctx context.Context, command []string, label, logPath, destination string) error {
	if len(command) == 0 || destination == "" {
		return fmt.Errorf("%s output path is required", label)
	}
	attempt, cleanup, err := filecommit.Attempt(destination)
	if err != nil {
		return fmt.Errorf("%s attempt: %w", label, err)
	}
	defer cleanup()
	attemptCommand := append([]string(nil), command...)
	if attemptCommand[len(attemptCommand)-1] != destination {
		return fmt.Errorf("%s command output does not match destination", label)
	}
	attemptCommand[len(attemptCommand)-1] = attempt
	if err := runFFmpegWithOptionalLog(ctx, attemptCommand, label, logPath); err != nil {
		return err
	}
	if err := filecommit.Commit(attempt, destination); err != nil {
		return fmt.Errorf("%s publish: %w", label, err)
	}
	return nil
}

func readReusableResult(resultPath string) *Result {
	if resultPath == "" {
		return nil
	}
	// #nosec G304 -- resultPath is the editor's own canonical result artifact.
	body, err := os.ReadFile(resultPath)
	if err != nil {
		return nil
	}
	var previous Result
	if json.Unmarshal(body, &previous) != nil || previous.Error != "" || !previous.Executed || len(previous.Warnings) > 0 {
		return nil
	}
	return &previous
}

func validatedExistingArtifact(previous *Result, current ShortResult, artifactPath, role string) bool {
	if previous == nil || artifactPath == "" {
		return false
	}
	for _, short := range previous.Shorts {
		if short.SegmentID != current.SegmentID || !artifactProducerContractMatches(short, current, role) {
			continue
		}
		var artifact recording.RecordingArtifact
		switch role {
		case "video":
			artifact = short.OutputArtifact
		case "cover":
			artifact = short.CoverArtifact
		case "cover-sheet":
			artifact = short.CoverSheetArtifact
		default:
			return false
		}
		info, statErr := os.Stat(artifactPath)
		return statErr == nil && artifact.Path == artifactPath && artifact.SizeBytes > 0 &&
			artifact.SizeBytes == info.Size() && artifact.ProbeError == ""
	}
	return false
}

func compilationPartsMatch(a, b []ShortPart) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].Input != b[i].Input || a[i].DurationSeconds != b[i].DurationSeconds {
			return false
		}
	}
	return true
}

func artifactProducerContractMatches(previous, current ShortResult, role string) bool {
	videoMatches := len(current.FFmpegCommand) > 0 &&
		previous.NarrationSHA256 == current.NarrationSHA256 &&
		slices.Equal(previous.FFmpegCommand, current.FFmpegCommand) &&
		compilationPartsMatch(previous.Parts, current.Parts)
	switch role {
	case "video":
		return videoMatches
	case "cover":
		return videoMatches &&
			len(current.CoverCommand) > 0 &&
			slices.Equal(previous.CoverCommand, current.CoverCommand)
	case "cover-sheet":
		return videoMatches &&
			len(current.CoverSheetCommand) > 0 &&
			slices.Equal(previous.CoverSheetCommand, current.CoverSheetCommand)
	default:
		return false
	}
}

func writeLogFile(path, content string) error {
	if path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(content), 0o600)
}
