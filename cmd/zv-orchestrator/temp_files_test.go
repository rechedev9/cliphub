package main

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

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
		path := filepath.Join(append([]string{dataDir}, parts...)...)
		if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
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
	attempt, _, err := filecommit.Attempt(filepath.Join(dataDir, "videos", "compiled.mp4"))
	if err != nil {
		t.Fatal(err)
	}

	leftovers := []string{
		write(dataTempDirName, "zv-render-1", "clip.mp4"),
		write(dataTempDirName, "multipart-1"),
		write("demos", filepath.Base(partial)),
		write("videos", filepath.Base(attempt)),
		write("voice", "match", ".upload-123"),
		write("videos", ".compile-work-123", "seg-000.mp4"),
	}
	kept := []string{
		filepath.Join(dataDir, "demos", "match.dem"),
		write("videos", "compiled.mp4"),
		write("voice", "match", "track.opus"),
		write(dataDirLeaseFilename),
	}

	if err := useDataTempDir(dataDir); err != nil {
		t.Fatal(err)
	}
	for _, path := range leftovers {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Errorf("%s survived the start: %v", path, err)
		}
	}
	for _, path := range kept {
		if _, err := os.Stat(path); err != nil {
			t.Errorf("%s was removed: %v", path, err)
		}
	}
}
