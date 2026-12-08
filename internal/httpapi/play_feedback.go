package httpapi

import (
	"context"
	"log"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/moments"
)

type PlayFeedbackRepository interface {
	SetPlayFeedback(ctx context.Context, entry moments.PlayFeedback) (moments.PlayFeedback, error)
	DeletePlayFeedback(ctx context.Context, jobID uuid.UUID, segmentID string) error
	ListJobPlayFeedback(ctx context.Context, jobID uuid.UUID) ([]moments.PlayFeedback, error)
	ListAllPlayFeedback(ctx context.Context) ([]moments.PlayFeedback, error)
	RecordRenderedPlays(ctx context.Context, entries []moments.PlayFeedback) error
}

func WithPlayFeedback(repo PlayFeedbackRepository) Option {
	return func(h *Handlers) {
		h.playFeedback = repo
	}
}

func (h *Handlers) playFeedbackReady(w http.ResponseWriter) bool {
	if h.playFeedback == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "play feedback is not available")
		return false
	}
	return true
}

func (h *Handlers) SetPlayFeedback(w http.ResponseWriter, r *http.Request) {
	if !h.playFeedbackReady(w) {
		return
	}
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	if j.KillPlan == nil {
		writeError(w, http.StatusConflict, "job moments are not ready")
		return
	}
	segmentID := strings.TrimSpace(chi.URLParam(r, "segment_id"))
	if segmentID == "" {
		writeError(w, http.StatusBadRequest, "segment_id is required")
		return
	}
	reasons, found := moments.SegmentReasonCodes(*j.KillPlan, segmentID)
	if !found {
		writeError(w, http.StatusNotFound, "moment not found")
		return
	}
	var req struct {
		Rating *int `json:"rating"`
	}
	if err := decodeSingleJSONBody(w, r, &req, true); err != nil {
		writeError(w, http.StatusBadRequest, "invalid play feedback JSON")
		return
	}
	if req.Rating == nil || *req.Rating < -1 || *req.Rating > 1 {
		writeError(w, http.StatusBadRequest, "rating must be -1, 0, or 1")
		return
	}
	saved, err := h.playFeedback.SetPlayFeedback(r.Context(), moments.PlayFeedback{
		JobID:       j.ID,
		SegmentID:   segmentID,
		Rating:      *req.Rating,
		ReasonCodes: reasons,
	})
	if err != nil {
		internalError(w, "save play feedback", err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (h *Handlers) DeletePlayFeedback(w http.ResponseWriter, r *http.Request) {
	if !h.playFeedbackReady(w) {
		return
	}
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	segmentID := strings.TrimSpace(chi.URLParam(r, "segment_id"))
	if segmentID == "" {
		writeError(w, http.StatusBadRequest, "segment_id is required")
		return
	}
	cleared, err := h.playFeedback.SetPlayFeedback(r.Context(), moments.PlayFeedback{
		JobID:     j.ID,
		SegmentID: segmentID,
		Rating:    0,
	})
	if err != nil {
		internalError(w, "clear play feedback", err)
		return
	}
	writeJSON(w, http.StatusOK, cleared)
}

func (h *Handlers) loadPlayFeedback(ctx context.Context) ([]moments.PlayFeedback, error) {
	if h.playFeedback == nil {
		return nil, nil
	}
	return h.playFeedback.ListAllPlayFeedback(ctx)
}

func (h *Handlers) applyPersonalRanking(ctx context.Context, jobID uuid.UUID, ms []moments.Moment) ([]moments.Moment, error) {
	feedback, err := h.loadPlayFeedback(ctx)
	if err != nil {
		return nil, err
	}
	return moments.ApplyPersonalRanking(jobID, ms, feedback), nil
}

func (h *Handlers) recordRenderedPlays(ctx context.Context, j job.Job, segmentIDs []string) {
	if h.playFeedback == nil || j.KillPlan == nil || len(segmentIDs) == 0 {
		return
	}
	entries := make([]moments.PlayFeedback, 0, len(segmentIDs))
	for _, id := range segmentIDs {
		reasons, ok := moments.SegmentReasonCodes(*j.KillPlan, id)
		if !ok {
			continue
		}
		entries = append(entries, moments.PlayFeedback{
			JobID:       j.ID,
			SegmentID:   id,
			ReasonCodes: reasons,
		})
	}
	if len(entries) == 0 {
		return
	}
	if err := h.playFeedback.RecordRenderedPlays(ctx, entries); err != nil {
		log.Printf("play feedback: record rendered plays for %s: %v", j.ID, err)
	}
}
