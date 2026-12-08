package tuiclient

import (
	"context"
	"net/http"
	"strconv"
	"time"
)

const FaceitDemoNotInDownloads = "faceit_demo_not_in_downloads"

type AutopilotSettings struct {
	Enabled             bool `json:"enabled"`
	ScanIntervalMinutes int  `json:"scan_interval_minutes"`
}

type AutopilotMatch struct {
	ID                   string    `json:"id"`
	Source               string    `json:"source"`
	ExternalID           string    `json:"external_id"`
	PlayerName           string    `json:"player_name,omitempty"`
	Map                  string    `json:"map,omitempty"`
	PlayedAt             time.Time `json:"played_at"`
	ShareCode            string    `json:"share_code,omitempty"`
	FaceitRoomURL        string    `json:"faceit_room_url,omitempty"`
	Status               string    `json:"status"`
	JobID                string    `json:"job_id,omitempty"`
	JobStatus            string    `json:"job_status,omitempty"`
	JobFailureReason     string    `json:"job_failure_reason,omitempty"`
	ProposedSegmentsJSON string    `json:"proposed_segments_json,omitempty"`
	ProposedMoments      []Moment  `json:"proposed_moments,omitempty"`
	DiscoveredAt         time.Time `json:"discovered_at"`
	UpdatedAt            time.Time `json:"updated_at"`
}

type AutopilotMatchesResponse struct {
	Matches  []AutopilotMatch  `json:"matches"`
	Settings AutopilotSettings `json:"settings"`
}

type AutopilotScanResponse struct {
	NewCount  int              `json:"new_count"`
	ScannedAt time.Time        `json:"scanned_at"`
	Warnings  []string         `json:"warnings,omitempty"`
	Matches   []AutopilotMatch `json:"matches"`
}

type AutopilotImportResponse struct {
	ID      string         `json:"id"`
	Status  string         `json:"status"`
	JobID   string         `json:"job_id"`
	MatchID string         `json:"matchId,omitempty"`
	Match   AutopilotMatch `json:"match"`
}

func (c *Client) ListAutopilotMatches(ctx context.Context, status string, limit int) (AutopilotMatchesResponse, error) {
	params := map[string]string{}
	if status != "" {
		params["status"] = status
	}
	if limit > 0 {
		params["limit"] = strconv.Itoa(limit)
	}
	var out AutopilotMatchesResponse
	err := c.getJSON(ctx, "/api/autopilot/matches"+query(params), &out)
	return out, err
}

func (c *Client) ScanAutopilotMatches(ctx context.Context) (AutopilotScanResponse, error) {
	var out AutopilotScanResponse
	err := c.doJSON(ctx, http.MethodPost, "/api/autopilot/scan", map[string]any{}, &out)
	return out, err
}

func (c *Client) DismissAutopilotMatch(ctx context.Context, id string) (AutopilotMatch, error) {
	var out AutopilotMatch
	err := c.doJSON(ctx, http.MethodPost, "/api/autopilot/matches/"+id+"/dismiss", map[string]any{}, &out)
	return out, err
}

func (c *Client) ImportAutopilotMatch(ctx context.Context, id, demoPath string) (AutopilotImportResponse, error) {
	body := map[string]string{}
	if demoPath != "" {
		body["demo_path"] = demoPath
	}
	var out AutopilotImportResponse
	err := c.doJSON(ctx, http.MethodPost, "/api/autopilot/matches/"+id+"/import", body, &out)
	return out, err
}

func (c *Client) GetAutopilotSettings(ctx context.Context) (AutopilotSettings, error) {
	var out AutopilotSettings
	err := c.getJSON(ctx, "/api/autopilot/settings", &out)
	return out, err
}

func (c *Client) UpdateAutopilotSettings(ctx context.Context, settings AutopilotSettings) (AutopilotSettings, error) {
	var out AutopilotSettings
	err := c.doJSON(ctx, http.MethodPut, "/api/autopilot/settings", settings, &out)
	return out, err
}
