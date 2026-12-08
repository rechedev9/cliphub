package httpapi

import (
	"errors"
	"net/http"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/capturepreflight"
	"github.com/rechedev9/cliphub/internal/job"
)

func newCapturePreflightChecker(c Capabilities, diskFree func() (uint64, error)) *capturepreflight.Checker {
	toolPath := func(tools []CaptureTool, name string) string {
		for _, t := range tools {
			if t.Name == name {
				return t.Path
			}
		}
		return ""
	}
	return capturepreflight.NewChecker(capturepreflight.Config{
		RecorderPath:  toolPath(c.RecordTools, "ZV_RECORDER_PATH"),
		HLAEPath:      toolPath(c.RecordTools, "ZV_HLAE_PATH"),
		CS2Path:       toolPath(c.RecordTools, "ZV_CS2_PATH"),
		FFmpegPath:    toolPath(c.RenderTools, "ZV_FFMPEG_PATH"),
		RecordEnabled: c.RecordEnabled,
		DiskFree:      diskFree,
	})
}

func (h *Handlers) capturePreflightChecker() *capturepreflight.Checker {
	h.preflightMu.Lock()
	defer h.preflightMu.Unlock()
	if h.preflight == nil {
		h.preflight = newCapturePreflightChecker(h.capabilities, h.dataDiskFree)
	}
	return h.preflight
}

func (h *Handlers) GetCapturePreflight(w http.ResponseWriter, r *http.Request) {
	var req capturepreflight.CheckRequest
	if rawJobID := r.URL.Query().Get("job_id"); rawJobID != "" {
		jobID, err := uuid.Parse(rawJobID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "job_id must be a valid UUID")
			return
		}
		j, err := h.repo.Get(r.Context(), jobID)
		if errors.Is(err, job.ErrNotFound) {
			writeError(w, http.StatusNotFound, "job not found")
			return
		}
		if err != nil {
			internalError(w, "load job for capture preflight", err)
			return
		}
		req.JobID = jobID.String()
		if j.KillPlan != nil {
			req.DemoCS2Build = j.KillPlan.Demo.CS2Build
			req.DemoPatchVersion = j.KillPlan.Demo.PatchVersion
			seconds := j.KillPlan.Stats.DurationSecondsTotal
			if seconds <= 0 && j.KillPlan.Demo.Tickrate > 0 && j.KillPlan.Demo.DurationTicks > 0 {
				seconds = float64(j.KillPlan.Demo.DurationTicks) / float64(j.KillPlan.Demo.Tickrate)
			}
			if seconds > 0 {
				req.EstimatedNeededBytes = uint64(seconds * (captureBytesPerSecond + renderBytesPerSecond))
			}
		}
		if (req.DemoCS2Build == 0 || req.DemoPatchVersion == 0) && h.libraryRepo != nil {
			if demo, err := h.libraryRepo.DemoForJob(r.Context(), jobID); err == nil {
				if req.DemoCS2Build == 0 {
					req.DemoCS2Build = demo.CS2Build
				}
				if req.DemoPatchVersion == 0 {
					req.DemoPatchVersion = demo.PatchVersion
				}
			}
		}
	}

	report := h.capturePreflightChecker().Check(r.Context(), req)
	writeJSON(w, http.StatusOK, report)
}
