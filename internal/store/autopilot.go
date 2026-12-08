package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
)

type AutopilotRepository interface {
	UpsertDiscovered(ctx context.Context, match autopilot.Match) (autopilot.Match, bool, error)
	GetAutopilotMatch(ctx context.Context, id uuid.UUID) (autopilot.Match, error)
	ListAutopilotMatches(ctx context.Context, filter autopilot.ListFilter) ([]autopilot.Match, error)
	UpdateAutopilotMatch(ctx context.Context, id uuid.UUID, patch autopilot.Patch) (autopilot.Match, error)
}

func normalizeDiscoveredAutopilotMatch(m autopilot.Match) (autopilot.Match, error) {
	if !autopilot.ValidSource(m.Source) {
		return autopilot.Match{}, fmt.Errorf("invalid autopilot source %q", m.Source)
	}
	extID := strings.TrimSpace(m.ExternalID)
	if extID == "" {
		return autopilot.Match{}, errors.New("external_id is required")
	}
	m.ExternalID = extID
	if m.ID == uuid.Nil {
		m.ID = uuid.New()
	}
	if m.Status == "" {
		m.Status = autopilot.StatusNew
	}
	if !autopilot.ValidStatus(m.Status) {
		return autopilot.Match{}, fmt.Errorf("invalid autopilot status %q", m.Status)
	}
	m.PlayerName = strings.TrimSpace(m.PlayerName)
	m.Map = strings.TrimSpace(m.Map)
	m.ShareCode = strings.TrimSpace(m.ShareCode)
	m.FaceitRoomURL = strings.TrimSpace(m.FaceitRoomURL)
	if strings.TrimSpace(m.ProposedSegmentsJSON) == "" {
		m.ProposedSegmentsJSON = "[]"
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	if m.DiscoveredAt.IsZero() {
		m.DiscoveredAt = now
	} else {
		m.DiscoveredAt = m.DiscoveredAt.UTC().Truncate(time.Millisecond)
	}
	if m.PlayedAt.IsZero() {
		m.PlayedAt = m.DiscoveredAt
	} else {
		m.PlayedAt = m.PlayedAt.UTC().Truncate(time.Millisecond)
	}
	m.UpdatedAt = now
	if m.JobID != nil {
		id := *m.JobID
		m.JobID = &id
	}
	return m, nil
}

func normalizeAutopilotFilter(filter autopilot.ListFilter) (autopilot.ListFilter, error) {
	filter.Status = strings.TrimSpace(filter.Status)
	if filter.Status != "" && !autopilot.ValidStatus(filter.Status) {
		return autopilot.ListFilter{}, fmt.Errorf("invalid autopilot status %q", filter.Status)
	}
	if filter.Limit <= 0 {
		filter.Limit = autopilot.DefaultListLimit
	}
	if filter.Limit > autopilot.MaxListLimit {
		filter.Limit = autopilot.MaxListLimit
	}
	return filter, nil
}

func copyAutopilotMatch(m autopilot.Match) autopilot.Match {
	if m.JobID != nil {
		id := *m.JobID
		m.JobID = &id
	}
	return m
}
