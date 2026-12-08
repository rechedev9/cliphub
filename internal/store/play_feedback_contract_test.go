package store

import (
	"context"
	"reflect"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/moments"
)

func TestPlayFeedbackRepositoryContract(t *testing.T) {
	repos := map[string]PlayFeedbackRepository{
		"memory": NewMemoryPlayFeedbackRepository(),
		"sqlite": NewSQLitePlayFeedbackRepository(newTestSQLiteRepo(t).db),
	}
	for name, repo := range repos {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			jobA := uuid.New()
			jobB := uuid.New()

			if got, err := repo.ListAllPlayFeedback(ctx); err != nil || len(got) != 0 {
				t.Fatalf("ListAllPlayFeedback(empty) = %+v, %v", got, err)
			}

			saved, err := repo.SetPlayFeedback(ctx, moments.PlayFeedback{
				JobID:       jobA,
				SegmentID:   "seg-001",
				Rating:      1,
				ReasonCodes: []string{"awp", "headshot", "awp"},
			})
			if err != nil || saved.Rating != 1 || saved.UpdatedAt.IsZero() {
				t.Fatalf("SetPlayFeedback = %+v, %v", saved, err)
			}
			if !reflect.DeepEqual(saved.ReasonCodes, []string{"awp", "headshot"}) {
				t.Fatalf("ReasonCodes = %v", saved.ReasonCodes)
			}

			if _, err := repo.SetPlayFeedback(ctx, moments.PlayFeedback{
				JobID:       jobB,
				SegmentID:   "seg-002",
				Rating:      -1,
				ReasonCodes: []string{"rifle"},
			}); err != nil {
				t.Fatalf("SetPlayFeedback jobB: %v", err)
			}

			jobRows, err := repo.ListJobPlayFeedback(ctx, jobA)
			if err != nil || len(jobRows) != 1 || jobRows[0].SegmentID != "seg-001" {
				t.Fatalf("ListJobPlayFeedback = %+v, %v", jobRows, err)
			}
			jobRows[0].ReasonCodes[0] = "mutated"
			if again, _ := repo.ListJobPlayFeedback(ctx, jobA); again[0].ReasonCodes[0] != "awp" {
				t.Fatalf("caller mutation reached store: %+v", again[0])
			}

			allRows, err := repo.ListAllPlayFeedback(ctx)
			if err != nil || len(allRows) != 2 {
				t.Fatalf("ListAllPlayFeedback = %+v, %v", allRows, err)
			}

			if err := repo.RecordRenderedPlays(ctx, []moments.PlayFeedback{
				{JobID: jobB, SegmentID: "seg-002", ReasonCodes: []string{"rifle"}},
				{JobID: jobB, SegmentID: "seg-003", ReasonCodes: []string{"clutch"}},
			}); err != nil {
				t.Fatalf("RecordRenderedPlays: %v", err)
			}
			jobBRows, err := repo.ListJobPlayFeedback(ctx, jobB)
			if err != nil || len(jobBRows) != 2 {
				t.Fatalf("ListJobPlayFeedback jobB = %+v, %v", jobBRows, err)
			}
			if jobBRows[0].SegmentID != "seg-002" || jobBRows[0].Rating != -1 || jobBRows[0].ImplicitRendered != 1 {
				t.Fatalf("explicit -1 overwritten or implicit missing: %+v", jobBRows[0])
			}
			if jobBRows[1].SegmentID != "seg-003" || jobBRows[1].Rating != 0 || jobBRows[1].ImplicitRendered != 1 {
				t.Fatalf("implicit row = %+v", jobBRows[1])
			}

			clearedImplicit, err := repo.SetPlayFeedback(ctx, moments.PlayFeedback{
				JobID:     jobB,
				SegmentID: "seg-003",
				Rating:    0,
			})
			if err != nil || clearedImplicit.Rating != 0 || clearedImplicit.ImplicitRendered != 1 {
				t.Fatalf("SetPlayFeedback(0) with implicit = %+v, %v", clearedImplicit, err)
			}

			if _, err := repo.SetPlayFeedback(ctx, moments.PlayFeedback{
				JobID:     jobA,
				SegmentID: "seg-001",
				Rating:    0,
			}); err != nil {
				t.Fatalf("SetPlayFeedback(0) without implicit: %v", err)
			}
			if jobARows, err := repo.ListJobPlayFeedback(ctx, jobA); err != nil || len(jobARows) != 0 {
				t.Fatalf("ListJobPlayFeedback after clear = %+v, %v", jobARows, err)
			}

			if err := repo.DeletePlayFeedback(ctx, jobB, "seg-002"); err != nil {
				t.Fatalf("DeletePlayFeedback: %v", err)
			}
			if jobBRows, err := repo.ListJobPlayFeedback(ctx, jobB); err != nil || len(jobBRows) != 1 || jobBRows[0].SegmentID != "seg-003" {
				t.Fatalf("ListJobPlayFeedback after delete = %+v, %v", jobBRows, err)
			}

			for _, bad := range []moments.PlayFeedback{
				{JobID: uuid.Nil, SegmentID: "seg-001", Rating: 1},
				{JobID: jobA, SegmentID: "", Rating: 1},
				{JobID: jobA, SegmentID: "seg-001", Rating: 2},
			} {
				if _, err := repo.SetPlayFeedback(ctx, bad); err == nil {
					t.Fatalf("expected validation error for %+v", bad)
				}
			}
		})
	}
}
