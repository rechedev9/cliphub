package store

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/publications"
)

type MemoryPublicationRepository struct {
	mu    sync.RWMutex
	items map[string]publications.Publication
}

func NewMemoryPublicationRepository() *MemoryPublicationRepository {
	return &MemoryPublicationRepository{
		items: make(map[string]publications.Publication),
	}
}

func (r *MemoryPublicationRepository) ListVideoPublications(ctx context.Context, filter publications.Filter) ([]publications.Publication, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	jobID := strings.TrimSpace(filter.JobID)
	variant := strings.TrimSpace(filter.Variant)
	revision := strings.TrimSpace(filter.Revision)
	segmentID := strings.TrimSpace(filter.SegmentID)
	status := strings.TrimSpace(filter.Status)

	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]publications.Publication, 0, len(r.items))
	for _, item := range r.items {
		if jobID != "" && item.JobID != jobID {
			continue
		}
		if variant != "" && item.Variant != variant {
			continue
		}
		if revision != "" && item.Revision != revision {
			continue
		}
		if segmentID != "" && item.SegmentID != segmentID {
			continue
		}
		if status != "" && item.Status != status {
			continue
		}
		out = append(out, item.Copy())
	}
	slices.SortFunc(out, func(a, b publications.Publication) int {
		if c := b.UpdatedAt.Compare(a.UpdatedAt); c != 0 {
			return c
		}
		return cmp.Compare(a.ID, b.ID)
	})
	return out, nil
}

func (r *MemoryPublicationRepository) GetVideoPublication(ctx context.Context, id string) (publications.Publication, error) {
	if err := ctx.Err(); err != nil {
		return publications.Publication{}, err
	}
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.Publication{}, publications.ErrNotFound
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	item, ok := r.items[trimmed]
	if !ok {
		return publications.Publication{}, publications.ErrNotFound
	}
	return item.Copy(), nil
}

func (r *MemoryPublicationRepository) UpsertVideoPublication(ctx context.Context, pub publications.Publication) (publications.Publication, error) {
	if err := ctx.Err(); err != nil {
		return publications.Publication{}, err
	}
	cleaned, err := pub.Clean()
	if err != nil {
		return publications.Publication{}, err
	}
	r.mu.Lock()
	defer r.mu.Unlock()

	var (
		existing publications.Publication
		found    bool
	)
	if cleaned.ID != "" {
		existing, found = r.items[cleaned.ID]
	}
	if !found {
		for _, candidate := range r.items {
			if candidate.JobID == cleaned.JobID &&
				candidate.Variant == cleaned.Variant &&
				candidate.Revision == cleaned.Revision &&
				candidate.SegmentID == cleaned.SegmentID {
				existing = candidate
				found = true
				break
			}
		}
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	next := mergeUpsertPublication(existing, found, cleaned, now)
	if next.ID == "" {
		next.ID = uuid.NewString()
	}
	r.items[next.ID] = next.Copy()
	return next.Copy(), nil
}

func (r *MemoryPublicationRepository) DeleteVideoPublication(ctx context.Context, id string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.ErrNotFound
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.items[trimmed]; !ok {
		return publications.ErrNotFound
	}
	delete(r.items, trimmed)
	return nil
}

func (r *MemoryPublicationRepository) UpdatePublicationStats(ctx context.Context, id string, stats publications.Stats) (publications.Publication, error) {
	if err := ctx.Err(); err != nil {
		return publications.Publication{}, err
	}
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.Publication{}, publications.ErrNotFound
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	item, ok := r.items[trimmed]
	if !ok {
		return publications.Publication{}, publications.ErrNotFound
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	statsAt := stats.StatsUpdatedAt.UTC().Truncate(time.Millisecond)
	if statsAt.IsZero() {
		statsAt = now
	}
	views := stats.ViewCount
	likes := stats.LikeCount
	comments := stats.CommentCount
	item.ViewCount = &views
	item.LikeCount = &likes
	item.CommentCount = &comments
	if stats.AvgViewPercentage != nil {
		avg := *stats.AvgViewPercentage
		item.AvgViewPercentage = &avg
	} else {
		item.AvgViewPercentage = nil
	}
	item.StatsUpdatedAt = &statsAt
	item.UpdatedAt = now
	r.items[trimmed] = item.Copy()
	return item.Copy(), nil
}
