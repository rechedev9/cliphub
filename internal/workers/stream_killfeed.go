package workers

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/vodplays"
)

type killFeedRequest struct {
	ffmpeg string
	source string
	plan   streamclips.EditPlan
	clip   streamclips.ClipRange
	probe  streamclips.SourceProbe
}

// clipKillFeed finds where the streamer's notices sat during the clip, with
// times relative to the clip start, and turns them into the live feed cut.
func clipKillFeed(ctx context.Context, req killFeedRequest) (*streamclips.KillFeedOverlay, error) {
	if !req.plan.KillFeedEnabled() {
		return nil, nil
	}
	if req.probe.Width <= 0 || req.probe.Height <= 0 {
		return nil, errors.New("kill feed needs the source size")
	}
	spots, err := vodplays.FindNotices(ctx, vodplays.NoticeOptions{
		FFmpeg: req.ffmpeg, Input: req.source, StartSeconds: req.clip.StartSeconds, EndSeconds: req.clip.EndSeconds,
	})
	if err != nil {
		return nil, err
	}
	masks := make([]streamclips.KillFeedMask, 0, len(spots))
	for _, spot := range spots {
		x, y, w, h := spot.SourceArea()
		masks = append(masks, streamclips.KillFeedMask{Area: streamclips.CropRect{X: x, Y: y, Width: w, Height: h},
			From: spot.From - req.clip.StartSeconds, To: spot.To - req.clip.StartSeconds})
	}
	return streamclips.NewKillFeedOverlay(masks, req.probe.Width, req.probe.Height, req.clip.EndSeconds-req.clip.StartSeconds), nil
}

type streamClipRender struct {
	run  func(ctx context.Context, args []string) error
	in   streamclips.FFmpegInputs
	plan streamclips.EditPlan
	clip streamclips.ClipRange
}

// renderStreamClip runs one clip render. When hiding the original feed breaks
// FFmpeg (a probed size that differs from the frames), it renders unmasked
// and returns a warning instead of failing the whole render.
func renderStreamClip(ctx context.Context, r streamClipRender) (string, error) {
	args, err := streamclips.BuildFFmpegArgs(r.in, r.plan, r.clip)
	if err != nil {
		return "", err
	}
	runErr := r.run(ctx, args)
	if runErr == nil || ctx.Err() != nil || r.in.KillFeed == nil {
		return "", runErr
	}
	// Each retry drops one more part of the feed: first the mask, then the cut.
	// FFmpeg's whole stderr is in runErr; the warning keeps only the outcome.
	if hasSourceMask(r.in.KillFeed) && streamMaskFailure(runErr) {
		r.in.KillFeed = withoutSourceMask(r.in.KillFeed)
		err := r.rerun(ctx)
		if err == nil {
			return fmt.Sprintf("clip %s: original kill feed not hidden, FFmpeg refused the mask", r.clip.ID), nil
		}
		runErr = err
	}
	if ctx.Err() != nil || !strings.Contains(runErr.Error(), "[crop@stream_feed @") {
		return "", runErr
	}
	r.in.KillFeed = nil
	if err := r.rerun(ctx); err != nil {
		return "", err
	}
	return fmt.Sprintf("clip %s: kill feed not moved, FFmpeg refused the cut", r.clip.ID), nil
}

func (r streamClipRender) rerun(ctx context.Context) error {
	args, err := streamclips.BuildFFmpegArgs(r.in, r.plan, r.clip)
	if err != nil {
		return err
	}
	return r.run(ctx, args)
}

func streamMaskFailure(err error) bool {
	message := err.Error()
	return strings.Contains(message, "[Parsed_delogo_") || strings.Contains(message, "No such filter: 'delogo'") || strings.Contains(message, "Error applying option") && strings.Contains(message, "to filter 'delogo'")
}

func hasSourceMask(o *streamclips.KillFeedOverlay) bool {
	return o != nil && len(o.Masks) > 0
}

func withoutSourceMask(o *streamclips.KillFeedOverlay) *streamclips.KillFeedOverlay {
	out := *o
	out.Masks = nil
	return &out
}
