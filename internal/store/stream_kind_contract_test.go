package store

import (
	"context"
	"testing"

	"github.com/rechedev9/cliphub/internal/streamclips"
)

func TestStreamSetAcquiredFillsTheKindFromTheLength(t *testing.T) {
	tests := []struct {
		name    string
		kind    streamclips.SourceKind
		seconds float64
		want    streamclips.SourceKind
	}{
		{name: "unknown and long", seconds: 7200, want: streamclips.SourceKindVOD},
		{name: "unknown and short", seconds: 42, want: streamclips.SourceKindClip},
		{name: "a known vod stays one when it is short", kind: streamclips.SourceKindVOD, seconds: 42, want: streamclips.SourceKindVOD},
		{name: "a known clip stays one when it is long", kind: streamclips.SourceKindClip, seconds: 90, want: streamclips.SourceKindClip},
	}
	for name, repo := range streamRepositoriesUnderTest(t) {
		for _, tt := range tests {
			t.Run(name+"/"+tt.name, func(t *testing.T) {
				ctx := context.Background()
				job := &streamclips.Job{Status: streamclips.StatusAcquiring, SourcePath: "streams/source.mp4", SourceKind: tt.kind}
				if err := repo.Create(ctx, job); err != nil {
					t.Fatal(err)
				}
				if err := repo.SetAcquired(ctx, job.ID, streamclips.SourceProbe{DurationSeconds: tt.seconds}, "sha", ""); err != nil {
					t.Fatal(err)
				}
				got, err := repo.Get(ctx, job.ID)
				if err != nil {
					t.Fatal(err)
				}
				if got.SourceKind != tt.want {
					t.Fatalf("source kind = %q, want %q", got.SourceKind, tt.want)
				}
			})
		}
	}
}
