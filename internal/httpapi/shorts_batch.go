package httpapi

import (
	"fmt"
	"net/http"
	"slices"
	"strconv"

	"github.com/rechedev9/cliphub/internal/moments"
)

// shortsBatchResponse is the Auto-Shorts choice: the plays POST /generate then
// records in one capture and renders as separate Shorts (edit.separate_shorts).
type shortsBatchResponse struct {
	MinScore   float64          `json:"min_score"`
	Limit      int              `json:"limit"`
	SegmentIDs []string         `json:"segment_ids"`
	Moments    []moments.Moment `json:"moments"`
}

// GetShortsBatch handles GET /api/jobs/{id}/shorts-batch?min_score=&limit=. It
// scores the kill plan afresh, so a moments file stored by an older build cannot skew the bar.
func (h *Handlers) GetShortsBatch(w http.ResponseWriter, r *http.Request) {
	opts, err := parseBatchOptions(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	if j.KillPlan == nil {
		writeError(w, http.StatusConflict, fmt.Sprintf("job moments are not ready (status=%s)", j.Status))
		return
	}
	ranked, err := h.applyPersonalRanking(r.Context(), j.ID, moments.Rank(*j.KillPlan))
	if err != nil {
		internalError(w, "apply personal ranking", err)
		return
	}
	if ids := r.URL.Query()["candidate_id"]; ids != nil {
		if len(ids) > 200 {
			writeError(w, http.StatusBadRequest, "at most 200 candidates")
			return
		}
		allowed := make(map[string]bool, len(ids))
		for _, id := range ids {
			allowed[id] = true
		}
		ranked = slices.DeleteFunc(ranked, func(m moments.Moment) bool { return !allowed[m.SegmentID] })
		if len(ranked) != len(ids) {
			writeError(w, http.StatusBadRequest, "unknown or repeated candidate_id")
			return
		}
	}
	picked := moments.PickBatch(ranked, opts)
	out := shortsBatchResponse{MinScore: opts.MinScore, Limit: opts.Limit, SegmentIDs: make([]string, 0, len(picked)), Moments: picked}
	for _, m := range picked {
		out.SegmentIDs = append(out.SegmentIDs, m.SegmentID)
	}
	writeJSON(w, http.StatusOK, out)
}

func parseBatchOptions(r *http.Request) (moments.BatchOptions, error) {
	var opts moments.BatchOptions
	q := r.URL.Query()
	if raw := q.Get("min_score"); raw != "" {
		v, err := strconv.ParseFloat(raw, 64)
		if err != nil {
			return opts, fmt.Errorf("min_score must be a number")
		}
		opts.MinScore = v
	}
	if raw := q.Get("limit"); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil {
			return opts, fmt.Errorf("limit must be an integer")
		}
		opts.Limit = v
	}
	return opts.Normalize()
}
