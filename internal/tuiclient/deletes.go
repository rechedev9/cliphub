package tuiclient

import (
	"context"
	"net/http"
	"net/url"
)

// DeleteRenderVideo removes one finished video with its cover and caption.
func (c *Client) DeleteRenderVideo(ctx context.Context, jobID, variant, name string) error {
	return c.doJSON(ctx, http.MethodDelete, jobPath(jobID)+"/renders/"+url.PathEscape(variant)+"/videos/"+url.PathEscape(name), nil, nil)
}

type CancelJobResult struct {
	Cancelled bool     `json:"cancelled"`
	Stopped   bool     `json:"stopped"`
	Job       bool     `json:"job"`
	Renders   []string `json:"renders,omitempty"`
}

func (c *Client) CancelJob(ctx context.Context, jobID string) (CancelJobResult, error) {
	var out CancelJobResult
	err := c.doJSON(ctx, http.MethodPost, jobPath(jobID)+"/cancel", nil, &out)
	return out, err
}

func (c *Client) CancelStreamJob(ctx context.Context, id string) (CancelJobResult, error) {
	var out CancelJobResult
	err := c.doJSON(ctx, http.MethodPost, "/api/stream-jobs/"+url.PathEscape(id)+"/cancel", nil, &out)
	return out, err
}

type RetryJobResult struct {
	Status string `json:"status"`
}

func (c *Client) RetryJob(ctx context.Context, jobID string) (RetryJobResult, error) {
	var out RetryJobResult
	err := c.doJSON(ctx, http.MethodPost, jobPath(jobID)+"/retry", nil, &out)
	return out, err
}

// DeleteStreamJob removes a stream with its source and every render.
func (c *Client) DeleteStreamJob(ctx context.Context, id string) error {
	return c.doJSON(ctx, http.MethodDelete, "/api/stream-jobs/"+url.PathEscape(id), nil, nil)
}

// DeleteStreamVideo removes one rendered stream clip.
func (c *Client) DeleteStreamVideo(ctx context.Context, id, variant, clipID string) error {
	return c.doJSON(ctx, http.MethodDelete, "/api/stream-jobs/"+url.PathEscape(id)+"/renders/"+url.PathEscape(variant)+"/videos/"+url.PathEscape(clipID), nil, nil)
}
