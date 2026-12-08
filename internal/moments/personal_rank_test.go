package moments

import (
	"math"
	"slices"
	"testing"

	"github.com/google/uuid"
)

func TestReasonAdjustmentsSmoothingAndBounds(t *testing.T) {
	single := ReasonAdjustments([]PlayFeedback{
		{JobID: uuid.New(), SegmentID: "seg-001", Rating: 1, ReasonCodes: []string{"awp", "awp"}},
	})
	if got := single["awp"]; got <= 0 || got >= perReasonMaxWeight {
		t.Fatalf("single vote awp adj = %v, want in (0, %v)", got, perReasonMaxWeight)
	}

	var many []PlayFeedback
	for range 200 {
		many = append(many, PlayFeedback{
			JobID:       uuid.New(),
			SegmentID:   "seg-001",
			Rating:      1,
			ReasonCodes: []string{"awp"},
		})
	}
	saturated := ReasonAdjustments(many)
	if got := saturated["awp"]; got > perReasonMaxWeight || got <= single["awp"] {
		t.Fatalf("saturated awp adj = %v, single = %v, max = %v", got, single["awp"], perReasonMaxWeight)
	}

	var down []PlayFeedback
	for range 200 {
		down = append(down, PlayFeedback{
			JobID:       uuid.New(),
			SegmentID:   "seg-001",
			Rating:      -1,
			ReasonCodes: []string{"rifle"},
		})
	}
	neg := ReasonAdjustments(down)
	if got := neg["rifle"]; got < -perReasonMaxWeight || got >= 0 {
		t.Fatalf("negative rifle adj = %v, want in [-%v, 0)", got, perReasonMaxWeight)
	}
}

func TestApplyPersonalRankingClampsAndNeverMutatesScore(t *testing.T) {
	jobA := uuid.New()
	jobB := uuid.New()
	var feedback []PlayFeedback
	for range 50 {
		feedback = append(feedback, PlayFeedback{
			JobID:       jobA,
			SegmentID:   "hist",
			Rating:      1,
			ReasonCodes: []string{"awp", "headshot", "clutch", "clutch_won", "entry"},
		})
	}
	feedback = append(feedback, PlayFeedback{
		JobID:       jobB,
		SegmentID:   "seg-down",
		Rating:      -1,
		ReasonCodes: []string{"awp", "headshot", "clutch"},
	})

	input := []Moment{
		{SegmentID: "seg-low", Round: 1, Score: 0.42, ReasonCodes: []string{"awp", "headshot", "clutch", "clutch_won", "entry"}, Events: Events{Kills: 2}},
		{SegmentID: "seg-high", Round: 2, Score: 0.85, ReasonCodes: []string{"rifle"}, Events: Events{Kills: 5}},
		{SegmentID: "seg-down", Round: 3, Score: 0.65, ReasonCodes: []string{"awp", "headshot", "clutch"}, Events: Events{Kills: 3}},
	}
	ranked := ApplyPersonalRanking(jobB, input, feedback)

	if input[0].PersonalScore != 0 || input[0].Score != 0.42 {
		t.Fatalf("caller slice mutated: %+v", input[0])
	}

	byID := map[string]Moment{}
	for _, m := range ranked {
		byID[m.SegmentID] = m
	}

	if got := byID["seg-low"]; got.Score != 0.42 || math.Abs(got.PersonalScore-0.42) > MaxPersonalAdjustment+1e-9 {
		t.Fatalf("seg-low = %+v, adjustment exceeded %v", got, MaxPersonalAdjustment)
	}
	if byID["seg-high"].Score != 0.85 {
		t.Fatalf("seg-high score mutated = %v", byID["seg-high"].Score)
	}
	if ranked[0].SegmentID != "seg-high" {
		t.Fatalf("order = %v, high ace must stay above boosted low play", ranked[0].SegmentID)
	}
	if got := byID["seg-down"]; got.UserRating != -1 || got.PersonalScore >= got.Score {
		t.Fatalf("seg-down = %+v, want UserRating=-1 and PersonalScore < Score", got)
	}
}

func TestApplyPersonalRankingImplicitRenderedModestAndRespectsThumbsDown(t *testing.T) {
	jobID := uuid.New()
	otherJob := uuid.New()
	feedback := []PlayFeedback{
		{JobID: otherJob, SegmentID: "r1", ImplicitRendered: 5, ReasonCodes: []string{"noscope"}},
		{JobID: otherJob, SegmentID: "r2", Rating: 1, ReasonCodes: []string{"through_smoke"}},
		{JobID: jobID, SegmentID: "seg-down-rendered", Rating: -1, ImplicitRendered: 3, ReasonCodes: []string{"noscope"}},
		{JobID: jobID, SegmentID: "seg-rendered", Rating: 0, ImplicitRendered: 2, ReasonCodes: []string{"noscope"}},
	}

	adj := ReasonAdjustments(feedback[:2])
	if adj["noscope"] <= 0 || adj["noscope"] >= adj["through_smoke"] {
		t.Fatalf("implicit adjustment (%v) must be positive and smaller than explicit (%v)", adj["noscope"], adj["through_smoke"])
	}

	ms := []Moment{
		{SegmentID: "seg-down-rendered", Round: 1, Score: 0.60, ReasonCodes: []string{"noscope"}, Events: Events{Kills: 2}},
		{SegmentID: "seg-rendered", Round: 2, Score: 0.60, ReasonCodes: []string{"noscope"}, Events: Events{Kills: 2}},
		{SegmentID: "seg-neutral", Round: 3, Score: 0.60, ReasonCodes: []string{"pistol"}, Events: Events{Kills: 2}},
	}
	ranked := ApplyPersonalRanking(jobID, ms, feedback)
	gotIDs := []string{ranked[0].SegmentID, ranked[1].SegmentID, ranked[2].SegmentID}
	if want := []string{"seg-rendered", "seg-neutral", "seg-down-rendered"}; !slices.Equal(gotIDs, want) {
		t.Fatalf("order = %v, want %v (rendered nudged up, explicit -1 pushed down)", gotIDs, want)
	}
	if ranked[2].UserRating != -1 || ranked[2].PersonalScore >= ranked[2].Score {
		t.Fatalf("explicit -1 with implicit_rendered = %+v", ranked[2])
	}
	if ranked[0].PersonalScore-ranked[0].Score >= 0.08 {
		t.Fatalf("implicit rendered nudge too strong: %+v", ranked[0])
	}
}

func TestApplyPersonalRankingLeavesDeathsUntouched(t *testing.T) {
	jobID := uuid.New()
	feedback := []PlayFeedback{{JobID: jobID, SegmentID: "death-001", Rating: 1, ReasonCodes: []string{"awp"}}}
	deaths := []Moment{{SegmentID: "death-001", Round: 1, Score: 0.2, Death: &Death{Tick: 100}}}
	got := ApplyPersonalRanking(jobID, deaths, feedback)
	if got[0].PersonalScore != 0 || got[0].UserRating != 0 {
		t.Fatalf("death moment modified: %+v", got[0])
	}
}
