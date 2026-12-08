package tuiclient

import (
	"context"
	"net/url"
	"time"
)

type CapturePreflightFinding struct {
	Code     string `json:"code"`
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Message  string `json:"message"`
}

type CapturePreflightCS2Build struct {
	BuildID        string `json:"build_id,omitempty"`
	ClientVersion  string `json:"client_version,omitempty"`
	PatchVersion   string `json:"patch_version,omitempty"`
	SourceRevision string `json:"source_revision,omitempty"`
	VersionDate    string `json:"version_date,omitempty"`
}

type CapturePreflightCS2 struct {
	Configured       bool                     `json:"configured"`
	Accessible       bool                     `json:"accessible"`
	Running          bool                     `json:"running"`
	UpdatedSinceBoot bool                     `json:"updated_since_boot"`
	InstalledBuild   CapturePreflightCS2Build `json:"installed_build,omitempty"`
	BootBuild        CapturePreflightCS2Build `json:"boot_build,omitempty"`
}

type CapturePreflightSteam struct {
	Supported bool `json:"supported"`
	Running   bool `json:"running"`
}

type CapturePreflightHLAE struct {
	Configured     bool   `json:"configured"`
	Accessible     bool   `json:"accessible"`
	HookDLLPresent bool   `json:"hook_dll_present"`
	Version        string `json:"version,omitempty"`
	FileSizeBytes  int64  `json:"file_size_bytes,omitempty"`
	HookSizeBytes  int64  `json:"hook_size_bytes,omitempty"`
}

type CapturePreflightEncoder struct {
	Ready               bool   `json:"ready"`
	Probing             bool   `json:"probing,omitempty"`
	SelectedEncoder     string `json:"selected_encoder,omitempty"`
	HardwareAccelerated bool   `json:"hardware_accelerated"`
	FFmpegAvailable     bool   `json:"ffmpeg_available"`
	Detail              string `json:"detail,omitempty"`
}

type CapturePreflightDisk struct {
	Known         bool   `json:"known"`
	FreeBytes     uint64 `json:"free_bytes,omitempty"`
	RequiredBytes uint64 `json:"required_bytes"`
	Low           bool   `json:"low"`
}

type CapturePreflightDemoCompatibility struct {
	JobID            string `json:"job_id"`
	Checked          bool   `json:"checked"`
	Mismatch         bool   `json:"mismatch"`
	DemoCS2Build     int    `json:"demo_cs2_build,omitempty"`
	DemoPatchVersion int    `json:"demo_patch_version,omitempty"`
	InstalledPatch   string `json:"installed_patch_version,omitempty"`
	InstalledClient  string `json:"installed_client_version,omitempty"`
	InstalledBuildID string `json:"installed_build_id,omitempty"`
}

type CapturePreflight struct {
	Status            string                             `json:"status"`
	CanLaunchCapture  bool                               `json:"can_launch_capture"`
	CheckedAt         time.Time                          `json:"checked_at"`
	CS2               CapturePreflightCS2                `json:"cs2"`
	Steam             CapturePreflightSteam              `json:"steam"`
	HLAE              CapturePreflightHLAE               `json:"hlae"`
	Encoder           CapturePreflightEncoder            `json:"encoder"`
	Disk              CapturePreflightDisk               `json:"disk"`
	DemoCompatibility *CapturePreflightDemoCompatibility `json:"demo_compatibility,omitempty"`
	Findings          []CapturePreflightFinding          `json:"findings"`
}

func (c *Client) CapturePreflight(ctx context.Context, jobID string) (CapturePreflight, error) {
	path := "/api/capture/preflight"
	if jobID != "" {
		q := url.Values{}
		q.Set("job_id", jobID)
		path += "?" + q.Encode()
	}
	var out CapturePreflight
	err := c.getJSON(ctx, path, &out)
	return out, err
}
