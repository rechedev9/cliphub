package tuiclient

import (
	"bytes"
	"context"
	"net/http"
	"net/url"

	"github.com/google/uuid"
)

type CoverCandidate struct {
	Index       int     `json:"index"`
	Tick        int     `json:"tick"`
	TimeSeconds float64 `json:"time_seconds"`
	Weapon      string  `json:"weapon,omitempty"`
	Victim      string  `json:"victim,omitempty"`
	Headshot    bool    `json:"headshot,omitempty"`
	Wallbang    bool    `json:"wallbang,omitempty"`
	ClutchVs    int     `json:"clutch_vs,omitempty"`
	ClutchWon   bool    `json:"clutch_won,omitempty"`
}

type CoverCandidates struct {
	JobID               uuid.UUID        `json:"job_id"`
	Variant             string           `json:"variant"`
	Name                string           `json:"name"`
	HasCover            bool             `json:"has_cover"`
	SelectedIndex       *int             `json:"selected_index,omitempty"`
	SelectedTimeSeconds *float64         `json:"selected_time_seconds,omitempty"`
	CoverUpdatedAt      string           `json:"cover_updated_at,omitempty"`
	Candidates          []CoverCandidate `json:"candidates"`
}

type SelectRenderCoverRequest struct {
	Name        string   `json:"name"`
	KillIndex   *int     `json:"kill_index,omitempty"`
	TimeSeconds *float64 `json:"time_seconds,omitempty"`
}

func (c *Client) ExportThumbnail(ctx context.Context, id, variant, name string) ([]byte, error) {
	var buf bytes.Buffer
	path := renderPath(id, variant) + "/covers/" + url.PathEscape(name) + "/thumbnail"
	if _, err := c.stream(ctx, path, &buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (c *Client) ListCoverCandidates(ctx context.Context, id, variant, name string) (CoverCandidates, error) {
	var out CoverCandidates
	path := renderPath(id, variant) + "/covers/" + url.PathEscape(name) + "/candidates"
	err := c.getJSON(ctx, path, &out)
	return out, err
}

func (c *Client) SelectRenderCover(ctx context.Context, id, variant string, req SelectRenderCoverRequest) (CoverCandidates, error) {
	var out CoverCandidates
	path := renderPath(id, variant) + "/covers/select"
	err := c.doJSON(ctx, http.MethodPost, path, req, &out)
	return out, err
}
