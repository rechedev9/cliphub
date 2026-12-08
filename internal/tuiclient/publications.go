package tuiclient

import (
	"context"
	"net/http"
	"net/url"

	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
)

const (
	publicationsPath      = "/api/videos/publications"
	youtubeStatusPath     = "/api/youtube/status"
	youtubeConnectPath    = "/api/youtube/connect"
	youtubeDisconnectPath = "/api/youtube/disconnect"
)

type publicationsListResponse struct {
	Publications []publications.Publication `json:"publications"`
}

func (c *Client) ListVideoPublications(ctx context.Context, filter publications.Filter) ([]publications.Publication, error) {
	path := publicationsPath + query(map[string]string{
		"job_id":     filter.JobID,
		"variant":    filter.Variant,
		"revision":   filter.Revision,
		"segment_id": filter.SegmentID,
		"status":     filter.Status,
	})
	var out publicationsListResponse
	if err := c.getJSON(ctx, path, &out); err != nil {
		return nil, err
	}
	return out.Publications, nil
}

func (c *Client) UpsertVideoPublication(ctx context.Context, pub publications.Publication) (publications.Publication, error) {
	var out publications.Publication
	err := c.doJSON(ctx, http.MethodPost, publicationsPath, pub, &out)
	return out, err
}

func (c *Client) DeleteVideoPublication(ctx context.Context, id string) error {
	return c.doJSON(ctx, http.MethodDelete, publicationsPath+"/"+url.PathEscape(id), nil, nil)
}

func (c *Client) RefreshPublicationStats(ctx context.Context, id string) (publications.Publication, error) {
	var out publications.Publication
	err := c.doJSON(ctx, http.MethodPost, publicationsPath+"/"+url.PathEscape(id)+"/refresh-stats", nil, &out)
	return out, err
}

func (c *Client) GetYouTubeStatus(ctx context.Context) (youtubeoauth.Status, error) {
	var out youtubeoauth.Status
	err := c.getJSON(ctx, youtubeStatusPath, &out)
	return out, err
}

func (c *Client) ConnectYouTube(ctx context.Context, req youtubeoauth.ConnectRequest) (youtubeoauth.ConnectResult, error) {
	var out youtubeoauth.ConnectResult
	err := c.doJSON(ctx, http.MethodPost, youtubeConnectPath, req, &out)
	return out, err
}

func (c *Client) DisconnectYouTube(ctx context.Context) (youtubeoauth.Status, error) {
	var out youtubeoauth.Status
	err := c.doJSON(ctx, http.MethodPost, youtubeDisconnectPath, nil, &out)
	return out, err
}
