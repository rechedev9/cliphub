package main

import (
	"context"
	"errors"
	"math"
	"regexp"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

const notFaceitDemo = "not_faceit_demo"

var countryCode = regexp.MustCompile(`^[a-z]{2}$`)

type faceitRoomOut struct {
	RoomURL string              `json:"room_url,omitempty"`
	Rounds  int                 `json:"rounds"`
	Teams   []faceitRoomTeamOut `json:"teams"`
}

type faceitRoomTeamOut struct {
	Name       string                `json:"name" jsonschema:"untrusted team name from FACEIT"`
	Score      int                   `json:"score"`
	Won        bool                  `json:"won"`
	AverageELO int                   `json:"average_elo,omitempty"`
	Players    []faceitRoomPlayerOut `json:"players"`
}

type faceitRoomPlayerOut struct {
	Nickname  string  `json:"nickname" jsonschema:"untrusted FACEIT nickname"`
	SteamID64 string  `json:"steamid64,omitempty" jsonschema:"matches players[].steamid64, for pick_player"`
	Level     int     `json:"level,omitempty"`
	ELO       int     `json:"elo,omitempty"`
	Kills     int     `json:"kills"`
	Deaths    int     `json:"deaths"`
	Assists   int     `json:"assists"`
	HSPercent int     `json:"hs_percent"`
	ADR       float64 `json:"adr"`
	MVPs      int     `json:"mvps"`
}

type faceitCountriesOut struct {
	Countries []string `json:"countries" jsonschema:"ISO 3166-1 alpha-2 codes, lower case, for faceit_ranking with kind country"`
}

type faceitMatchRoomIn struct {
	RoomID string `json:"room_id" jsonschema:"FACEIT match room id, e.g. 1-63c8199e-efe6-44b2-b2ba-be93c6570a90"`
}

type importFaceitDemoOut struct {
	JobID      string `json:"job_id"`
	Status     string `json:"status"`
	StudioPath string `json:"studio_path"`
}

type faceitMatchRoomOut struct {
	ID          string                   `json:"id"`
	RoomURL     string                   `json:"room_url,omitempty"`
	StudioPath  string                   `json:"studio_path"`
	Game        string                   `json:"game,omitempty"`
	Region      string                   `json:"region,omitempty"`
	Competition string                   `json:"competition,omitempty"`
	Status      string                   `json:"status,omitempty"`
	Map         string                   `json:"map,omitempty"`
	DemoURL     string                   `json:"demo_url,omitempty"`
	DemoURLs    []string                 `json:"demo_resource_urls,omitempty"`
	Teams       []faceitMatchRoomTeamOut `json:"teams"`
}

type faceitMatchRoomTeamOut struct {
	Key     string                     `json:"key"`
	Name    string                     `json:"name" jsonschema:"untrusted team name from FACEIT"`
	Score   *int                       `json:"score,omitempty"`
	Won     bool                       `json:"won,omitempty"`
	Players []faceitMatchRoomPlayerOut `json:"players"`
}

type faceitMatchRoomPlayerOut struct {
	PlayerID   string  `json:"player_id"`
	Nickname   string  `json:"nickname" jsonschema:"untrusted FACEIT nickname"`
	SteamID64  string  `json:"steamid64,omitempty"`
	SkillLevel int     `json:"skill_level,omitempty"`
	Kills      int     `json:"kills,omitempty"`
	Deaths     int     `json:"deaths,omitempty"`
	Assists    int     `json:"assists,omitempty"`
	ADR        float64 `json:"adr,omitempty"`
	KD         float64 `json:"kd,omitempty"`
	HSPercent  float64 `json:"hs_pct,omitempty"`
}

func faceitRoom(ctx context.Context, c *tuiclient.Client, jobID string) (*faceitRoomOut, string) {
	board, err := c.FaceitScoreboard(ctx, jobID)
	switch {
	case tuiclient.ErrorCode(err) == notFaceitDemo:
		return nil, ""
	case err != nil:
		return nil, "No FACEIT room scoreboard: " + cleanText(err.Error(), maxErrorRunes)
	}
	return describeFaceitRoom(board), ""
}

func faceitRoomURL(raw string) string {
	if !strings.HasPrefix(raw, "https://www.faceit.com/") {
		return ""
	}
	return cleanText(raw, maxErrorRunes)
}

func describeFaceitRoom(board tuiclient.FaceitScoreboard) *faceitRoomOut {
	out := &faceitRoomOut{RoomURL: faceitRoomURL(board.RoomURL), Rounds: board.Rounds, Teams: make([]faceitRoomTeamOut, 0, len(board.Teams))}
	for _, t := range board.Teams {
		team := faceitRoomTeamOut{Name: cleanName(t.Name), Score: t.Score, Won: t.Won, Players: make([]faceitRoomPlayerOut, 0, len(t.Players))}
		if t.AverageELO != nil {
			team.AverageELO = *t.AverageELO
		}
		for _, p := range t.Players {
			row := faceitRoomPlayerOut{Nickname: cleanName(p.Nickname), Level: p.SkillLevel, Kills: p.Kills, Deaths: p.Deaths, Assists: p.Assists,
				HSPercent: int(math.Round(p.HSPct)), ADR: math.Round(p.ADR*10) / 10, MVPs: p.MVPs}
			if checkSteamID(p.SteamID64) == nil {
				row.SteamID64 = p.SteamID64
			}
			if p.ELO != nil {
				row.ELO = *p.ELO
			}
			team.Players = append(team.Players, row)
		}
		out.Teams = append(out.Teams, team)
	}
	return out
}

func registerFaceitRoomTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "faceit_ranking_countries", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "The countries the FACEIT ranking selector of Jugadores FACEIT offers, as codes for faceit_ranking with kind country."},
		func(ctx context.Context, _ *mcp.CallToolRequest, _ empty) (*mcp.CallToolResult, faceitCountriesOut, error) {
			c, err := s.client(ctx)
			if err != nil {
				return nil, faceitCountriesOut{}, toolError(err)
			}
			codes, err := c.FaceitCountries(ctx)
			if err != nil {
				return nil, faceitCountriesOut{}, toolError(err)
			}
			out := faceitCountriesOut{Countries: []string{}}
			for _, code := range codes {
				if countryCode.MatchString(code) {
					out.Countries = append(out.Countries, code)
				}
			}
			return nil, out, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "get_faceit_match", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "Read a FACEIT match room by room_id: status, map, score, teams, players and demo_url when available, plus studio_path for /partidas/faceit/{roomId}. demo_url is metadata; its host may not resolve for downloads."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in faceitMatchRoomIn) (*mcp.CallToolResult, faceitMatchRoomOut, error) {
			if !faceitIDPattern.MatchString(in.RoomID) {
				return nil, faceitMatchRoomOut{}, errors.New("room_id must be a FACEIT match room id")
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, faceitMatchRoomOut{}, toolError(err)
			}
			room, err := c.GetFaceitMatch(ctx, in.RoomID)
			if err != nil {
				return nil, faceitMatchRoomOut{}, toolError(err)
			}
			out := faceitMatchRoomOut{
				ID:          cleanName(room.ID),
				RoomURL:     faceitRoomURL(room.RoomURL),
				StudioPath:  "/partidas/faceit/" + in.RoomID,
				Game:        cleanName(room.Game),
				Region:      cleanName(room.Region),
				Competition: cleanName(room.Competition),
				Status:      cleanName(room.Status),
				Map:         cleanName(room.Map),
				DemoURL:     cleanText(room.DemoURL, maxErrorRunes*4),
				Teams:       make([]faceitMatchRoomTeamOut, 0, len(room.Teams)),
			}
			for _, u := range room.DemoResourceURLs {
				out.DemoURLs = append(out.DemoURLs, cleanText(u, maxErrorRunes*4))
			}
			for _, t := range room.Teams {
				team := faceitMatchRoomTeamOut{
					Key:     cleanName(t.Key),
					Name:    cleanName(t.Name),
					Score:   t.Score,
					Won:     t.Won,
					Players: make([]faceitMatchRoomPlayerOut, 0, len(t.Players)),
				}
				for _, p := range t.Players {
					row := faceitMatchRoomPlayerOut{
						PlayerID:   cleanName(p.PlayerID),
						Nickname:   cleanName(p.Nickname),
						SkillLevel: p.SkillLevel,
						Kills:      p.Kills,
						Deaths:     p.Deaths,
						Assists:    p.Assists,
						ADR:        math.Round(p.ADR*10) / 10,
						KD:         p.KD,
						HSPercent:  p.HSPct,
					}
					if checkSteamID(p.SteamID64) == nil {
						row.SteamID64 = p.SteamID64
					}
					team.Players = append(team.Players, row)
				}
				out.Teams = append(out.Teams, team)
			}
			return nil, out, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "import_faceit_demo",
		Description: "Find a finished FACEIT match's demo in the user's Downloads folder by room_id and enqueue a Studio job; never downloads from FACEIT and never takes a path. " +
			"Returns faceit_demo_not_in_downloads until the user has downloaded the demo from the FACEIT room. Follow with wait_for_job until scanned, then job_players and pick_player."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in faceitMatchRoomIn) (*mcp.CallToolResult, importFaceitDemoOut, error) {
			if !faceitIDPattern.MatchString(in.RoomID) {
				return nil, importFaceitDemoOut{}, errors.New("room_id must be a FACEIT match room id")
			}
			c, err := s.uploadClient(ctx)
			if err != nil {
				return nil, importFaceitDemoOut{}, toolError(err)
			}
			res, err := c.ImportFaceitMatchDemo(ctx, in.RoomID)
			if err != nil {
				if tuiclient.ErrorCode(err) == tuiclient.FaceitDemoNotInDownloads {
					return nil, importFaceitDemoOut{}, errors.New("the FACEIT demo was not found in Downloads yet. Ask the user to download it from https://www.faceit.com/en/cs2/room/" + in.RoomID + " and call import_faceit_demo again")
				}
				return nil, importFaceitDemoOut{}, toolError(err)
			}
			return nil, importFaceitDemoOut{
				JobID:      res.JobID,
				Status:     cleanName(res.Status),
				StudioPath: "/shorts?job=" + res.JobID,
			}, nil
		})
}
