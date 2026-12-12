package workers

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

func TestStreamClipPoolStopsAndJoinsOnFirstFailure(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	started := make(chan struct{})
	stopped := make(chan struct{})
	cause := errors.New("source failure")
	var calls atomic.Int64
	err := runStreamClipPool(ctx, 10, 2, func(ctx context.Context, index int) error {
		calls.Add(1)
		switch index {
		case 0:
			close(started)
			<-ctx.Done()
			close(stopped)
			return ctx.Err()
		case 1:
			select {
			case <-started:
				return cause
			case <-ctx.Done():
				return ctx.Err()
			}
		default:
			return fmt.Errorf("unwanted third task %d", index)
		}
	})
	if !errors.Is(err, cause) || calls.Load() != 2 {
		t.Fatalf("err=%v, calls=%d", err, calls.Load())
	}
	select {
	case <-stopped:
	default:
		t.Fatal("returned before other worker stopped")
	}
}

type streamEncoderRunner struct {
	mu      sync.Mutex
	failure error
	codecs  map[string]string
}

func (r *streamEncoderRunner) Run(_ context.Context, _ string, args ...string) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := filepath.Base(args[len(args)-1])
	codec := argValue(args, "-c:v")
	if id == "b.mp4" && codec == "h264_nvenc" {
		return nil, r.failure
	}
	r.codecs[id] = codec
	return nil, nil
}

func TestStreamBatchFallbackKeepsAllGroupPartsOnOneCodec(t *testing.T) {
	for _, tc := range []struct {
		cause    string
		fallback bool
	}{
		{"[h264_nvenc @ 0x1] OpenEncodeSessionEx failed: out of memory", true},
		{"[h264_nvenc @ 0x1] Loaded NVENC API version\nError muxing a packet: No space left on device", false},
	} {
		plan := streamclips.DefaultEditPlan()
		plan.Clips = []streamclips.ClipRange{{ID: "a", EndSeconds: 2}, {ID: "b", StartSeconds: 5, EndSeconds: 9}, {ID: "c", StartSeconds: 10, EndSeconds: 12}}
		plan.Groups = []streamclips.ClipGroup{{ID: "group", ClipIDs: []string{"b", "a"}}}
		runner := &streamEncoderRunner{failure: errors.New(tc.cause), codecs: map[string]string{}}
		w := &StreamRenderWorker{runner: runner}
		rendered, warnings, err := w.renderStreamBatch(t.Context(), StreamRenderWorkerConfig{}, streamBatch{plan: plan, workDir: t.TempDir(), inputs: streamclips.FFmpegInputs{SourcePath: "in.mp4", VideoEncoder: recording.EncoderNVENC}})
		if !tc.fallback {
			if !errors.Is(err, runner.failure) || rendered != nil {
				t.Fatalf("unrelated failure retried: %v %v", err, rendered)
			}
			continue
		}
		if err != nil || len(rendered) != len(plan.Clips) || len(warnings) == 0 || !strings.Contains(warnings[0], "libx264") {
			t.Fatalf("unexpected result %+v, warnings=%v, err=%v", rendered, warnings, err)
		}
		for _, clip := range plan.Clips {
			if got := runner.codecs[clip.ID+".mp4"]; got != "libx264" {
				t.Fatalf("clip %s has codec %s", clip.ID, got)
			}
		}
	}
}

func TestStreamBatchProgressAggregatesOutOfOrderClipsAndRetries(t *testing.T) {
	board := streamclips.NewRenderProgressBoard()
	jobID := uuid.New()
	w := &StreamRenderWorker{}
	plan := streamclips.EditPlan{Clips: []streamclips.ClipRange{{ID: "a"}, {ID: "b"}, {ID: "c"}, {ID: "d"}}, Groups: []streamclips.ClipGroup{{ID: "g", ClipIDs: []string{"c", "a"}}}}
	p := w.newStreamBatchProgress(board, jobID, plan)
	for _, tc := range []struct {
		i          int
		f, percent float64
		video      int
	}{
		{1, 1, 25, 1}, {0, 0.5, 37.5, 1}, {0, 0, 37.5, 1}, {0, 1, 50, 1}, {2, 1, 75, 3}, {3, 1, 99, 3},
	} {
		p.report(tc.i, tc.f)
		got, ok := board.Get(jobID)
		if !ok || got.Percent != tc.percent || got.Clip != tc.video || got.Clips != 3 {
			t.Fatalf("report %+v: got %+v", tc, got)
		}
	}
}
