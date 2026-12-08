package store

import (
	"context"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/moments"
)

type playFeedbackKey struct {
	jobID     uuid.UUID
	segmentID string
}

type MemoryPlayFeedbackRepository struct {
	mu    sync.RWMutex
	items map[playFeedbackKey]moments.PlayFeedback
}

func NewMemoryPlayFeedbackRepository() *MemoryPlayFeedbackRepository {
	return &MemoryPlayFeedbackRepository{items: map[playFeedbackKey]moments.PlayFeedback{}}
}

func (r *MemoryPlayFeedbackRepository) SetPlayFeedback(ctx context.Context, entry moments.PlayFeedback) (moments.PlayFeedback, error) {
	if err := ctx.Err(); err != nil {
		return moments.PlayFeedback{}, err
	}
	cleaned, err := normalizePlayFeedback(entry)
	if err != nil {
		return moments.PlayFeedback{}, err
	}
	key := playFeedbackKey{jobID: cleaned.JobID, segmentID: cleaned.SegmentID}
	r.mu.Lock()
	defer r.mu.Unlock()
	existing, exists := r.items[key]
	if cleaned.Rating == 0 && (!exists || existing.ImplicitRendered == 0) {
		delete(r.items, key)
		return copyPlayFeedback(cleaned), nil
	}
	if exists {
		cleaned.ImplicitRendered = existing.ImplicitRendered
		if len(cleaned.ReasonCodes) == 0 {
			cleaned.ReasonCodes = cleanPlayFeedbackReasons(existing.ReasonCodes)
		}
	}
	r.items[key] = copyPlayFeedback(cleaned)
	return copyPlayFeedback(cleaned), nil
}

func (r *MemoryPlayFeedbackRepository) DeletePlayFeedback(ctx context.Context, jobID uuid.UUID, segmentID string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if jobID == uuid.Nil {
		return errors.New("job id is required")
	}
	segmentID = strings.TrimSpace(segmentID)
	if segmentID == "" {
		return errors.New("segment id is required")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.items, playFeedbackKey{jobID: jobID, segmentID: segmentID})
	return nil
}

func (r *MemoryPlayFeedbackRepository) ListJobPlayFeedback(ctx context.Context, jobID uuid.UUID) ([]moments.PlayFeedback, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if jobID == uuid.Nil {
		return nil, errors.New("job id is required")
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	var out []moments.PlayFeedback
	for k, v := range r.items {
		if k.jobID == jobID {
			out = append(out, copyPlayFeedback(v))
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].SegmentID < out[j].SegmentID
	})
	return out, nil
}

func (r *MemoryPlayFeedbackRepository) ListAllPlayFeedback(ctx context.Context) ([]moments.PlayFeedback, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]moments.PlayFeedback, 0, len(r.items))
	for _, v := range r.items {
		out = append(out, copyPlayFeedback(v))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].JobID != out[j].JobID {
			return out[i].JobID.String() < out[j].JobID.String()
		}
		return out[i].SegmentID < out[j].SegmentID
	})
	return out, nil
}

func (r *MemoryPlayFeedbackRepository) RecordRenderedPlays(ctx context.Context, entries []moments.PlayFeedback) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if len(entries) == 0 {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	r.mu.Lock()
	defer r.mu.Unlock()
	seen := make(map[playFeedbackKey]bool, len(entries))
	for _, entry := range entries {
		if entry.JobID == uuid.Nil {
			continue
		}
		segID := strings.TrimSpace(entry.SegmentID)
		if segID == "" {
			continue
		}
		key := playFeedbackKey{jobID: entry.JobID, segmentID: segID}
		if seen[key] {
			continue
		}
		seen[key] = true
		cur, exists := r.items[key]
		if !exists {
			cur = moments.PlayFeedback{
				JobID:     entry.JobID,
				SegmentID: segID,
			}
		}
		cur.ImplicitRendered++
		if reasons := cleanPlayFeedbackReasons(entry.ReasonCodes); len(reasons) > 0 {
			cur.ReasonCodes = reasons
		}
		cur.UpdatedAt = now
		r.items[key] = copyPlayFeedback(cur)
	}
	return nil
}
