package store

import (
	"context"

	"github.com/rechedev9/cliphub/internal/publications"
)

type PublicationRepository interface {
	ListVideoPublications(ctx context.Context, filter publications.Filter) ([]publications.Publication, error)
	GetVideoPublication(ctx context.Context, id string) (publications.Publication, error)
	UpsertVideoPublication(ctx context.Context, pub publications.Publication) (publications.Publication, error)
	DeleteVideoPublication(ctx context.Context, id string) error
	UpdatePublicationStats(ctx context.Context, id string, stats publications.Stats) (publications.Publication, error)
}
