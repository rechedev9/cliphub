package terminalstate

import (
	"bytes"
	"errors"
	"io"
	"os"
	"testing"
)

type memStorage struct {
	files    map[string][]byte
	failPuts int
	puts     int
}

func (s *memStorage) Put(key string, r io.Reader) error {
	s.puts++
	if s.failPuts != 0 {
		s.failPuts--
		return errDiskFull
	}
	b, _ := io.ReadAll(r)
	s.files[key] = b
	return nil
}

func (s *memStorage) Open(key string) (io.ReadCloser, error) {
	b, ok := s.files[key]
	if !ok {
		return nil, os.ErrNotExist
	}
	return io.NopCloser(bytes.NewReader(b)), nil
}

func (s *memStorage) Exists(key string) (bool, error) {
	_, ok := s.files[key]
	return ok, nil
}

func readAll(t *testing.T, f *Files, s *memStorage, key string) string {
	t.Helper()
	rc, err := f.Open(s, key)
	if err != nil {
		t.Fatalf("Open(%s) = %v", key, err)
	}
	defer rc.Close()
	b, _ := io.ReadAll(rc)
	return string(b)
}

func TestAStateWriteIsRetried(t *testing.T) {
	s := &memStorage{files: map[string][]byte{}, failPuts: 2}
	f := NewFiles(0)

	if err := f.Put(s, "render/state.json", []byte("failed")); err != nil {
		t.Fatalf("Put = %v, want nil after a retry", err)
	}
	if string(s.files["render/state.json"]) != "failed" || s.puts != 3 {
		t.Fatalf("stored %q after %d puts, want failed after 3", s.files["render/state.json"], s.puts)
	}
}

func TestAStateTheDiskRefusesIsReadFromMemory(t *testing.T) {
	s := &memStorage{files: map[string][]byte{"render/state.json": []byte("queued")}, failPuts: -1}
	f := NewFiles(0)

	if err := f.Put(s, "render/state.json", []byte("failed")); err != nil {
		t.Fatalf("Put = %v, want nil once the state is kept in memory", err)
	}
	if got := readAll(t, f, s, "render/state.json"); got != "failed" {
		t.Fatalf("Open = %q, want the state kept in memory", got)
	}

	s.failPuts = 0
	if err := f.Put(s, "render/state.json", []byte("queued again")); err != nil {
		t.Fatal(err)
	}
	if got := readAll(t, f, s, "render/state.json"); got != "queued again" {
		t.Fatalf("Open after a stored write = %q, want the disk copy", got)
	}
}

func TestForgettingAPrefixDropsTheStatesKeptUnderIt(t *testing.T) {
	s := &memStorage{files: map[string][]byte{}, failPuts: -1}
	f := NewFiles(0)
	for _, key := range []string{"jobs/a/renders/v/status.json", "jobs/ab/renders/v/status.json"} {
		if err := f.Put(s, key, []byte("failed")); err != nil {
			t.Fatal(err)
		}
	}

	f.Forget("jobs/a")

	if _, err := f.Open(s, "jobs/a/renders/v/status.json"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("Open after Forget = %v, want not exist", err)
	}
	if got := readAll(t, f, s, "jobs/ab/renders/v/status.json"); got != "failed" {
		t.Fatalf("a sibling job lost its kept state: %q", got)
	}
	var none *Files
	none.Forget("jobs/a")
}

func TestNoFallbackWritesOnceAndReportsTheError(t *testing.T) {
	s := &memStorage{files: map[string][]byte{}, failPuts: -1}
	var f *Files

	if err := f.Put(s, "k", []byte("x")); !errors.Is(err, errDiskFull) {
		t.Fatalf("Put = %v, want the disk error", err)
	}
	if _, err := f.Open(s, "k"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("Open = %v, want not exist", err)
	}
}
