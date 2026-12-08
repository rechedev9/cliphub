package autopilot

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

const (
	SourceSteam  = "steam"
	SourceFaceit = "faceit"

	StatusNew       = "new"
	StatusImported  = "imported"
	StatusDismissed = "dismissed"

	DefaultListLimit = 50
	MaxListLimit     = 200
)

var ErrNotFound = errors.New("autopilot match not found")

type Match struct {
	ID                   uuid.UUID  `json:"id"`
	Source               string     `json:"source"`
	ExternalID           string     `json:"external_id"`
	PlayerName           string     `json:"player_name,omitempty"`
	Map                  string     `json:"map,omitempty"`
	PlayedAt             time.Time  `json:"played_at"`
	ShareCode            string     `json:"share_code,omitempty"`
	FaceitRoomURL        string     `json:"faceit_room_url,omitempty"`
	Status               string     `json:"status"`
	JobID                *uuid.UUID `json:"job_id,omitempty"`
	ProposedSegmentsJSON string     `json:"proposed_segments_json,omitempty"`
	DiscoveredAt         time.Time  `json:"discovered_at"`
	UpdatedAt            time.Time  `json:"updated_at"`
}

type ListFilter struct {
	Status string
	Limit  int
}

type Patch struct {
	Status               *string
	JobID                *uuid.UUID
	ClearJobID           bool
	ProposedSegmentsJSON *string
	Map                  *string
	PlayerName           *string
}

func ValidSource(source string) bool {
	return source == SourceSteam || source == SourceFaceit
}

func ValidStatus(status string) bool {
	return status == StatusNew || status == StatusImported || status == StatusDismissed
}
