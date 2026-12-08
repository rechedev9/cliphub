package store

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/publications"
)

func TestPublicationRepositoryContract(t *testing.T) {
	repos := map[string]PublicationRepository{
		"memory": NewMemoryPublicationRepository(),
		"sqlite": NewSQLitePublicationRepository(newTestSQLiteRepo(t).db),
	}
	for name, repo := range repos {
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()

			list, err := repo.ListVideoPublications(ctx, publications.Filter{})
			if err != nil || len(list) != 0 {
				t.Fatalf("ListVideoPublications(empty) = %+v, %v", list, err)
			}

			if _, err := repo.GetVideoPublication(ctx, "missing"); !errors.Is(err, publications.ErrNotFound) {
				t.Fatalf("GetVideoPublication(missing) = %v, want ErrNotFound", err)
			}

			draft, err := repo.UpsertVideoPublication(ctx, publications.Publication{
				JobID:       "job-1",
				Variant:     "viral-60-clean",
				Revision:    "rev-1",
				Title:       "Ace en Mirage",
				Description: "Ronda 12",
				Tags:        []string{"cs2", "mirage"},
				Status:      publications.StatusDraft,
			})
			if err != nil {
				t.Fatalf("UpsertVideoPublication(draft) error = %v", err)
			}
			if draft.ID == "" || draft.Status != publications.StatusDraft || draft.PublishedAt != nil {
				t.Fatalf("unexpected draft = %+v", draft)
			}

			got, err := repo.GetVideoPublication(ctx, draft.ID)
			if err != nil || !reflect.DeepEqual(got, draft) {
				t.Fatalf("GetVideoPublication = %+v, %v; want %+v", got, err, draft)
			}
			got.Tags[0] = "mutated"
			if again, _ := repo.GetVideoPublication(ctx, draft.ID); again.Tags[0] != "cs2" {
				t.Fatalf("caller mutation reached store: %+v", again.Tags)
			}

			published, err := repo.UpsertVideoPublication(ctx, publications.Publication{
				JobID:       "job-1",
				Variant:     "viral-60-clean",
				Revision:    "rev-1",
				URL:         "https://youtu.be/dQw4w9WgXcQ",
				Title:       "Ace en Mirage 4K",
				Description: "Ronda 12 completa",
				Tags:        []string{"cs2", "ace"},
				Status:      publications.StatusPublished,
			})
			if err != nil {
				t.Fatalf("UpsertVideoPublication(publish) error = %v", err)
			}
			if published.ID != draft.ID {
				t.Fatalf("upsert on same target minted new id %q, want %q", published.ID, draft.ID)
			}
			if published.RemoteID != "dQw4w9WgXcQ" || published.PublishedAt == nil || !published.CreatedAt.Equal(draft.CreatedAt) {
				t.Fatalf("unexpected published = %+v", published)
			}

			avg := 64.5
			statsAt := time.Now().UTC().Truncate(time.Millisecond)
			withStats, err := repo.UpdatePublicationStats(ctx, published.ID, publications.Stats{
				ViewCount:         1250,
				LikeCount:         98,
				CommentCount:      14,
				AvgViewPercentage: &avg,
				StatsUpdatedAt:    statsAt,
			})
			if err != nil {
				t.Fatalf("UpdatePublicationStats error = %v", err)
			}
			if withStats.ViewCount == nil || *withStats.ViewCount != 1250 || withStats.AvgViewPercentage == nil || *withStats.AvgViewPercentage != 64.5 {
				t.Fatalf("unexpected stats = %+v", withStats)
			}

			reSaved, err := repo.UpsertVideoPublication(ctx, publications.Publication{
				JobID:       "job-1",
				Variant:     "viral-60-clean",
				Revision:    "rev-1",
				URL:         "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
				Title:       "Ace en Mirage editado",
				Description: "Ronda 12",
				Tags:        []string{"cs2"},
				Status:      publications.StatusPublished,
			})
			if err != nil {
				t.Fatalf("UpsertVideoPublication(same remote) error = %v", err)
			}
			if reSaved.ViewCount == nil || *reSaved.ViewCount != 1250 {
				t.Fatalf("same remote_id lost stats = %+v", reSaved)
			}

			other, err := repo.UpsertVideoPublication(ctx, publications.Publication{
				JobID:     "job-1",
				Variant:   "viral-60-clean",
				Revision:  "rev-1",
				SegmentID: "play-2",
				URL:       "https://www.youtube.com/shorts/abc12345678",
				Title:     "Short 2",
				Status:    publications.StatusPublished,
			})
			if err != nil {
				t.Fatalf("UpsertVideoPublication(segment) error = %v", err)
			}

			filtered, err := repo.ListVideoPublications(ctx, publications.Filter{JobID: "job-1", SegmentID: "play-2"})
			if err != nil || len(filtered) != 1 || filtered[0].ID != other.ID {
				t.Fatalf("ListVideoPublications(segment filter) = %+v, %v", filtered, err)
			}

			if err := repo.DeleteVideoPublication(ctx, draft.ID); err != nil {
				t.Fatalf("DeleteVideoPublication error = %v", err)
			}
			if err := repo.DeleteVideoPublication(ctx, draft.ID); !errors.Is(err, publications.ErrNotFound) {
				t.Fatalf("DeleteVideoPublication(again) = %v, want ErrNotFound", err)
			}
		})
	}
}
