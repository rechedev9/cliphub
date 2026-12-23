package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
)

func TestDataFolderIsWhereStudioMovedTheLibrary(t *testing.T) {
	userData, moved := t.TempDir(), t.TempDir()
	s := &studio{sessionPath: filepath.Join(userData, "agent-session.json")}
	if got := s.dataFolder(); got != "" {
		t.Fatalf("data folder of a new profile = %q, want none", got)
	}
	link := filepath.Join(userData, "data")
	if runtime.GOOS == "windows" {
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, moved).CombinedOutput(); err != nil {
			t.Fatalf("mklink: %v: %s", err, out)
		}
	} else if err := os.Symlink(moved, link); err != nil {
		t.Fatal(err)
	}

	got, err := os.Stat(s.dataFolder())
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.Stat(moved)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(got, want) || s.dataFolder() == link {
		t.Fatalf("data folder = %q, want %q", s.dataFolder(), moved)
	}
}
