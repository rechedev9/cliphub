package moments

import (
	"math"
	"slices"
	"sort"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/killplan"
)

const (
	MaxPersonalAdjustment  = 0.15
	perReasonMaxWeight     = 0.06
	laplacePrior           = 4.0
	implicitRenderedSignal = 0.35
	directUpBonus          = 0.08
	directDownPenalty      = -0.15
	directImplicitBonus    = 0.03
)

type PlayFeedback struct {
	JobID            uuid.UUID `json:"job_id"`
	SegmentID        string    `json:"segment_id"`
	Rating           int       `json:"rating"`
	ImplicitRendered int       `json:"implicit_rendered"`
	ReasonCodes      []string  `json:"reason_codes,omitempty"`
	UpdatedAt        time.Time `json:"updated_at"`
}

func EffectiveScore(m Moment) float64 {
	if m.PersonalScore > 0 {
		return m.PersonalScore
	}
	return m.Score
}

func SegmentReasonCodes(plan killplan.Plan, segmentID string) ([]string, bool) {
	for i, segment := range plan.Segments {
		if segment.ID == segmentID {
			return buildMoment(i+1, segment, plan).ReasonCodes, true
		}
	}
	return nil, false
}

func ReasonAdjustments(feedback []PlayFeedback) map[string]float64 {
	if len(feedback) == 0 {
		return nil
	}
	sum := map[string]float64{}
	weight := map[string]float64{}
	for _, entry := range feedback {
		signal := feedbackSignal(entry)
		if signal == 0 || len(entry.ReasonCodes) == 0 {
			continue
		}
		seen := make(map[string]bool, len(entry.ReasonCodes))
		for _, code := range entry.ReasonCodes {
			if code == "" || seen[code] {
				continue
			}
			seen[code] = true
			sum[code] += signal
			weight[code] += math.Abs(signal)
		}
	}
	if len(sum) == 0 {
		return nil
	}
	out := make(map[string]float64, len(sum))
	for code, s := range sum {
		adj := (s / (weight[code] + laplacePrior)) * perReasonMaxWeight
		out[code] = clampFloat(adj, -perReasonMaxWeight, perReasonMaxWeight)
	}
	return out
}

func ApplyPersonalRanking(jobID uuid.UUID, ms []Moment, feedback []PlayFeedback) []Moment {
	out := slices.Clone(ms)
	if len(out) == 0 || len(feedback) == 0 {
		return out
	}
	reasonAdj := ReasonAdjustments(feedback)
	direct := map[string]PlayFeedback{}
	for _, entry := range feedback {
		if jobID != uuid.Nil && entry.JobID == jobID && entry.SegmentID != "" {
			direct[entry.SegmentID] = entry
		}
	}
	hasDeaths := false
	for i := range out {
		if out[i].Death != nil {
			hasDeaths = true
			continue
		}
		d, hasDirect := direct[out[i].SegmentID]
		if hasDirect && d.Rating != 0 {
			out[i].UserRating = d.Rating
		}
		adj := momentReasonAdjustment(out[i].ReasonCodes, reasonAdj)
		if hasDirect {
			adj += directAdjustment(d)
		}
		adj = clampFloat(adj, -MaxPersonalAdjustment, MaxPersonalAdjustment)
		if hasDirect && d.Rating < 0 && adj > -0.05 {
			adj = -0.05
		} else if hasDirect && d.Rating > 0 && adj < 0.05 {
			adj = 0.05
		}
		if adj == 0 && (!hasDirect || d.Rating == 0) {
			continue
		}
		if out[i].Score <= 0 && adj <= 0 {
			continue
		}
		raw := clampFloat(out[i].Score+adj, 0.001, 1.0)
		out[i].PersonalScore = math.Round(raw*1000) / 1000
	}
	if !hasDeaths {
		sort.SliceStable(out, func(i, j int) bool {
			ei, ej := EffectiveScore(out[i]), EffectiveScore(out[j])
			if ei != ej {
				return ei > ej
			}
			if out[i].Score != out[j].Score {
				return out[i].Score > out[j].Score
			}
			return out[i].SegmentID < out[j].SegmentID
		})
	}
	return out
}

func feedbackSignal(entry PlayFeedback) float64 {
	if entry.Rating > 0 {
		return 1.0
	}
	if entry.Rating < 0 {
		return -1.0
	}
	if entry.ImplicitRendered > 0 {
		return implicitRenderedSignal
	}
	return 0
}

func momentReasonAdjustment(reasons []string, reasonAdj map[string]float64) float64 {
	if len(reasons) == 0 || len(reasonAdj) == 0 {
		return 0
	}
	seen := make(map[string]bool, len(reasons))
	total := 0.0
	for _, code := range reasons {
		if seen[code] {
			continue
		}
		seen[code] = true
		total += reasonAdj[code]
	}
	return clampFloat(total, -MaxPersonalAdjustment, MaxPersonalAdjustment)
}

func directAdjustment(entry PlayFeedback) float64 {
	if entry.Rating > 0 {
		return directUpBonus
	}
	if entry.Rating < 0 {
		return directDownPenalty
	}
	if entry.ImplicitRendered > 0 {
		return directImplicitBonus
	}
	return 0
}

func clampFloat(v, minVal, maxVal float64) float64 {
	if v < minVal {
		return minVal
	}
	if v > maxVal {
		return maxVal
	}
	return v
}
