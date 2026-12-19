package tuiclient

import (
	"context"
	"net/url"
	"strconv"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

type CinematicQuery struct {
	JobID     string
	Round     int
	SongID    string
	Intensity string
	NoCards   bool
	Counter   bool
}

func (c *Client) GetCinematicPlan(ctx context.Context, q CinematicQuery) (cinematic.Proposal, error) {
	values := url.Values{"cards": {strconv.FormatBool(!q.NoCards)}, "counter": {strconv.FormatBool(q.Counter)}}
	if q.Round > 0 {
		values.Set("round", strconv.Itoa(q.Round))
	}
	if q.SongID != "" {
		values.Set("song_id", q.SongID)
	}
	if q.Intensity != "" {
		values.Set("intensity", q.Intensity)
	}
	var out cinematic.Proposal
	err := c.getJSON(ctx, jobPath(q.JobID)+"/cinematic/plan?"+values.Encode(), &out)
	return out, err
}
