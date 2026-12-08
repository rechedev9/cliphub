package faceit

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

type MatchRoom struct {
	ID               string          `json:"id"`
	RoomURL          string          `json:"room_url"`
	Game             string          `json:"game,omitempty"`
	Region           string          `json:"region,omitempty"`
	Competition      string          `json:"competition,omitempty"`
	Status           string          `json:"status,omitempty"`
	Map              string          `json:"map,omitempty"`
	StartedAt        time.Time       `json:"started_at,omitempty"`
	FinishedAt       time.Time       `json:"finished_at,omitempty"`
	DemoURL          string          `json:"demo_url,omitempty"`
	DemoResourceURLs []string        `json:"demo_resource_urls"`
	Teams            []MatchRoomTeam `json:"teams"`
}

type MatchRoomTeam struct {
	Key     string            `json:"key"`
	Name    string            `json:"name"`
	Score   *int              `json:"score,omitempty"`
	Won     bool              `json:"won,omitempty"`
	Players []MatchRoomPlayer `json:"players"`
}

type MatchRoomPlayer struct {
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

type apiMatchRoom struct {
	MatchID         string                    `json:"match_id"`
	Game            string                    `json:"game"`
	Region          string                    `json:"region"`
	CompetitionName string                    `json:"competition_name"`
	Status          string                    `json:"status"`
	StartedAt       int64                     `json:"started_at"`
	FinishedAt      int64                     `json:"finished_at"`
	DemoURLs        []string                  `json:"demo_url"`
	Instances       []apiInstance             `json:"instances"`
	Voting          apiMatchRoomVoting        `json:"voting"`
	Teams           map[string]apiRoomFaction `json:"teams"`
	Results         apiResults                `json:"results"`
}

type apiMatchRoomVoting struct {
	Map struct {
		Pick []string `json:"pick"`
	} `json:"map"`
}

type apiRoomFaction struct {
	FactionID string          `json:"faction_id"`
	Name      string          `json:"name"`
	Roster    []apiRoomPlayer `json:"roster"`
}

type apiRoomPlayer struct {
	PlayerID       string `json:"player_id"`
	Nickname       string `json:"nickname"`
	Avatar         string `json:"avatar"`
	GamePlayerID   string `json:"game_player_id"`
	GameSkillLevel int    `json:"game_skill_level"`
}

func (c *Client) MatchRoom(ctx context.Context, matchID string) (MatchRoom, error) {
	if c == nil || c.apiKey == "" {
		return MatchRoom{}, ErrNotConfigured
	}
	matchID = strings.TrimSpace(matchID)
	if !validIdentifier(matchID) {
		return MatchRoom{}, ErrMatchNotFound
	}
	endpoint := "/matches/" + url.PathEscape(matchID)
	var raw apiMatchRoom
	if err := c.getJSON(ctx, endpoint, nil, &raw); err != nil {
		var apiErr *APIError
		if errors.As(err, &apiErr) && apiErr.StatusCode == http.StatusNotFound {
			return MatchRoom{}, ErrMatchNotFound
		}
		return MatchRoom{}, fmt.Errorf("match %s: %w", matchID, err)
	}

	var stats apiMatchStatsResponse
	_ = c.getJSON(ctx, endpoint+"/stats", nil, &stats)

	room := buildMatchRoom(matchID, raw, stats, c.apiKey)
	if roomContainsCredential(room, c.apiKey) {
		return MatchRoom{}, ErrInvalidResponse
	}
	return room, nil
}

func buildMatchRoom(matchID string, raw apiMatchRoom, stats apiMatchStatsResponse, credential string) MatchRoom {
	id := strings.TrimSpace(raw.MatchID)
	if id == "" {
		id = matchID
	}
	demoURLs := collectMatchDemoURLs(raw.DemoURLs, raw.Instances, credential)
	demoURL := ""
	if len(demoURLs) > 0 {
		demoURL = demoURLs[0]
	}

	pickedMap := ""
	if len(raw.Voting.Map.Pick) > 0 {
		pickedMap = strings.TrimSpace(raw.Voting.Map.Pick[0])
	}

	statsRound := matchStatsRound(stats, pickedMap)
	if pickedMap == "" && statsRound != nil {
		pickedMap = statsRound.RoundStats["Map"].string()
	}

	room := MatchRoom{
		ID:               id,
		RoomURL:          canonicalRoomURL(id),
		Game:             strings.TrimSpace(raw.Game),
		Region:           strings.TrimSpace(raw.Region),
		Competition:      strings.TrimSpace(raw.CompetitionName),
		Status:           strings.ToUpper(strings.TrimSpace(raw.Status)),
		Map:              pickedMap,
		DemoURL:          demoURL,
		DemoResourceURLs: demoURLs,
		Teams:            buildRoomTeams(raw, statsRound),
	}
	if raw.StartedAt > 0 {
		room.StartedAt = time.Unix(raw.StartedAt, 0).UTC()
	}
	if raw.FinishedAt > 0 {
		room.FinishedAt = time.Unix(raw.FinishedAt, 0).UTC()
	}
	return room
}

func collectMatchDemoURLs(direct []string, instances []apiInstance, credential string) []string {
	seen := make(map[string]struct{})
	add := func(raw string) {
		if credential != "" && strings.Contains(raw, credential) {
			return
		}
		if cleaned, ok := cleanDemoResourceURL(raw); ok {
			seen[cleaned] = struct{}{}
		}
	}
	for _, raw := range direct {
		add(raw)
	}
	for _, instance := range instances {
		for _, raw := range instance.Demos {
			add(raw)
		}
	}
	out := make([]string, 0, len(seen))
	for entry := range seen {
		out = append(out, entry)
	}
	sort.Strings(out)
	return out
}

type apiStatsRound struct {
	RoundStats map[string]statValue `json:"round_stats"`
	Teams      []struct {
		TeamID    string               `json:"team_id"`
		TeamStats map[string]statValue `json:"team_stats"`
		Players   []struct {
			PlayerID    string               `json:"player_id"`
			Nickname    string               `json:"nickname"`
			PlayerStats map[string]statValue `json:"player_stats"`
		} `json:"players"`
	} `json:"teams"`
}

func matchStatsRound(stats apiMatchStatsResponse, mapName string) *apiStatsRound {
	if len(stats.Rounds) == 0 {
		return nil
	}
	for i := range stats.Rounds {
		if mapName == "" || strings.EqualFold(stats.Rounds[i].RoundStats["Map"].string(), mapName) {
			r := apiStatsRound(stats.Rounds[i])
			return &r
		}
	}
	r := apiStatsRound(stats.Rounds[0])
	return &r
}

func buildRoomTeams(raw apiMatchRoom, statsRound *apiStatsRound) []MatchRoomTeam {
	keys := make([]string, 0, len(raw.Teams))
	for key := range raw.Teams {
		keys = append(keys, key)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i] == "faction1" {
			return true
		}
		if keys[j] == "faction1" {
			return false
		}
		if keys[i] == "faction2" {
			return true
		}
		if keys[j] == "faction2" {
			return false
		}
		return keys[i] < keys[j]
	})

	playerStats := make(map[string]map[string]statValue)
	teamScoreByID := make(map[string]int)
	teamWonByID := make(map[string]bool)
	rounds := 0
	if statsRound != nil {
		rounds = statsRound.RoundStats["Rounds"].int()
		for _, t := range statsRound.Teams {
			if t.TeamID != "" {
				teamScoreByID[t.TeamID] = t.TeamStats["Final Score"].int()
				teamWonByID[t.TeamID] = t.TeamStats["Team Win"].int() == 1
			}
			for _, p := range t.Players {
				playerStats[p.PlayerID] = p.PlayerStats
			}
		}
	}

	teams := make([]MatchRoomTeam, 0, len(keys))
	for _, key := range keys {
		faction := raw.Teams[key]
		name := strings.TrimSpace(faction.Name)
		if name == "" {
			name = key
		}
		var scorePtr *int
		if score, ok := raw.Results.Score[key]; ok {
			s := score
			scorePtr = &s
		} else if faction.FactionID != "" {
			if score, ok := teamScoreByID[faction.FactionID]; ok {
				s := score
				scorePtr = &s
			}
		}
		won := raw.Results.Winner != "" && raw.Results.Winner == key
		if !won && faction.FactionID != "" {
			won = teamWonByID[faction.FactionID]
		}
		players := make([]MatchRoomPlayer, 0, len(faction.Roster))
		for _, p := range faction.Roster {
			player := MatchRoomPlayer{
				PlayerID:   p.PlayerID,
				Nickname:   p.Nickname,
				SteamID64:  p.GamePlayerID,
				Avatar:     cleanAvatarURL(p.Avatar),
				SkillLevel: p.GameSkillLevel,
			}
			if s, ok := playerStats[p.PlayerID]; ok {
				kills := s["Kills"].int()
				deaths := s["Deaths"].int()
				headshots := s["Headshots"].int()
				kd := s["K/D Ratio"].float()
				if deaths > 0 {
					kd = roundTo(float64(kills)/float64(deaths), 2)
				}
				hsPct := s["Headshots %"].float()
				if kills > 0 {
					hsPct = roundTo(100*float64(headshots)/float64(kills), 1)
				}
				player.Kills = kills
				player.Deaths = deaths
				player.Assists = s["Assists"].int()
				player.ADR = s["ADR"].float()
				if rounds > 0 && player.ADR == 0 {
					player.ADR = s["ADR"].float()
				}
				player.KD = kd
				player.HSPct = hsPct
			}
			players = append(players, player)
		}
		teams = append(teams, MatchRoomTeam{
			Key:     key,
			Name:    name,
			Score:   scorePtr,
			Won:     won,
			Players: players,
		})
	}
	return teams
}

func roomContainsCredential(room MatchRoom, credential string) bool {
	if credential == "" {
		return false
	}
	body, err := json.Marshal(room)
	return err != nil || bytes.Contains(body, []byte(credential))
}
