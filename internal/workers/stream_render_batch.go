package workers

import (
	"context"
	"fmt"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/streamclips"
)

type streamBatch struct {
	jobID     uuid.UUID
	plan      streamclips.EditPlan
	probe     streamclips.SourceProbe
	workDir   string
	subtitles map[string]string
	inputs    streamclips.FFmpegInputs
}

type streamClipResult struct {
	rendered streamRenderedClip
	warnings []string
}

func (w *StreamRenderWorker) renderStreamBatch(ctx context.Context, cfg StreamRenderWorkerConfig, b streamBatch) (map[string]streamRenderedClip, []string, error) {
	progress := w.newStreamBatchProgress(cfg.Progress, b.jobID, b.plan)
	results := make([]streamClipResult, len(b.plan.Clips))
	run := func() error {
		jobs := 1
		if runtime.GOMAXPROCS(0) >= 8 || (b.inputs.VideoEncoder != "" && runtime.GOMAXPROCS(0) >= 4) {
			jobs = 2
		}
		return runStreamClipPool(ctx, len(results), jobs, func(ctx context.Context, index int) error {
			result, err := w.encodeStreamClip(ctx, cfg, b, progress, index)
			if err != nil {
				return fmt.Errorf("render clip %s: %w", b.plan.Clips[index].ID, err)
			}
			results[index] = result
			progress.report(index, 1)
			return nil
		})
	}
	var warnings []string
	err := run()
	if err != nil && ctx.Err() == nil && b.inputs.VideoEncoder != "" && hardwareEncoderUnavailable(err) {
		warnings = append(warnings, fmt.Sprintf("stream encoder %s unavailable, rendered with libx264", b.inputs.VideoEncoder))
		b.inputs.VideoEncoder = ""
		err = run()
	}
	if err != nil {
		return nil, nil, err
	}
	rendered := make(map[string]streamRenderedClip, len(results))
	for i, r := range results {
		rendered[b.plan.Clips[i].ID] = r.rendered
		warnings = append(warnings, r.warnings...)
	}
	return rendered, warnings, nil
}

func hardwareEncoderUnavailable(err error) bool {
	message := strings.ToLower(err.Error())
	for _, codec := range []string{"h264_nvenc", "h264_amf"} {
		if strings.Contains(message, "unknown encoder '"+codec+"'") {
			return true
		}
		if strings.Contains(message, "["+codec+" @") || strings.Contains(message, "[enc:"+codec+" @") {
			return strings.Contains(message, "error while opening encoder") || strings.Contains(message, "failed to initialise") ||
				strings.Contains(message, "no capable devices") || strings.Contains(message, "cannot load") || strings.Contains(message, "openencodesessionex failed")
		}
	}
	return false
}

func runStreamClipPool(ctx context.Context, count, jobs int, render func(context.Context, int) error) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var next atomic.Int64
	var wg sync.WaitGroup
	for range min(jobs, count) {
		wg.Go(func() {
			for ctx.Err() == nil {
				i := int(next.Add(1)) - 1
				if i >= count {
					return
				}
				if err := render(ctx, i); err != nil {
					cancel(err)
					return
				}
			}
		})
	}
	wg.Wait()
	return context.Cause(ctx)
}

func (w *StreamRenderWorker) encodeStreamClip(ctx context.Context, cfg StreamRenderWorkerConfig, b streamBatch, progress *streamBatchProgress, index int) (streamClipResult, error) {
	var result streamClipResult
	clip := b.plan.Clips[index]
	placement := progress.placements[clip.ID]
	in := b.inputs
	var err error
	in.TextOverlayPaths, err = writeClipOverlayTexts(b.workDir, clip)
	if err != nil {
		return result, err
	}
	in.KillFeed, err = clipKillFeed(ctx, killFeedRequest{
		ffmpeg: cfg.FFmpegPath, source: in.SourcePath, plan: b.plan, clip: clip, probe: b.probe,
	})
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if err != nil {
		result.warnings = append(result.warnings, fmt.Sprintf("clip %s: kill feed not moved: %v", clip.ID, err))
	}
	in.OutputPath = filepath.Join(b.workDir, "parts", clip.ID+".mp4")
	in.MusicOffsetSeconds = placement.MusicOffsetSeconds
	in.JoinedPart = placement.Joined
	in.SubtitlesFilter = b.subtitles[clip.ID]
	started := time.Now()
	run := func(ctx context.Context, args []string) error {
		return w.runClipWithProgress(ctx, cfg, progress, index, args)
	}
	warning, err := renderStreamClip(ctx, streamClipRender{run: run, in: in, plan: b.plan, clip: clip})
	if err != nil {
		return result, err
	}
	if warning != "" {
		result.warnings = append(result.warnings, warning)
	}
	result.rendered = streamRenderedClip{path: in.OutputPath, elapsed: time.Since(started)}
	return result, nil
}
