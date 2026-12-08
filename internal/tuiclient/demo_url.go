package tuiclient

import (
	"context"
	"net/http"
)

type DemoURLImportRequest struct {
	URL           string `json:"url"`
	TargetSteamID string `json:"target_steamid,omitempty"`
	SeriesID      string `json:"series_id,omitempty"`
}

type DemoURLImportResult struct {
	JobID    string `json:"id"`
	Status   string `json:"status"`
	FileName string `json:"file_name"`
}

func (c *Client) ImportDemoURL(ctx context.Context, req DemoURLImportRequest) (DemoURLImportResult, error) {
	var out DemoURLImportResult
	err := c.doJSON(ctx, http.MethodPost, "/api/demos/import-url", req, &out)
	return out, err
}
