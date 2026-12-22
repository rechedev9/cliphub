package main

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/rechedev9/cliphub/internal/tempenv"
)

const (
	dataTempDirName = "cliphub-tmp"
	dataTempMarker  = ".cliphub-temp"

	abandonedAfter = 24 * time.Hour
)

var (
	interruptedWriteFile = regexp.MustCompile(`^\.(upload-\d+|.+\.attempt-\d+(\.[A-Za-z0-9]+)?|.+\.[A-Za-z0-9]+-\d+)$`)
	interruptedWorkDir   = regexp.MustCompile(`^\.(compile-work|neon-overlay|subscribe-sprite)-\d+$`)

	artifactDirs = []string{
		"compiled-videos", "demos", "editor-assets", "editor-jobs", "gameassets", "jobs", "library",
		"mapgeo", "overlay-images", "player-images", "replay-video", "stream-jobs", "voice",
	}
)

func useDataTempDir(dataDir string) error {
	root, err := filepath.Abs(dataDir)
	if err != nil {
		return fmt.Errorf("resolve data directory: %w", err)
	}
	if err := removeInterruptedWrites(root, time.Now().Add(-abandonedAfter)); err != nil {
		log.Printf("startup: remove interrupted writes: %v", err)
	}
	dir := filepath.Join(root, dataTempDirName)
	if err := claimTempDir(dir); err != nil {
		log.Printf("startup: keeping the system temporary folder: %v", err)
		return nil
	}
	if err := emptyTempDir(dir); err != nil {
		log.Printf("startup: remove old temporary files: %v", err)
	}
	return tempenv.Redirect(dir)
}

func claimTempDir(dir string) error {
	if err := os.Mkdir(dir, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("%s is a link or a file", dir)
	}
	marker := filepath.Join(dir, dataTempMarker)
	info, err = os.Lstat(marker)
	switch {
	case err == nil && info.Mode().IsRegular():
		return nil
	case err == nil:
		return fmt.Errorf("%s is not a regular file", marker)
	case !errors.Is(err, fs.ErrNotExist):
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("%s holds files that Studio did not put there", dir)
	}
	return os.WriteFile(marker, nil, 0o600)
}

func emptyTempDir(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var failed []error
	for _, entry := range entries {
		if entry.Name() != dataTempMarker {
			failed = append(failed, os.RemoveAll(filepath.Join(dir, entry.Name())))
		}
	}
	return errors.Join(failed...)
}

func removeInterruptedWrites(root string, cutoff time.Time) error {
	var failed []error
	walkErr := fs.WalkDir(os.DirFS(root), ".", func(name string, entry fs.DirEntry, err error) error {
		path := filepath.Join(root, filepath.FromSlash(name))
		switch {
		case err != nil:
			failed = append(failed, err)
		case name == ".":
			return nil
		case !strings.Contains(name, "/") && !(entry.IsDir() && slices.Contains(artifactDirs, strings.ToLower(name))):
			if entry.IsDir() {
				return fs.SkipDir
			}
		case entry.IsDir() && interruptedWorkDir.MatchString(entry.Name()):
			if untouchedSince(path, cutoff) {
				failed = append(failed, os.RemoveAll(path))
			}
			return fs.SkipDir
		case entry.Type().IsRegular() && interruptedWriteFile.MatchString(entry.Name()):
			if untouchedSince(path, cutoff) {
				failed = append(failed, os.Remove(path))
			}
		}
		return nil
	})
	return errors.Join(append(failed, walkErr)...)
}

func untouchedSince(path string, cutoff time.Time) bool {
	untouched := true
	err := filepath.WalkDir(path, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if info.ModTime().After(cutoff) {
			untouched = false
			return fs.SkipAll
		}
		return nil
	})
	return err == nil && untouched
}
