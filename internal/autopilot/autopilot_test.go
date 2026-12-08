package autopilot

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSettingsStoreRoundTripAndValidation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "autopilot", "settings.json")
	store, err := NewSettingsStore(path)
	if err != nil {
		t.Fatal(err)
	}
	got, err := store.Load()
	if err != nil || !got.Enabled || got.ScanIntervalMinutes != DefaultScanIntervalMinutes {
		t.Fatalf("default Load = %+v, %v", got, err)
	}
	saved, err := store.Save(Settings{Enabled: false, ScanIntervalMinutes: 30})
	if err != nil || saved.Enabled || saved.ScanIntervalMinutes != 30 {
		t.Fatalf("Save = %+v, %v", saved, err)
	}
	reloaded, err := store.Load()
	if err != nil || reloaded != saved {
		t.Fatalf("reloaded = %+v, %v (want %+v)", reloaded, err, saved)
	}
	if _, err := store.Save(Settings{Enabled: true, ScanIntervalMinutes: -5}); err == nil {
		t.Fatal("expected error for negative interval")
	}
}

func TestFindFaceitDemoInDownloads(t *testing.T) {
	dir := t.TempDir()
	playedAt := time.Date(2026, 12, 8, 15, 0, 0, 0, time.UTC)

	matchFile := filepath.Join(dir, "1-abcd1234-ef56-7890-de_mirage.dem.zst")
	otherFile := filepath.Join(dir, "other_match.dem")
	partialFile := filepath.Join(dir, "1-abcd1234-ef56-7890.dem.crdownload")
	for _, f := range []string{matchFile, otherFile, partialFile} {
		if err := os.WriteFile(f, []byte("HL2DEMO!"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.Chtimes(otherFile, playedAt.Add(-48*time.Hour), playedAt.Add(-48*time.Hour))

	found, ok := FindFaceitDemoInDownloads(dir, "1-abcd1234-ef56-7890", playedAt)
	if !ok || found != matchFile {
		t.Fatalf("FindFaceitDemoInDownloads(by id) = %q, %v (want %q)", found, ok, matchFile)
	}

	tsDir := t.TempDir()
	tsFile := filepath.Join(tsDir, "faceit-mirage.dem")
	if err := os.WriteFile(tsFile, []byte("HL2DEMO!"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(tsFile, playedAt.Add(35*time.Minute), playedAt.Add(35*time.Minute))

	found, ok = FindFaceitDemoInDownloads(tsDir, "1-99999999-1111", playedAt)
	if !ok || found != tsFile {
		t.Fatalf("FindFaceitDemoInDownloads(by timestamp) = %q, %v (want %q)", found, ok, tsFile)
	}

	_ = os.Chtimes(tsFile, playedAt.Add(10*time.Hour), playedAt.Add(10*time.Hour))
	if found, ok = FindFaceitDemoInDownloads(tsDir, "1-99999999-1111", playedAt); ok {
		t.Fatalf("expected miss outside timestamp window, got %q", found)
	}
}
