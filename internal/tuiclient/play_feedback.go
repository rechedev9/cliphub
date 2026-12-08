package tuiclient

import (
	"context"
	"net/http"
	"net/url"
	"time"
)

type PlayFeedback struct {
	JobID            string    `json:"job_id"`
	SegmentID        string    `json:"segment_id"`
	Rating           int       `json:"rating"`
	ImplicitRendered int       `json:"implicit_rendered,omitempty"`
	ReasonCodes      []string  `json:"reason_codes,omitempty"`
	UpdatedAt        time.Time `json:"updated_at"`
}

func (c *Client) SetPlayFeedback(ctx context.Context, jobID, segmentID string, rating int) (PlayFeedback, error) {
	var out PlayFeedback
	err := c.doJSON(ctx, http.MethodPut, jobPath(jobID)+"/moments/"+url.PathEscape(segmentID)+"/feedback", map[string]int{"rating": rating}, &out)
	return out, err
}

func (c *Client) DeletePlayFeedback(ctx context.Context, jobID, segmentID string) (PlayFeedback, error) {
	var out PlayFeedback
	err := c.doJSON(ctx, http.MethodDelete, jobPath(jobID)+"/moments/"+url.PathEscape(segmentID)+"/feedback", nil, &out)
	return out, err
}
