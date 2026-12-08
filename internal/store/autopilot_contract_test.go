package store

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
)

func TestAutopilotRepositoryContract(t *testing.T) {
	repos := map[string]AutopilotRepository{
		"memory": NewMemoryAutopilotRepository(),
		"sqlite": NewSQLiteAutopilotRepository(newTestSQLiteRepo(t).db),
	}
	for name, repo := range repos {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()

			if got, err := repo.ListAutopilotMatches(ctx, autopilot.ListFilter{}); err != nil || len(got) != 0 {
				t.Fatalf("ListAutopilotMatches(empty) = %+v, %v", got, err)
			}

			t1 := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
			t2 := time.Date(2026, 12, 8, 14, 0, 0, 0, time.UTC)

			steamMatch, created, err := repo.UpsertDiscovered(ctx, autopilot.Match{
				Source:     autopilot.SourceSteam,
				ExternalID: "3750001",
				ShareCode:  "CSGO-AAAAB-CCCCD-EEEEF-GGGGH-IIIIJ",
				PlayedAt:   t1,
			})
			if err != nil || !created || steamMatch.Status != autopilot.StatusNew {
				t.Fatalf("UpsertDiscovered(steam) = %+v, created=%v, err=%v", steamMatch, created, err)
			}

			faceitMatch, created, err := repo.UpsertDiscovered(ctx, autopilot.Match{
				Source:        autopilot.SourceFaceit,
				ExternalID:    "1-abcd-1234",
				PlayerName:    "s1mple",
				Map:           "de_mirage",
				FaceitRoomURL: "https://www.faceit.com/en/cs2/room/1-abcd-1234",
				PlayedAt:      t2,
			})
			if err != nil || !created || faceitMatch.Status != autopilot.StatusNew {
				t.Fatalf("UpsertDiscovered(faceit) = %+v, created=%v, err=%v", faceitMatch, created, err)
			}

			rows, err := repo.ListAutopilotMatches(ctx, autopilot.ListFilter{})
			if err != nil || len(rows) != 2 || rows[0].ID != faceitMatch.ID || rows[1].ID != steamMatch.ID {
				t.Fatalf("ListAutopilotMatches order = %+v, %v", rows, err)
			}

			dismissedStatus := autopilot.StatusDismissed
			dismissed, err := repo.UpdateAutopilotMatch(ctx, steamMatch.ID, autopilot.Patch{Status: &dismissedStatus})
			if err != nil || dismissed.Status != autopilot.StatusDismissed {
				t.Fatalf("UpdateAutopilotMatch(dismiss) = %+v, %v", dismissed, err)
			}

			again, created, err := repo.UpsertDiscovered(ctx, autopilot.Match{
				Source:     autopilot.SourceSteam,
				ExternalID: "3750001",
				PlayerName: "Player1",
				Map:        "de_inferno",
				ShareCode:  "CSGO-AAAAB-CCCCD-EEEEF-GGGGH-IIIIJ",
				PlayedAt:   t1,
			})
			if err != nil || created || again.ID != steamMatch.ID || again.Status != autopilot.StatusDismissed || again.Map != "de_inferno" {
				t.Fatalf("UpsertDiscovered(re-seen dismissed) = %+v, created=%v, err=%v", again, created, err)
			}

			jobID := uuid.New()
			importedStatus := autopilot.StatusImported
			segs := `["seg-1","seg-2"]`
			imported, err := repo.UpdateAutopilotMatch(ctx, faceitMatch.ID, autopilot.Patch{
				Status:               &importedStatus,
				JobID:                &jobID,
				ProposedSegmentsJSON: &segs,
			})
			if err != nil || imported.Status != autopilot.StatusImported || imported.JobID == nil || *imported.JobID != jobID || imported.ProposedSegmentsJSON != segs {
				t.Fatalf("UpdateAutopilotMatch(import) = %+v, %v", imported, err)
			}

			*imported.JobID = uuid.Nil
			fetched, err := repo.GetAutopilotMatch(ctx, faceitMatch.ID)
			if err != nil || fetched.JobID == nil || *fetched.JobID != jobID {
				t.Fatalf("caller mutation reached store: %+v, %v", fetched, err)
			}

			filtered, err := repo.ListAutopilotMatches(ctx, autopilot.ListFilter{Status: autopilot.StatusDismissed})
			if err != nil || len(filtered) != 1 || filtered[0].ID != steamMatch.ID {
				t.Fatalf("ListAutopilotMatches(status=dismissed) = %+v, %v", filtered, err)
			}

			if _, err := repo.GetAutopilotMatch(ctx, uuid.New()); !errors.Is(err, autopilot.ErrNotFound) {
				t.Fatalf("GetAutopilotMatch(missing) = %v, want ErrNotFound", err)
			}
			if _, err := repo.UpdateAutopilotMatch(ctx, uuid.New(), autopilot.Patch{Status: &dismissedStatus}); !errors.Is(err, autopilot.ErrNotFound) {
				t.Fatalf("UpdateAutopilotMatch(missing) = %v, want ErrNotFound", err)
			}
			if _, _, err := repo.UpsertDiscovered(ctx, autopilot.Match{Source: "hltv", ExternalID: "1"}); err == nil {
				t.Fatal("expected error for invalid source")
			}
			if _, _, err := repo.UpsertDiscovered(ctx, autopilot.Match{Source: autopilot.SourceSteam, ExternalID: ""}); err == nil {
				t.Fatal("expected error for empty external_id")
			}
		})
	}
}
