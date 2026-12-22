package httpapi

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/rechedev9/cliphub/internal/diskfiles"
	"github.com/rechedev9/cliphub/internal/storage"
)

func TestPCDemoScanSkipsTheOriginalCopyOfAMovedLibrary(t *testing.T) {
	root := t.TempDir()
	original := filepath.Join(root, "disk", "old-library")
	for _, file := range []string{filepath.Join(original, "demos", "moved.dem"), filepath.Join(root, "disk", "mine", "own.dem")} {
		if err := os.MkdirAll(filepath.Dir(file), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("demo"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	userData := filepath.Join(root, "profile")
	local, err := storage.NewLocal(filepath.Join(userData, "data"))
	if err != nil {
		t.Fatal(err)
	}
	location, err := json.Marshal(map[string]string{"original": original})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(userData, "data-location.json"), location, 0o600); err != nil {
		t.Fatal(err)
	}
	h := &Handlers{storage: local}
	dataDir, ok := h.storageDataDir(nil)
	if !ok {
		t.Fatal("no data dir")
	}

	found := diskfiles.ScanDemos([]string{filepath.Join(root, "disk")}, h.demoScanExclusions(dataDir))

	if len(found) != 1 || filepath.Base(found[0].Path) != "own.dem" {
		t.Fatalf("PC demos = %+v, want only own.dem", found)
	}
}
