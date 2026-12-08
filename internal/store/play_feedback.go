package store

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/moments"
)

type PlayFeedbackRepository interface {
	SetPlayFeedback(ctx context.Context, entry moments.PlayFeedback) (moments.PlayFeedback, error)
	DeletePlayFeedback(ctx context.Context, jobID uuid.UUID, segmentID string) error
	ListJobPlayFeedback(ctx context.Context, jobID uuid.UUID) ([]moments.PlayFeedback, error)
	ListAllPlayFeedback(ctx context.Context) ([]moments.PlayFeedback, error)
	RecordRenderedPlays(ctx context.Context, entries []moments.PlayFeedback) error
}

func normalizePlayFeedback(entry moments.PlayFeedback) (moments.PlayFeedback, error) {
	if entry.JobID == uuid.Nil {
		return moments.PlayFeedback{}, errors.New("job id is required")
	}
	segmentID := strings.TrimSpace(entry.SegmentID)
	if segmentID == "" {
		return moments.PlayFeedback{}, errors.New("segment id is required")
	}
	if entry.Rating < -1 || entry.Rating > 1 {
		return moments.PlayFeedback{}, fmt.Errorf("rating must be -1, 0, or 1")
	}
	entry.SegmentID = segmentID
	entry.ReasonCodes = cleanPlayFeedbackReasons(entry.ReasonCodes)
	entry.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
	return entry, nil
}

func cleanPlayFeedbackReasons(reasons []string) []string {
	if len(reasons) == 0 {
		return nil
	}
	seen := make(map[string]bool, len(reasons))
	out := make([]string, 0, len(reasons))
	for _, r := range reasons {
		r = strings.TrimSpace(r)
		if r == "" || seen[r] {
			continue
		}
		seen[r] = true
		out = append(out, r)
	}
	if len(out) == 0 {
		return nil
	}
	slices.Sort(out)
	return out
}

func copyPlayFeedback(entry moments.PlayFeedback) moments.PlayFeedback {
	entry.ReasonCodes = slices.Clone(entry.ReasonCodes)
	return entry
}
