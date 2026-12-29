package tuiclient

import (
	"context"
	"net/http"
	"net/url"
)

type FaceitDemoImportResult struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	JobID  string `json:"job_id"`
}

func (c *Client) ImportFaceitMatchDemo(ctx context.Context, roomID string) (FaceitDemoImportResult, error) {
	var out FaceitDemoImportResult
	err := c.doJSON(ctx, http.MethodPost, "/api/faceit/matches/"+url.PathEscape(roomID)+"/import", map[string]any{}, &out)
	if out.JobID == "" {
		out.JobID = out.ID
	}
	return out, err
}
