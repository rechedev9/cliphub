package tuiclient

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// FaceitPlayer is a FACEIT CS2 account.
type FaceitPlayer struct {
	ID         string    `json:"id"`
	Nickname   string    `json:"nickname"`
	SteamID64  string    `json:"steam_id64"`
	ProfileURL string    `json:"profile_url"`
	Country    string    `json:"country"`
	Region     string    `json:"region"`
	SkillLevel int       `json:"skill_level"`
	ELO        int       `json:"elo"`
	FollowedAt time.Time `json:"followed_at"`
}

// LookupFaceitPlayer finds a FACEIT account by nickname or profile URL.
func (c *Client) LookupFaceitPlayer(ctx context.Context, nickname string) (FaceitPlayer, error) {
	var out struct {
		Player FaceitPlayer `json:"player"`
	}
	err := c.getJSON(ctx, "/api/faceit/players"+query(map[string]string{"nickname": nickname}), &out)
	return out.Player, err
}

// FaceitMatch is one recent FACEIT match of a player.
type FaceitMatch struct {
	ID          string    `json:"id"`
	RoomURL     string    `json:"room_url"`
	FinishedAt  time.Time `json:"finished_at"`
	Competition string    `json:"competition"`
	Score       struct {
		For     int `json:"for"`
		Against int `json:"against"`
	} `json:"score"`
	Stats *struct {
		Map              string  `json:"map"`
		Result           string  `json:"result"`
		Kills            int     `json:"kills"`
		Deaths           int     `json:"deaths"`
		Assists          int     `json:"assists"`
		ADR              float64 `json:"adr"`
		HeadshotsPercent float64 `json:"headshots_percent"`
	} `json:"stats"`
}

// FaceitMatches returns a player's recent FACEIT matches, newest first.
func (c *Client) FaceitMatches(ctx context.Context, playerID string, limit int) ([]FaceitMatch, error) {
	var out struct {
		Matches []FaceitMatch `json:"matches"`
	}
	err := c.getJSON(ctx, "/api/faceit/players/"+url.PathEscape(playerID)+"/matches"+query(map[string]string{"limit": strconv.Itoa(limit)}), &out)
	return out.Matches, err
}

// FaceitFollows is the Seguidos list of Jugadores FACEIT.
type FaceitFollows struct {
	Enabled bool           `json:"enabled"`
	Players []FaceitPlayer `json:"players"`
}

// ListFaceitFollows returns the followed FACEIT players.
func (c *Client) ListFaceitFollows(ctx context.Context) (FaceitFollows, error) {
	var out FaceitFollows
	err := c.getJSON(ctx, "/api/faceit/followed", &out)
	return out, err
}

// FollowFaceitPlayer adds a FACEIT account, by nickname or profile URL, to the list.
func (c *Client) FollowFaceitPlayer(ctx context.Context, nickname string) (FaceitPlayer, error) {
	var out struct {
		Player FaceitPlayer `json:"player"`
	}
	err := c.doJSON(ctx, http.MethodPost, "/api/faceit/followed", map[string]string{"nickname": nickname}, &out)
	return out.Player, err
}

// UnfollowFaceitPlayer removes a player from the list.
func (c *Client) UnfollowFaceitPlayer(ctx context.Context, playerID string) error {
	return c.doJSON(ctx, http.MethodDelete, "/api/faceit/followed/"+url.PathEscape(playerID), nil, nil)
}

// FaceitRankingRequest is one page of a country, region or zone ranking.
type FaceitRankingRequest struct {
	Kind   string
	Code   string
	Offset int
	Limit  int
}

// FaceitRankedPlayer is one place of a FACEIT ranking.
type FaceitRankedPlayer struct {
	Rank       int    `json:"rank"`
	ID         string `json:"id"`
	Nickname   string `json:"nickname"`
	Country    string `json:"country"`
	Region     string `json:"region"`
	SkillLevel int    `json:"skill_level"`
	ELO        int    `json:"elo"`
	ProfileURL string `json:"profile_url"`
}

// FaceitRanking is a page of a ranking and when Studio read it from FACEIT.
type FaceitRanking struct {
	Kind      string               `json:"kind"`
	Code      string               `json:"code"`
	Total     int                  `json:"total"`
	FetchedAt time.Time            `json:"fetched_at"`
	Stale     bool                 `json:"stale"`
	StaleCode string               `json:"stale_code"`
	Players   []FaceitRankedPlayer `json:"players"`
}

// FaceitRanking returns a page of the FACEIT top 100 of a country, region or zone.
func (c *Client) FaceitRanking(ctx context.Context, req FaceitRankingRequest) (FaceitRanking, error) {
	params := map[string]string{"kind": req.Kind, "code": req.Code, "offset": strconv.Itoa(req.Offset)}
	if req.Limit > 0 {
		params["limit"] = strconv.Itoa(req.Limit)
	}
	var out FaceitRanking
	err := c.getJSON(ctx, "/api/faceit/rankings"+query(params), &out)
	return out, err
}

// LinkPlayerFaceit looks a library player's SteamID64 up on FACEIT and stores the account.
func (c *Client) LinkPlayerFaceit(ctx context.Context, steamID string) (LibraryPlayer, error) {
	var out LibraryPlayer
	err := c.doJSON(ctx, http.MethodPost, "/api/library/players/"+url.PathEscape(steamID)+"/faceit", nil, &out)
	return out, err
}

// PracticeSpot is one position CS2 opens on: feet position, pitch and yaw, and
// the grenade to hand the player.
type PracticeSpot struct {
	Label   string     `json:"label"`
	Pos     [3]float64 `json:"pos"`
	Ang     [2]float64 `json:"ang"`
	Grenade string     `json:"grenade,omitempty"`
}

// PracticeLaunch is the outcome of opening a practice session.
type PracticeLaunch struct {
	Launched       bool   `json:"launched"`
	AlreadyRunning bool   `json:"already_running"`
	ExecCommand    string `json:"exec_command"`
	NextKey        string `json:"next_key"`
	Spots          []struct {
		Label string `json:"label"`
		Alias string `json:"alias"`
		Key   string `json:"key"`
	} `json:"spots"`
}

// LaunchPractice opens CS2 on a local practice server standing on the spots.
func (c *Client) LaunchPractice(ctx context.Context, mapName string, spots []PracticeSpot) (PracticeLaunch, error) {
	var out PracticeLaunch
	err := c.doJSON(ctx, http.MethodPost, "/api/practice/launch", map[string]any{"map": mapName, "spots": spots}, &out)
	return out, err
}

// BotReplayRequest is one library round and the side the user plays in it.
type BotReplayRequest struct {
	MatchID        string `json:"-"`
	Round          int    `json:"-"`
	Side           string `json:"side"`
	ReplaceSteamID string `json:"replace_steamid,omitempty"`
}

// BotReplay is the outcome of "Practicar contra esta ronda".
type BotReplay struct {
	PracticeLaunch
	Map     string `json:"map"`
	Round   int    `json:"round"`
	Side    string `json:"side"`
	BotSide string `json:"bot_side"`
	Keys    struct {
		Prepare string `json:"prepare"`
		Restart string `json:"restart"`
		Next    string `json:"next"`
		Start   string `json:"start"`
		Base    string `json:"base"`
	} `json:"keys"`
	Bots []struct {
		Name  string `json:"name"`
		Index int    `json:"index"`
	} `json:"bots"`
	Starts []struct {
		Name      string `json:"name"`
		SteamID64 string `json:"steamid64"`
	} `json:"starts"`
	Current int `json:"current"`
	Moments []struct {
		Seconds float64  `json:"seconds"`
		Label   string   `json:"label"`
		Notes   []string `json:"notes"`
	} `json:"moments"`
	Lineups []struct {
		Seconds float64 `json:"seconds"`
		Kind    string  `json:"kind"`
		Player  string  `json:"player"`
		Key     string  `json:"key"`
	} `json:"lineups"`
	Limits []string `json:"limits"`
}

// LaunchBotReplay opens CS2 with bots standing where the other side stood in a library round.
func (c *Client) LaunchBotReplay(ctx context.Context, req BotReplayRequest) (BotReplay, error) {
	var out BotReplay
	path := "/api/library/matches/" + url.PathEscape(req.MatchID) + "/tactical/rounds/" + strconv.Itoa(req.Round) + "/bot-replay"
	err := c.doJSON(ctx, http.MethodPost, path, req, &out)
	return out, err
}

type FaceitMatchRoom struct {
	ID               string                `json:"id"`
	RoomURL          string                `json:"room_url"`
	Game             string                `json:"game,omitempty"`
	Region           string                `json:"region,omitempty"`
	Competition      string                `json:"competition,omitempty"`
	Status           string                `json:"status,omitempty"`
	Map              string                `json:"map,omitempty"`
	StartedAt        time.Time             `json:"started_at,omitempty"`
	FinishedAt       time.Time             `json:"finished_at,omitempty"`
	DemoURL          string                `json:"demo_url,omitempty"`
	DemoResourceURLs []string              `json:"demo_resource_urls"`
	Teams            []FaceitMatchRoomTeam `json:"teams"`
}

type FaceitMatchRoomTeam struct {
	Key     string                  `json:"key"`
	Name    string                  `json:"name"`
	Score   *int                    `json:"score,omitempty"`
	Won     bool                    `json:"won,omitempty"`
	Players []FaceitMatchRoomPlayer `json:"players"`
}

type FaceitMatchRoomPlayer struct {
	PlayerID   string  `json:"player_id"`
	Nickname   string  `json:"nickname"`
	SteamID64  string  `json:"steam_id64,omitempty"`
	Avatar     string  `json:"avatar,omitempty"`
	SkillLevel int     `json:"skill_level,omitempty"`
	Kills      int     `json:"kills,omitempty"`
	Deaths     int     `json:"deaths,omitempty"`
	Assists    int     `json:"assists,omitempty"`
	ADR        float64 `json:"adr,omitempty"`
	KD         float64 `json:"kd,omitempty"`
	HSPct      float64 `json:"hs_pct,omitempty"`
}

func (c *Client) GetFaceitMatch(ctx context.Context, roomID string) (FaceitMatchRoom, error) {
	var out struct {
		Match FaceitMatchRoom `json:"match"`
	}
	err := c.getJSON(ctx, "/api/faceit/matches/"+url.PathEscape(roomID), &out)
	return out.Match, err
}
