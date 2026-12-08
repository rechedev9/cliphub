package tuiclient

import (
	"bytes"
	"context"
	"net/http"
	"net/url"

	"github.com/rechedev9/cliphub/internal/playercard"
)

// PlayerCard is GET /api/jobs/{id}/player-card: the card catalog and the player a one-player Short
// of the job shows, or why its Shorts cannot carry a card.
type PlayerCard struct {
	Templates []PlayerCardTemplate `json:"templates"`
	Available bool                 `json:"available"`
	Reason    string               `json:"reason,omitempty"`
	Player    *PlayerCardPlayer    `json:"player,omitempty"`
}

// PlayerCardTemplate is one card design of the catalog.
type PlayerCardTemplate struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Needs       []string `json:"needs"`
}

// PlayerCardPlayer is the player on the card; Image is "upload", "faceit" or empty for the initials.
type PlayerCardPlayer struct {
	SteamID64 string `json:"steamid64"`
	Name      string `json:"name"`
	Image     string `json:"image"`
}

// PlayerCard reads the card catalog and the player of one job.
func (c *Client) PlayerCard(ctx context.Context, jobID string) (PlayerCard, error) {
	var out PlayerCard
	err := c.getJSON(ctx, jobPath(jobID)+"/player-card", &out)
	return out, err
}

// SetPlayerCardImage uploads a PNG or JPEG that every card of the job's player shows.
func (c *Client) SetPlayerCardImage(ctx context.Context, jobID, filePath string) error {
	return c.uploadMultipart(ctx, upload{Path: jobPath(jobID) + "/player-card/image", FileField: "image", FilePath: filePath}, nil)
}

// RemovePlayerCardImage puts the job's player back on the FACEIT avatar or the initials.
func (c *Client) RemovePlayerCardImage(ctx context.Context, jobID string) error {
	return c.doJSON(ctx, http.MethodDelete, jobPath(jobID)+"/player-card/image", nil, nil)
}

type PlayerCardRenderOptions struct {
	Template string
	Size     string
	Language string
	SteamID  string
}

func (o PlayerCardRenderOptions) queryString() string {
	return query(map[string]string{
		"template": o.Template,
		"size":     o.Size,
		"language": o.Language,
		"steamid":  o.SteamID,
	})
}

type LibraryPlayerCardOption struct {
	SteamID64 string  `json:"steamid64"`
	Name      string  `json:"name"`
	Team      string  `json:"team,omitempty"`
	Kills     int     `json:"kills"`
	Deaths    int     `json:"deaths"`
	ADR       float64 `json:"adr"`
	Rating    float64 `json:"rating"`
}

type LibraryCardBrand struct {
	ChannelName string `json:"channel_name,omitempty"`
	LogoData    string `json:"logo_data,omitempty"`
}

type LibraryPlayerCard struct {
	MatchID    string                    `json:"match_id"`
	Template   string                    `json:"template"`
	Size       string                    `json:"size"`
	Templates  []PlayerCardTemplate      `json:"templates"`
	Card       playercard.Card           `json:"card"`
	Players    []LibraryPlayerCardOption `json:"players"`
	Image      string                    `json:"image"`
	ImageData  string                    `json:"image_data,omitempty"`
	Brand      *LibraryCardBrand         `json:"brand,omitempty"`
	StudioMark string                    `json:"studio_mark"`
	SVG        string                    `json:"svg"`
}

func (c *Client) PlayerCardPNG(ctx context.Context, jobID string, opts PlayerCardRenderOptions) ([]byte, error) {
	var buf bytes.Buffer
	if _, err := c.stream(ctx, jobPath(jobID)+"/player-card/png"+opts.queryString(), &buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (c *Client) LibraryMatchPlayerCard(ctx context.Context, matchID string, opts PlayerCardRenderOptions) (LibraryPlayerCard, error) {
	var out LibraryPlayerCard
	err := c.getJSON(ctx, "/api/library/matches/"+url.PathEscape(matchID)+"/player-card"+opts.queryString(), &out)
	return out, err
}

func (c *Client) LibraryMatchPlayerCardPNG(ctx context.Context, matchID string, opts PlayerCardRenderOptions) ([]byte, error) {
	var buf bytes.Buffer
	if _, err := c.stream(ctx, "/api/library/matches/"+url.PathEscape(matchID)+"/player-card/png"+opts.queryString(), &buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
