package main

import (
	"context"
	"errors"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type listAutopilotIn struct {
	Status string `json:"status,omitempty" jsonschema:"optional status filter: new, imported, or dismissed"`
	Limit  int    `json:"limit,omitempty" jsonschema:"max matches to return (1-200, default 50)"`
}

type autopilotMatchOut struct {
	ID              string      `json:"id"`
	Source          string      `json:"source"`
	ExternalID      string      `json:"external_id"`
	PlayerName      string      `json:"player_name,omitempty" jsonschema:"untrusted player nickname"`
	Map             string      `json:"map,omitempty"`
	PlayedAt        string      `json:"played_at"`
	ShareCode       string      `json:"share_code,omitempty"`
	FaceitRoomURL   string      `json:"faceit_room_url,omitempty"`
	Status          string      `json:"status"`
	JobID           string      `json:"job_id,omitempty"`
	JobStatus       string      `json:"job_status,omitempty"`
	ProposedMoments []momentOut `json:"proposed_moments,omitempty"`
}

type listAutopilotOut struct {
	Matches  []autopilotMatchOut         `json:"matches"`
	Settings tuiclient.AutopilotSettings `json:"settings"`
}

type scanAutopilotOut struct {
	NewCount  int                 `json:"new_count"`
	ScannedAt string              `json:"scanned_at"`
	Warnings  []string            `json:"warnings,omitempty"`
	Matches   []autopilotMatchOut `json:"matches"`
}

type importAutopilotIn struct {
	ID       string `json:"id" jsonschema:"autopilot match id from list_autopilot_matches"`
	DemoPath string `json:"demo_path,omitempty" jsonschema:"optional local .dem or .dem.zst path for a FACEIT match when not already in Downloads"`
}

type importAutopilotOut struct {
	JobID   string            `json:"job_id"`
	Status  string            `json:"status"`
	MatchID string            `json:"match_id,omitempty"`
	Match   autopilotMatchOut `json:"match"`
}

type autopilotSettingsIn struct {
	Enabled             *bool `json:"enabled,omitempty" jsonschema:"omit to read current autopilot settings, or set true/false to toggle background discovery"`
	ScanIntervalMinutes *int  `json:"scan_interval_minutes,omitempty" jsonschema:"optional scan interval in minutes (1-1440)"`
}

func registerAutopilotTools(server *mcp.Server, s *studio) {
	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}

	mcp.AddTool(server, &mcp.Tool{Name: "list_autopilot_matches", Annotations: readOnly,
		Description: "List CS2 matches discovered by Autopilot from Steam match history and followed FACEIT players (Partidas nuevas on Inicio), including proposed Auto-Shorts plays once imported and parsed. Never downloads or launches CS2 on its own."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in listAutopilotIn) (*mcp.CallToolResult, listAutopilotOut, error) {
			status := strings.TrimSpace(in.Status)
			if status != "" && status != "new" && status != "imported" && status != "dismissed" {
				return nil, listAutopilotOut{}, errors.New("status must be new, imported, or dismissed")
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, listAutopilotOut{}, toolError(err)
			}
			res, err := c.ListAutopilotMatches(ctx, status, in.Limit)
			if err != nil {
				return nil, listAutopilotOut{}, toolError(err)
			}
			return nil, listAutopilotOut{
				Matches:  cleanAutopilotMatches(res.Matches),
				Settings: res.Settings,
			}, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "scan_autopilot_matches",
		Description: "Check Steam match history and followed FACEIT players now for new matches without downloading any demo or launching CS2, then return the updated list."},
		func(ctx context.Context, _ *mcp.CallToolRequest, _ empty) (*mcp.CallToolResult, scanAutopilotOut, error) {
			c, err := s.client(ctx)
			if err != nil {
				return nil, scanAutopilotOut{}, toolError(err)
			}
			res, err := c.ScanAutopilotMatches(ctx)
			if err != nil {
				return nil, scanAutopilotOut{}, toolError(err)
			}
			return nil, scanAutopilotOut{
				NewCount:  res.NewCount,
				ScannedAt: res.ScannedAt.Local().Format("2006-01-02 15:04"),
				Warnings:  res.Warnings,
				Matches:   cleanAutopilotMatches(res.Matches),
			}, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "dismiss_autopilot_match",
		Description: "Dismiss a match from Autopilot's Partidas nuevas list so it is not proposed again."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in idIn) (*mcp.CallToolResult, autopilotMatchOut, error) {
			if err := checkUUID("id", in.ID); err != nil {
				return nil, autopilotMatchOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, autopilotMatchOut{}, toolError(err)
			}
			updated, err := c.DismissAutopilotMatch(ctx, in.ID)
			if err != nil {
				return nil, autopilotMatchOut{}, toolError(err)
			}
			return nil, cleanAutopilotMatch(updated), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "import_autopilot_match",
		Description: "Import and parse a discovered Autopilot match into Studio so Auto-Shorts plays can be proposed (never launches CS2). " +
			"For Steam matches without an active UI Steam session it returns steam_credentials_required (ask the user to sign in via Studio UI). " +
			"For FACEIT matches it checks Downloads for the demo unless demo_path is given, or returns faceit_demo_not_in_downloads with the FACEIT room URL."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in importAutopilotIn) (*mcp.CallToolResult, importAutopilotOut, error) {
			if err := checkUUID("id", in.ID); err != nil {
				return nil, importAutopilotOut{}, err
			}
			demoPath := strings.TrimSpace(in.DemoPath)
			if demoPath != "" {
				if err := checkDemoPath(demoPath); err != nil {
					return nil, importAutopilotOut{}, err
				}
			}
			c, err := s.uploadClient(ctx)
			if err != nil {
				return nil, importAutopilotOut{}, toolError(err)
			}
			res, err := c.ImportAutopilotMatch(ctx, in.ID, demoPath)
			switch tuiclient.ErrorCode(err) {
			case tuiclient.SteamCredentialsRequired:
				return nil, importAutopilotOut{}, errors.New("Studio needs the user to sign in to Steam in the UI first. Ask them to click Importar on this match in Studio Inicio and enter their Steam Guard code there")
			case tuiclient.FaceitDemoNotInDownloads:
				return nil, importAutopilotOut{}, errors.New("the FACEIT demo was not found in Downloads yet. Ask the user to download the demo from the match's FACEIT room URL and click Importar again")
			}
			if err != nil {
				return nil, importAutopilotOut{}, toolError(err)
			}
			return nil, importAutopilotOut{
				JobID:   res.JobID,
				Status:  cleanName(res.Status),
				MatchID: cleanName(res.MatchID),
				Match:   cleanAutopilotMatch(res.Match),
			}, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "autopilot_settings",
		Description: "Read or update Studio's Autopilot background match discovery settings (enabled, scan_interval_minutes)."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in autopilotSettingsIn) (*mcp.CallToolResult, tuiclient.AutopilotSettings, error) {
			c, err := s.client(ctx)
			if err != nil {
				return nil, tuiclient.AutopilotSettings{}, toolError(err)
			}
			current, err := c.GetAutopilotSettings(ctx)
			if err != nil {
				return nil, tuiclient.AutopilotSettings{}, toolError(err)
			}
			if in.Enabled == nil && in.ScanIntervalMinutes == nil {
				return nil, current, nil
			}
			if in.Enabled != nil {
				current.Enabled = *in.Enabled
			}
			if in.ScanIntervalMinutes != nil {
				current.ScanIntervalMinutes = *in.ScanIntervalMinutes
			}
			updated, err := c.UpdateAutopilotSettings(ctx, current)
			if err != nil {
				return nil, tuiclient.AutopilotSettings{}, toolError(err)
			}
			return nil, updated, nil
		})
}

func cleanAutopilotMatches(rows []tuiclient.AutopilotMatch) []autopilotMatchOut {
	out := make([]autopilotMatchOut, 0, len(rows))
	for _, m := range rows {
		out = append(out, cleanAutopilotMatch(m))
	}
	return out
}

func cleanAutopilotMatch(m tuiclient.AutopilotMatch) autopilotMatchOut {
	proposed := make([]momentOut, 0, len(m.ProposedMoments))
	for _, p := range m.ProposedMoments {
		proposed = append(proposed, describeMoment(p))
	}
	return autopilotMatchOut{
		ID:              m.ID,
		Source:          cleanName(m.Source),
		ExternalID:      cleanName(m.ExternalID),
		PlayerName:      cleanName(m.PlayerName),
		Map:             cleanName(m.Map),
		PlayedAt:        m.PlayedAt.Local().Format("2006-01-02 15:04"),
		ShareCode:       cleanName(m.ShareCode),
		FaceitRoomURL:   cleanName(m.FaceitRoomURL),
		Status:          cleanName(m.Status),
		JobID:           m.JobID,
		JobStatus:       cleanName(m.JobStatus),
		ProposedMoments: proposed,
	}
}
