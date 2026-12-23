package tuiclient

import (
	"context"
	"net/http"

	"github.com/rechedev9/cliphub/internal/feedback"
)

const feedbackPath = "/api/feedback"

type FeedbackMessage struct {
	Kind               string `json:"kind"`
	Message            string `json:"message"`
	Contact            string `json:"contact,omitempty"`
	IncludeDiagnostics bool   `json:"include_diagnostics"`
}

func (c *Client) FeedbackDiagnostics(ctx context.Context) (feedback.Diagnostics, error) {
	var out feedback.Diagnostics
	err := c.getJSON(ctx, feedbackPath+"/diagnostics", &out)
	return out, err
}

func (c *Client) SendFeedback(ctx context.Context, message FeedbackMessage) (feedback.Receipt, error) {
	var out feedback.Receipt
	err := c.doJSON(ctx, http.MethodPost, feedbackPath, message, &out)
	return out, err
}
