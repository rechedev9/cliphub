package tuiclient

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicjob"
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

type CinematicStart struct {
	Round     int    `json:"round"`
	SongID    string `json:"song_id,omitempty"`
	Intensity string `json:"intensity,omitempty"`
	Cards     bool   `json:"cards"`
	Counter   bool   `json:"counter"`

	Preview *cinematicjob.Stretch `json:"preview,omitempty"`
}

func (c *Client) StartCinematic(ctx context.Context, id string, req CinematicStart) (cinematicjob.Document, error) {
	var out cinematicjob.Document
	err := c.doJSON(ctx, http.MethodPost, jobPath(id)+"/cinematic", req, &out)
	return out, err
}

func (c *Client) GetCinematic(ctx context.Context, id string) (cinematicjob.Document, error) {
	var out cinematicjob.Document
	err := c.getJSON(ctx, jobPath(id)+"/cinematic", &out)
	return out, err
}

func (c *Client) DeleteCinematicVideo(ctx context.Context, id string, round int) error {
	return c.doJSON(ctx, http.MethodDelete, jobPath(id)+"/cinematic/videos/"+strconv.Itoa(round), nil, nil)
}
