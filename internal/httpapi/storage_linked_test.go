package httpapi

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/rechedev9/cliphub/internal/diskfiles"
	"github.com/rechedev9/cliphub/internal/storage"
)

func TestStorageListsStudioFilesOfALinkedDataFolder(t *testing.T) {
	target := t.TempDir()
	link := filepath.Join(t.TempDir(), "data")
	if runtime.GOOS == "windows" {
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, target).CombinedOutput(); err != nil {
			t.Fatalf("mklink: %v: %s", err, out)
		}
	} else if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	local, err := storage.NewLocal(link)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(target, "demos"), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "demos", "a.dem"), []byte("demo"), 0o600); err != nil {
		t.Fatal(err)
	}

	dataDir, ok := (&Handlers{storage: local}).storageDataDir(nil)
	files, err := diskfiles.ScanStudio(dataDir)
	if !ok || err != nil {
		t.Fatalf("storageDataDir = %q, %v; ScanStudio: %v", dataDir, ok, err)
	}

	want, err := os.Stat(filepath.Join(target, "demos", "a.dem"))
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 1 {
		t.Fatalf("files = %+v, want the demo", files)
	}
	if got, err := os.Stat(files[0].Path); err != nil || !os.SameFile(got, want) {
		t.Fatalf("listed %q, want the demo in the linked folder", files[0].Path)
	}
}
