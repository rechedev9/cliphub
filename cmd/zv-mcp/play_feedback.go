package main

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type ratePlayIn struct {
	JobID     string `json:"job_id"`
	SegmentID string `json:"segment_id" jsonschema:"segment id from list_moments"`
	Rating    int    `json:"rating" jsonschema:"1 for thumbs up, -1 for thumbs down, 0 to clear the rating"`
}

type ratePlayOut struct {
	JobID     string   `json:"job_id"`
	SegmentID string   `json:"segment_id"`
	Rating    int      `json:"rating"`
	Reasons   []string `json:"reasons,omitempty"`
}

func registerPlayFeedbackTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "rate_play",
		Description: "Rate a play of a parsed job on this PC (thumbs up 1, thumbs down -1, or 0 to clear), like the thumbs buttons on each play row in Studio. " +
			"Your ratings nudge personal_score on list_moments, auto_pov_summary, generate_shorts_batch and Elegir las mejores across demos within +/-0.15 without altering the base score."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in ratePlayIn) (*mcp.CallToolResult, ratePlayOut, error) {
			if err := checkUUID("job_id", in.JobID); err != nil {
				return nil, ratePlayOut{}, err
			}
			if !segmentIDPattern.MatchString(in.SegmentID) || strings.HasPrefix(in.SegmentID, "death-") {
				return nil, ratePlayOut{}, fmt.Errorf("segment_id must come from list_moments, not %q", cleanName(in.SegmentID))
			}
			if in.Rating < -1 || in.Rating > 1 {
				return nil, ratePlayOut{}, errors.New("rating must be 1, -1, or 0")
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, ratePlayOut{}, toolError(err)
			}
			saved, err := c.SetPlayFeedback(ctx, in.JobID, in.SegmentID, in.Rating)
			if err != nil {
				return nil, ratePlayOut{}, toolError(err)
			}
			return nil, ratePlayOut{
				JobID:     saved.JobID,
				SegmentID: saved.SegmentID,
				Rating:    saved.Rating,
				Reasons:   cleanNames(saved.ReasonCodes),
			}, nil
		})
}
