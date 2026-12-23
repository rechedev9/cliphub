package community

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/rechedev9/cliphub/internal/feedback"
)

func (c *Client) SubmitFeedback(ctx context.Context, sub feedback.Submission) (feedback.Receipt, error) {
	payload, err := feedback.Encode(sub)
	if err != nil {
		return feedback.Receipt{}, err
	}
	req, err := c.request(ctx, http.MethodPost, "/v1/feedback", payload)
	if err != nil {
		return feedback.Receipt{}, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return feedback.Receipt{}, fmt.Errorf("community: submit feedback: %w", err)
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusTooManyRequests:
		return feedback.Receipt{}, feedback.ErrRateLimited
	case http.StatusInsufficientStorage:
		return feedback.Receipt{}, feedback.ErrInboxFull
	}
	body, err := readBody(resp, maxResponseBytes)
	if err != nil {
		return feedback.Receipt{}, err
	}
	var out feedback.Receipt
	if err := json.Unmarshal(body, &out); err != nil {
		return feedback.Receipt{}, fmt.Errorf("community: decode feedback receipt: %w", err)
	}
	return out, nil
}
