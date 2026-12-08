package main

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type capturePreflightIn struct {
	JobID string `json:"job_id,omitempty" jsonschema:"optional job_id to also compare the demo's CS2 build against the installed CS2 client and estimate capture disk headroom"`
}

type preflightSummaryOut struct {
	Status              string   `json:"status"`
	CanLaunchCapture    bool     `json:"can_launch_capture"`
	CS2Running          bool     `json:"cs2_running,omitempty"`
	CS2UpdatedSinceBoot bool     `json:"cs2_updated_since_boot,omitempty"`
	SteamRunning        *bool    `json:"steam_running,omitempty"`
	HLAEVersion         string   `json:"hlae_version,omitempty"`
	Encoder             string   `json:"encoder,omitempty"`
	FreeBytes           *uint64  `json:"free_bytes,omitempty"`
	Issues              []string `json:"issues,omitempty"`
}

func summarizePreflight(pf tuiclient.CapturePreflight) *preflightSummaryOut {
	issues := make([]string, 0, len(pf.Findings))
	for _, f := range pf.Findings {
		if f.Code != "" {
			issues = append(issues, f.Code)
		}
	}
	out := &preflightSummaryOut{
		Status:              pf.Status,
		CanLaunchCapture:    pf.CanLaunchCapture,
		CS2Running:          pf.CS2.Running,
		CS2UpdatedSinceBoot: pf.CS2.UpdatedSinceBoot,
		HLAEVersion:         cleanName(pf.HLAE.Version),
		Encoder:             cleanName(pf.Encoder.SelectedEncoder),
		Issues:              issues,
	}
	if pf.Steam.Supported {
		running := pf.Steam.Running
		out.SteamRunning = &running
	}
	if pf.Disk.Known {
		free := pf.Disk.FreeBytes
		out.FreeBytes = &free
	}
	return out
}

func registerCapturePreflightTool(server *mcp.Server, s *studio) {
	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "capture_preflight",
		Annotations: readOnly,
		Description: "Run a read-only capture preflight check on this PC: CS2 install, whether cs2.exe is open, whether CS2 updated since Studio started, Steam client state, HLAE and AfxHookSource2.dll, capture encoder readiness (NVENC or libx264), and free disk space. With job_id, also checks whether the demo's CS2 build matches the installed CS2 client (cs2_build_mismatch is a non-blocking warning).",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in capturePreflightIn) (*mcp.CallToolResult, tuiclient.CapturePreflight, error) {
		if in.JobID != "" {
			if err := checkUUID("job_id", in.JobID); err != nil {
				return nil, tuiclient.CapturePreflight{}, err
			}
		}
		c, err := s.client(ctx)
		if err != nil {
			return nil, tuiclient.CapturePreflight{}, toolError(err)
		}
		report, err := c.CapturePreflight(ctx, in.JobID)
		if err != nil {
			return nil, tuiclient.CapturePreflight{}, toolError(err)
		}
		return nil, report, nil
	})
}
