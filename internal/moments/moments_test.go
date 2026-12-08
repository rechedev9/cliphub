package moments

import (
	"math"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/killplan"
)

func TestBuildDerivesScoredKillMoments(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	plan.Demo.Map = "de_ancient"
	plan.Target.NameInDemo = "MartinezSa"
	plan.Segments = []killplan.Segment{{
		ID:        "seg-001",
		Round:     7,
		TickStart: 640,
		TickEnd:   1280,
		Kills: []killplan.Kill{
			{Tick: 700, Weapon: "weapon_awp", Headshot: true, Victim: killplan.Player{NameInDemo: "alex"}},
			{Tick: 900, Weapon: "weapon_awp", Victim: killplan.Player{NameInDemo: "b1t"}},
		},
	}}

	doc := Build(uuid.MustParse("11111111-1111-1111-1111-111111111111"), plan)

	if doc.SchemaVersion != SchemaVersion {
		t.Fatalf("schema = %q, want %q", doc.SchemaVersion, SchemaVersion)
	}
	if len(doc.Moments) != 1 {
		t.Fatalf("moments len = %d, want 1", len(doc.Moments))
	}
	got := doc.Moments[0]
	if got.ID != "mom-001" || got.SegmentID != "seg-001" || got.Round != 7 {
		t.Fatalf("moment identity = %#v", got)
	}
	if got.DurationSeconds != 10 {
		t.Fatalf("duration = %v, want 10", got.DurationSeconds)
	}
	if got.Player != "MartinezSa" || got.Map != "de_ancient" {
		t.Fatalf("player/map = %q/%q", got.Player, got.Map)
	}
	if got.TimeStart != 10 || got.TimeEnd != 20 {
		t.Fatalf("time range = %v/%v, want 10/20", got.TimeStart, got.TimeEnd)
	}
	if len(got.Victims) != 2 || got.Victims[0] != "alex" || got.Victims[1] != "b1t" {
		t.Fatalf("victims = %#v", got.Victims)
	}
	if got.Events.Kills != 2 || got.Events.Headshots != 1 {
		t.Fatalf("events = %#v", got.Events)
	}
	for _, want := range []string{"awp", "headshot", "multi_kill"} {
		if !hasReason(got.ReasonCodes, want) {
			t.Fatalf("reasons = %v, missing %q", got.ReasonCodes, want)
		}
	}
	if got.Score <= 0.5 {
		t.Fatalf("score = %v, want > 0.5", got.Score)
	}
	if got.DefaultVariant != DefaultVariant {
		t.Fatalf("default variant = %q, want %q", got.DefaultVariant, DefaultVariant)
	}
}

func TestBuildDerivesUtilityLineupReasons(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	plan.Segments = []killplan.Segment{{
		ID:        "seg-001",
		Round:     3,
		TickStart: 100,
		TickEnd:   200,
		Utility: []killplan.UtilityThrow{{
			ID:          "smoke-001",
			Type:        "smokegrenade",
			ThrowAction: "jumpthrow",
			ThrowPlace:  "t-spawn",
			LineupMatch: &killplan.LineupMatch{
				ID:          "ancient-ct-smoke",
				Destination: "ct",
				FromArea:    "t-spawn",
				Side:        "T",
				Confidence:  0.97,
			},
		}},
	}}

	got := Build(uuid.New(), plan).Moments[0]

	if got.Events.Utility != 1 || got.Events.KnownLineups != 1 {
		t.Fatalf("events = %#v", got.Events)
	}
	if len(got.Utility) != 1 || got.Utility[0].Destination != "ct" || !got.Utility[0].KnownLineup {
		t.Fatalf("utility = %#v", got.Utility)
	}
	for _, want := range []string{"known_lineup", "utility_lineup"} {
		if !hasReason(got.ReasonCodes, want) {
			t.Fatalf("reasons = %v, missing %q", got.ReasonCodes, want)
		}
	}
}

func TestReasonCodesForMultiKillMilestones(t *testing.T) {
	tests := []struct {
		name    string
		kills   int
		want    []string
		missing []string
	}{
		{name: "single", kills: 1, missing: []string{"multi_kill", "quad", "ace"}},
		{name: "double", kills: 2, want: []string{"multi_kill"}, missing: []string{"quad", "ace"}},
		{name: "quad", kills: 4, want: []string{"multi_kill", "quad"}, missing: []string{"ace"}},
		{name: "ace", kills: 5, want: []string{"multi_kill", "quad", "ace"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			kills := make([]killplan.Kill, tt.kills)
			for i := range kills {
				kills[i] = killplan.Kill{Tick: 100 + i}
			}
			plan := killplan.NewPlan()
			plan.Demo.Tickrate = 64
			plan.Segments = []killplan.Segment{{
				ID: "seg-001", TickStart: 0, TickEnd: 640, Kills: kills,
			}}
			got := Rank(plan)[0].ReasonCodes
			for _, want := range tt.want {
				if !hasReason(got, want) {
					t.Fatalf("reasons = %v, missing %q", got, want)
				}
			}
			for _, missing := range tt.missing {
				if hasReason(got, missing) {
					t.Fatalf("reasons = %v, unexpected %q", got, missing)
				}
			}
		})
	}
}

func TestBuildWarnsOnInvalidSegments(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Segments = []killplan.Segment{{}}

	got := Build(uuid.New(), plan).Moments[0]

	for _, want := range []string{"missing_segment_id", "missing_tickrate", "invalid_tick_range", "empty_segment"} {
		if !hasReason(got.Warnings, want) {
			t.Fatalf("warnings = %v, missing %q", got.Warnings, want)
		}
	}
}

func TestRankReturnsHighestScoringSegmentsFirstWithStableTies(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	plan.Segments = []killplan.Segment{
		{ID: "seg-003", TickStart: 0, TickEnd: 640, Kills: []killplan.Kill{{Tick: 100}}},
		{ID: "seg-002", TickStart: 0, TickEnd: 640, Kills: []killplan.Kill{{Tick: 100}, {Tick: 200, Headshot: true}}},
		{ID: "seg-001", TickStart: 0, TickEnd: 640, Kills: []killplan.Kill{{Tick: 100}, {Tick: 200, Headshot: true}}},
	}

	ranked := Rank(plan)
	if got := []string{ranked[0].SegmentID, ranked[1].SegmentID, ranked[2].SegmentID}; got[0] != "seg-001" || got[1] != "seg-002" || got[2] != "seg-003" {
		t.Fatalf("ranked segments = %#v, want seg-001, seg-002, seg-003", got)
	}
}

func hasReason(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func TestBuildDeathsKeepsMatchOrderAndNamesTheKiller(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	killer := killplan.Player{NameInDemo: "enemy"}
	plan.Segments = []killplan.Segment{
		{ID: "death-001", Round: 2, TickStart: 100, TickEnd: 700, Death: &killplan.Kill{Tick: 636, Weapon: "awp", Headshot: true, Killer: killer}},
		{ID: "death-002", Round: 5, TickStart: 2000, TickEnd: 2600, Kills: []killplan.Kill{{Tick: 2100, Weapon: "ak47"}}, Death: &killplan.Kill{Tick: 2536, Weapon: "ak47", Killer: killer}},
	}
	doc := BuildDeaths(uuid.New(), plan)
	if len(doc.Moments) != 2 || doc.Moments[0].SegmentID != "death-001" || doc.Moments[1].SegmentID != "death-002" {
		t.Fatalf("moments = %+v, want both deaths in match order", doc.Moments)
	}
	first := doc.Moments[0]
	if first.Death == nil || first.Death.Killer != "enemy" || first.Death.Weapon != "awp" || !first.Death.Headshot || first.Death.Tick != 636 {
		t.Fatalf("death = %+v, want the AWP headshot by enemy", first.Death)
	}
	if len(first.Warnings) != 0 {
		t.Fatalf("a death clip without kills is not empty: %v", first.Warnings)
	}
}

func TestScoreComponentsSumMatchesScoreAndReportsKillSpan(t *testing.T) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	plan.Segments = []killplan.Segment{{
		ID:        "seg-001",
		Round:     7,
		TickStart: 640,
		TickEnd:   1280,
		Kills: []killplan.Kill{
			{Tick: 700, Weapon: "awp", Headshot: true, Entry: true, WinProbSwing: 0.2},
			{Tick: 969, Weapon: "awp", NoScope: true, ClutchVs: 2, ClutchResult: killplan.ClutchWon, WinProbSwing: 0.1},
		},
	}}

	got := Rank(plan)[0]

	if got.KillSpanSeconds != 4.203 {
		t.Fatalf("kill_span_seconds = %v, want 4.203", got.KillSpanSeconds)
	}
	byCode := map[string]float64{}
	sum := 0.0
	for _, c := range got.ScoreComponents {
		byCode[c.Code] = c.Points
		sum += c.Points
	}
	wantScore := math.Round((1-math.Exp(-sum))*1000) / 1000
	if got.Score != wantScore {
		t.Fatalf("score = %v, want %v from components %+v", got.Score, wantScore, got.ScoreComponents)
	}
	for _, code := range []string{"base", "kills", "headshots", "noscopes", "compact_duration", "clutch", "clutch_won", "entry", "win_prob_swing"} {
		if byCode[code] <= 0 {
			t.Fatalf("missing or non-positive component %q in %+v", code, got.ScoreComponents)
		}
	}
	if _, hasWallbangs := byCode["wallbangs"]; hasWallbangs {
		t.Fatalf("unexpected zero-count component wallbangs in %+v", got.ScoreComponents)
	}
}
