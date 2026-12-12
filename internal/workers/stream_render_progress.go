package workers

import (
	"context"
	"io"
	"math"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

// progressCommandRunner streams a command's stdout while it runs.
type progressCommandRunner interface {
	RunProgress(ctx context.Context, exe string, progress io.Writer, args ...string) ([]byte, error)
}

type streamBatchProgress struct {
	mu         sync.Mutex
	jobID      uuid.UUID
	plan       streamclips.EditPlan
	placements map[string]streamclips.ClipPlacement
	fractions  []float64
	board      *streamclips.RenderProgressBoard
	events     events.Publisher
	throttle   *progressEventThrottle
}

func (w *StreamRenderWorker) newStreamBatchProgress(board *streamclips.RenderProgressBoard, jobID uuid.UUID, plan streamclips.EditPlan) *streamBatchProgress {
	return &streamBatchProgress{
		jobID: jobID, plan: plan, placements: plan.Placements(), fractions: make([]float64, len(plan.Clips)),
		board: board, events: w.events, throttle: newProgressEventThrottle(time.Second),
	}
}

func (p *streamBatchProgress) report(index int, fraction float64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.fractions[index] = max(p.fractions[index], min(1, fraction))
	videos := p.placements[p.plan.Clips[index].ID].Videos
	video := videos
	completed := 0.0
	for i, f := range p.fractions {
		completed += f
		if f < 1 {
			video = min(video, p.placements[p.plan.Clips[i].ID].Video)
		}
	}
	done, part := math.Modf(completed)
	progress := streamclips.NewRenderProgress(p.plan.Variant, int(done), len(p.fractions), part)
	progress.Clip, progress.Clips = video, videos
	p.board.Set(p.jobID, progress)
	if p.throttle.allow(p.jobID) {
		publishWorkerEvent(p.events, events.TopicStreams, "render_progress", p.jobID.String())
	}
}

func (w *StreamRenderWorker) runClipWithProgress(ctx context.Context, cfg StreamRenderWorkerConfig, p *streamBatchProgress, index int, args []string) error {
	report := func(fraction float64) { p.report(index, fraction) }
	report(0)
	runner, ok := w.runner.(progressCommandRunner)
	if !ok || cfg.Progress == nil {
		_, err := w.runner.Run(ctx, cfg.FFmpegPath, args...)
		return err
	}
	duration := p.plan.Clips[index].OutputDurationSeconds()
	args = append([]string{"-progress", "pipe:1", "-nostats"}, args...)
	_, err := runner.RunProgress(ctx, cfg.FFmpegPath, editor.NewFFmpegProgressWriter(duration, report), args...)
	return err
}
