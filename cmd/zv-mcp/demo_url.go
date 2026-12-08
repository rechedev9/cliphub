package main

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"unicode"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type importDemoURLIn struct {
	URL           string `json:"url" jsonschema:"HTTPS URL of a CS2 .dem or .dem.zst demo"`
	TargetSteamID string `json:"target_steamid,omitempty" jsonschema:"optional SteamID64 to parse one player POV right away"`
	SeriesID      string `json:"series_id,omitempty" jsonschema:"optional UUID of the series this demo belongs to"`
}

type importDemoURLOut struct {
	JobID      string `json:"job_id"`
	Status     string `json:"status"`
	FileName   string `json:"file_name,omitempty" jsonschema:"untrusted demo file name"`
	StudioPath string `json:"studio_path"`
}

func registerDemoURLTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "import_demo_url",
		Description: "Download a CS2 .dem or .dem.zst demo from a public HTTPS URL and enqueue a Studio job. " +
			"Follow with wait_for_job until \"scanned\" (then job_players and pick_player) or \"parsed\" when target_steamid was passed."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in importDemoURLIn) (*mcp.CallToolResult, importDemoURLOut, error) {
			cleanedURL, err := validateMCPDemoURL(in.URL)
			if err != nil {
				return nil, importDemoURLOut{}, err
			}
			if in.TargetSteamID != "" {
				if err := checkSteamID(in.TargetSteamID); err != nil {
					return nil, importDemoURLOut{}, err
				}
			}
			if in.SeriesID != "" {
				if err := checkUUID("series_id", in.SeriesID); err != nil {
					return nil, importDemoURLOut{}, err
				}
			}
			c, err := s.uploadClient(ctx)
			if err != nil {
				return nil, importDemoURLOut{}, toolError(err)
			}
			res, err := c.ImportDemoURL(ctx, tuiclient.DemoURLImportRequest{
				URL:           cleanedURL,
				TargetSteamID: in.TargetSteamID,
				SeriesID:      in.SeriesID,
			})
			if err != nil {
				return nil, importDemoURLOut{}, toolError(err)
			}
			return nil, importDemoURLOut{
				JobID:      res.JobID,
				Status:     cleanName(res.Status),
				FileName:   cleanName(res.FileName),
				StudioPath: "/shorts?job=" + res.JobID,
			}, nil
		})
}

func validateMCPDemoURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 4096 || strings.ContainsFunc(trimmed, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) }) {
		return "", errors.New("url must be a valid HTTPS demo URL")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Hostname() == "" || parsed.User != nil {
		return "", errors.New("url must be a valid HTTPS demo URL")
	}
	return parsed.String(), nil
}
