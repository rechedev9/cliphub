package voicecomms

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/storage"
)

func TestEnsureTeamSpeakStoredAndLoadByIndex(t *testing.T) {
	srcDir := t.TempDir()
	trackPath := filepath.Join(srcDir, "speaker.ogg")
	if err := os.WriteFile(trackPath, []byte("OggS-fake-teamspeak-audio"), 0o600); err != nil {
		t.Fatal(err)
	}
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	jobID := uuid.New()
	in := TeamSpeakInput{
		JobID:    jobID,
		DemoHash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		Target:   "76561198000000001",
		Tickrate: 64,
		OffsetMS: 0,
		Tracks: []TeamSpeakTrack{
			{
				Track:      1,
				SteamID64:  "76561198000000001",
				Label:      "IGL",
				Path:       trackPath,
				DurationMS: 5000,
				Speech:     [][2]int64{{1000, 2500}},
			},
		},
	}
	stored, err := EnsureTeamSpeakStored(context.Background(), store, in)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Result.Availability != Available || stored.Result.ExtractorVersion != TeamSpeakExtractorVersion {
		t.Fatalf("unexpected result: %+v", stored.Result)
	}
	if len(stored.Result.Index.Tracks) != 1 || len(stored.Result.Activity) != 1 {
		t.Fatalf("unexpected tracks/activity: %+v %+v", stored.Result.Index.Tracks, stored.Result.Activity)
	}

	cached, err := EnsureTeamSpeakStored(context.Background(), store, in)
	if err != nil {
		t.Fatal(err)
	}
	if cached.IndexHash != stored.IndexHash {
		t.Fatalf("cache miss: %s != %s", cached.IndexHash, stored.IndexHash)
	}

	loaded, err := LoadStoredByIndex(context.Background(), store, stored.IndexKey, stored.IndexHash, TeamSpeakExtractorVersion)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.IndexHash != stored.IndexHash {
		t.Fatalf("loaded hash mismatch: %s != %s", loaded.IndexHash, stored.IndexHash)
	}
}
