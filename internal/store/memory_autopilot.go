package store

import (
	"context"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
)

type autopilotExternalKey struct {
	source     string
	externalID string
}

type MemoryAutopilotRepository struct {
	mu    sync.RWMutex
	byID  map[uuid.UUID]autopilot.Match
	byExt map[autopilotExternalKey]uuid.UUID
}

func NewMemoryAutopilotRepository() *MemoryAutopilotRepository {
	return &MemoryAutopilotRepository{
		byID:  map[uuid.UUID]autopilot.Match{},
		byExt: map[autopilotExternalKey]uuid.UUID{},
	}
}

func (r *MemoryAutopilotRepository) UpsertDiscovered(ctx context.Context, match autopilot.Match) (autopilot.Match, bool, error) {
	if err := ctx.Err(); err != nil {
		return autopilot.Match{}, false, err
	}
	cleaned, err := normalizeDiscoveredAutopilotMatch(match)
	if err != nil {
		return autopilot.Match{}, false, err
	}
	extKey := autopilotExternalKey{source: cleaned.Source, externalID: cleaned.ExternalID}
	r.mu.Lock()
	defer r.mu.Unlock()
	if existingID, ok := r.byExt[extKey]; ok {
		existing := r.byID[existingID]
		changed := false
		if existing.PlayerName == "" && cleaned.PlayerName != "" {
			existing.PlayerName = cleaned.PlayerName
			changed = true
		}
		if existing.Map == "" && cleaned.Map != "" {
			existing.Map = cleaned.Map
			changed = true
		}
		if existing.ShareCode == "" && cleaned.ShareCode != "" {
			existing.ShareCode = cleaned.ShareCode
			changed = true
		}
		if existing.FaceitRoomURL == "" && cleaned.FaceitRoomURL != "" {
			existing.FaceitRoomURL = cleaned.FaceitRoomURL
			changed = true
		}
		if changed {
			existing.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
			r.byID[existingID] = copyAutopilotMatch(existing)
		}
		return copyAutopilotMatch(existing), false, nil
	}
	r.byID[cleaned.ID] = copyAutopilotMatch(cleaned)
	r.byExt[extKey] = cleaned.ID
	return copyAutopilotMatch(cleaned), true, nil
}

func (r *MemoryAutopilotRepository) GetAutopilotMatch(ctx context.Context, id uuid.UUID) (autopilot.Match, error) {
	if err := ctx.Err(); err != nil {
		return autopilot.Match{}, err
	}
	if id == uuid.Nil {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	m, ok := r.byID[id]
	if !ok {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	return copyAutopilotMatch(m), nil
}

func (r *MemoryAutopilotRepository) ListAutopilotMatches(ctx context.Context, filter autopilot.ListFilter) ([]autopilot.Match, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	cleaned, err := normalizeAutopilotFilter(filter)
	if err != nil {
		return nil, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]autopilot.Match, 0, len(r.byID))
	for _, m := range r.byID {
		if cleaned.Status != "" && m.Status != cleaned.Status {
			continue
		}
		out = append(out, copyAutopilotMatch(m))
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].PlayedAt.Equal(out[j].PlayedAt) {
			return out[i].PlayedAt.After(out[j].PlayedAt)
		}
		if !out[i].DiscoveredAt.Equal(out[j].DiscoveredAt) {
			return out[i].DiscoveredAt.After(out[j].DiscoveredAt)
		}
		return out[i].ID.String() < out[j].ID.String()
	})
	if len(out) > cleaned.Limit {
		out = out[:cleaned.Limit]
	}
	return out, nil
}

func (r *MemoryAutopilotRepository) UpdateAutopilotMatch(ctx context.Context, id uuid.UUID, patch autopilot.Patch) (autopilot.Match, error) {
	if err := ctx.Err(); err != nil {
		return autopilot.Match{}, err
	}
	if id == uuid.Nil {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	if patch.Status != nil && !autopilot.ValidStatus(*patch.Status) {
		return autopilot.Match{}, fmt.Errorf("invalid autopilot status %q", *patch.Status)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	cur, ok := r.byID[id]
	if !ok {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	applyAutopilotPatch(&cur, patch)
	r.byID[id] = copyAutopilotMatch(cur)
	return copyAutopilotMatch(cur), nil
}
