package main

import (
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"

	"github.com/rechedev9/cliphub/internal/storage"
)

const dataTempDirName = "tmp"

var (
	interruptedWriteFile = regexp.MustCompile(`^\.(upload-\d+|.+\.attempt-\d+(\.[A-Za-z0-9]+)?|.+\.[A-Za-z0-9]+-\d+)$`)
	interruptedWorkDir   = regexp.MustCompile(`^\.(compile-work|neon-overlay|subscribe-sprite)-\d+$`)
)

func useDataTempDir(dataDir string) error {
	root, err := filepath.Abs(dataDir)
	if err != nil {
		return fmt.Errorf("resolve data directory: %w", err)
	}
	dir := filepath.Join(root, dataTempDirName)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create temporary directory: %w", err)
	}
	if err := emptyDir(dir); err != nil {
		log.Printf("startup: remove old temporary files: %v", err)
	}
	if err := removeInterruptedWrites(root); err != nil {
		log.Printf("startup: remove interrupted writes: %v", err)
	}
	for _, name := range []string{"TMPDIR", "TMP", "TEMP"} {
		if err := os.Setenv(name, dir); err != nil {
			return fmt.Errorf("set %s: %w", name, err)
		}
	}
	return nil
}

func emptyDir(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var failed []error
	for _, entry := range entries {
		failed = append(failed, os.RemoveAll(filepath.Join(dir, entry.Name())))
	}
	return errors.Join(failed...)
}

func removeInterruptedWrites(root string) error {
	root = storage.FollowLink(root)
	var failed []error
	walkErr := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		switch {
		case err != nil:
			failed = append(failed, err)
		case entry.IsDir() && interruptedWorkDir.MatchString(entry.Name()):
			failed = append(failed, os.RemoveAll(path))
			return filepath.SkipDir
		case entry.Type().IsRegular() && interruptedWriteFile.MatchString(entry.Name()):
			failed = append(failed, os.Remove(path))
		}
		return nil
	})
	return errors.Join(append(failed, walkErr)...)
}
