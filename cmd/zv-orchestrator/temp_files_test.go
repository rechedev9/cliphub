package main

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/storage"
)

const printTempDirVariable = "ZV_TEST_PRINT_TEMP_DIR"

func keepTempEnvironment(t *testing.T) {
	t.Helper()
	for _, name := range []string{"TMPDIR", "TMP", "TEMP"} {
		t.Setenv(name, os.Getenv(name))
	}
}

func TestDataTempDirChild(t *testing.T) {
	if os.Getenv(printTempDirVariable) != "1" {
		t.Skip("runs as a child of TestDataTempDirReachesThisProcessAndItsChildren")
	}
	fmt.Printf("tempdir=%s\n", os.TempDir())
}

func TestDataTempDirReachesThisProcessAndItsChildren(t *testing.T) {
	keepTempEnvironment(t)
	dataDir := t.TempDir()
	want := filepath.Join(dataDir, dataTempDirName)
	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}

	f, err := os.CreateTemp("", "zv-demo-*.dem")
	if err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	if got := filepath.Dir(f.Name()); got != want {
		t.Fatalf("temporary file in %s, want %s", got, want)
	}

	child := exec.Command(os.Args[0], "-test.run=^TestDataTempDirChild$", "-test.v")
	child.Env = append(os.Environ(), printTempDirVariable+"=1")
	out, err := child.CombinedOutput()
	if err != nil {
		t.Fatalf("child: %v: %s", err, out)
	}
	if !strings.Contains(string(out), "tempdir="+want) {
		t.Fatalf("child temp directory is not %s:\n%s", want, out)
	}
}

func writeFile(t *testing.T, path string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func age(t *testing.T, root string) {
	t.Helper()
	old := time.Now().Add(-abandonedAfter - time.Hour)
	err := filepath.WalkDir(root, func(path string, _ fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		return os.Chtimes(path, old, old)
	})
	if err != nil {
		t.Fatal(err)
	}
}

func assertGone(t *testing.T, paths ...string) {
	t.Helper()
	for _, path := range paths {
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			t.Errorf("%s survived the start: %v", path, err)
		}
	}
}

func assertKept(t *testing.T, paths ...string) {
	t.Helper()
	for _, path := range paths {
		if _, err := os.Stat(path); err != nil {
			t.Errorf("%s was removed: %v", path, err)
		}
	}
}

type spyReader struct {
	spy  func()
	done bool
}

func (r *spyReader) Read(p []byte) (int, error) {
	if r.done {
		return 0, io.EOF
	}
	r.done = true
	r.spy()
	return copy(p, "demo"), nil
}

func TestDataTempDirRemovesWhatACrashLeft(t *testing.T) {
	keepTempEnvironment(t)
	dataDir := t.TempDir()
	write := func(parts ...string) string {
		t.Helper()
		return writeFile(t, filepath.Join(append([]string{dataDir}, parts...)...))
	}
	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}

	files, err := storage.NewLocal(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	var partial string
	spy := &spyReader{spy: func() {
		matches, err := filepath.Glob(filepath.Join(dataDir, "demos", ".*"))
		if err != nil || len(matches) != 1 {
			t.Fatalf("partial demo copy: %v %v", matches, err)
		}
		partial = matches[0]
	}}
	if err := files.Put("demos/match.dem", spy); err != nil {
		t.Fatal(err)
	}
	attempt, _, err := filecommit.Attempt(filepath.Join(dataDir, "compiled-videos", "compiled.mp4"))
	if err != nil {
		t.Fatal(err)
	}

	leftovers := []string{
		write(dataTempDirName, "zv-render-1", "clip.mp4"),
		write(dataTempDirName, "multipart-1"),
		write("demos", filepath.Base(partial)),
		write("compiled-videos", filepath.Base(attempt)),
		write("voice", "match", ".upload-123"),
		write("compiled-videos", ".compile-work-123", "seg-000.mp4"),
	}
	kept := []string{
		filepath.Join(dataDir, "demos", "match.dem"),
		write("compiled-videos", "compiled.mp4"),
		write("voice", "match", "track.opus"),
		write(dataDirLeaseFilename),
	}

	age(t, dataDir)
	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	assertGone(t, leftovers...)
	assertKept(t, kept...)
}

func TestDataTempDirLeavesRecentWritesOfOtherProcesses(t *testing.T) {
	keepTempEnvironment(t)
	dataDir := t.TempDir()
	videos := filepath.Join(dataDir, "compiled-videos")
	attempt := writeFile(t, filepath.Join(videos, ".compiled.attempt-1.mp4"))
	segment := writeFile(t, filepath.Join(videos, ".compile-work-1", "seg-000.mp4"))
	overlay := writeFile(t, filepath.Join(videos, ".neon-overlay-1", "frame.png"))
	sprite := writeFile(t, filepath.Join(videos, ".subscribe-sprite-1", "frame.png"))
	age(t, videos)
	now := time.Now()
	for _, path := range []string{attempt, segment, filepath.Dir(overlay), sprite} {
		if err := os.Chtimes(path, now, now); err != nil {
			t.Fatal(err)
		}
	}

	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	assertKept(t, attempt, segment, overlay, sprite)
}

func TestDataTempDirLeavesAFolderWithForeignFiles(t *testing.T) {
	keepTempEnvironment(t)
	dataDir := t.TempDir()
	t.Setenv("TMP", "before")
	theirs := writeFile(t, filepath.Join(dataDir, dataTempDirName, ".notes.txt-1"))
	legacy := writeFile(t, filepath.Join(dataDir, "tmp", "theirs.txt"))
	age(t, dataDir)

	for range 2 {
		if err := useDataTempDir(dataDir); err != nil {
			t.Fatal(err)
		}
	}
	assertKept(t, theirs, legacy)
	if got := os.Getenv("TMP"); got != "before" {
		t.Errorf("TMP = %s, want the folder Studio does not own to stay unused", got)
	}
}

func TestDataTempDirSweepsOnlyTheFoldersStudioWrites(t *testing.T) {
	keepTempEnvironment(t)
	dataDir := t.TempDir()
	theirs := []string{
		writeFile(t, filepath.Join(dataDir, ".settings.json-2024")),
		writeFile(t, filepath.Join(dataDir, "backup", ".notes.txt-1")),
		writeFile(t, filepath.Join(dataDir, "backup", ".compile-work-1", "seg-000.mp4")),
	}
	age(t, dataDir)
	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	assertKept(t, theirs...)
}

func TestDataTempDirNeverEmptiesALink(t *testing.T) {
	keepTempEnvironment(t)
	dataDir, elsewhere := t.TempDir(), t.TempDir()
	marker := writeFile(t, filepath.Join(elsewhere, dataTempMarker))
	theirs := writeFile(t, filepath.Join(elsewhere, "theirs.txt"))
	linkDir(t, elsewhere, filepath.Join(dataDir, dataTempDirName))

	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	assertKept(t, marker, theirs)
}

func TestDataTempDirSweepsADataFolderThatIsALink(t *testing.T) {
	keepTempEnvironment(t)
	target, elsewhere := t.TempDir(), t.TempDir()
	dataDir := filepath.Join(t.TempDir(), "data")
	linkDir(t, target, dataDir)
	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	leftovers := []string{
		writeFile(t, filepath.Join(target, "compiled-videos", ".compiled.attempt-1.mp4")),
		writeFile(t, filepath.Join(target, "compiled-videos", ".compile-work-1", "seg-000.mp4")),
		writeFile(t, filepath.Join(target, dataTempDirName, "zv-render-1", "clip.mp4")),
	}
	outside := []string{
		writeFile(t, filepath.Join(elsewhere, ".upload-1")),
		writeFile(t, filepath.Join(elsewhere, ".compile-work-1", "seg-000.mp4")),
	}
	linkDir(t, elsewhere, filepath.Join(target, "linked"))
	linkDir(t, elsewhere, filepath.Join(target, "compiled-videos", ".neon-overlay-1"))
	age(t, filepath.Join(target, "compiled-videos", ".compile-work-1"))
	for _, path := range []string{leftovers[0], leftovers[2], outside[0], outside[1], filepath.Dir(outside[1])} {
		old := time.Now().Add(-abandonedAfter - time.Hour)
		if err := os.Chtimes(path, old, old); err != nil {
			t.Fatal(err)
		}
	}

	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	assertGone(t, leftovers...)
	assertKept(t, outside...)
}
