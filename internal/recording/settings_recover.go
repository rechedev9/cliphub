package recording

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/google/uuid"
)

func SettingsJournalPath() (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("locate capture settings recovery directory: %w", err)
	}
	return filepath.Join(root, "cliphub-studio", "capture-settings", "journal.json"), nil
}

func RecoverSettingsJournal(journalPath string, directories []string, ownerAlive func(int) (bool, error)) error {
	roots, err := settingsRoots(directories)
	if err != nil {
		return err
	}
	return recoverSettingsJournal(journalPath, roots, ownerAlive)
}

func settingsRoots(directories []string) ([]string, error) {
	roots := []string{}
	for _, dir := range directories {
		resolved, err := filepath.EvalSymlinks(dir)
		if err != nil {
			return nil, fmt.Errorf("resolve capture settings directory: %w", err)
		}
		absolute, err := filepath.Abs(resolved)
		if err != nil {
			return nil, err
		}
		if !slices.Contains(roots, absolute) {
			roots = append(roots, absolute)
		}
	}
	slices.Sort(roots)
	return roots, nil
}

func recoverSettingsJournal(journalPath string, roots []string, ownerAlive func(int) (bool, error)) error {
	if err := os.MkdirAll(filepath.Dir(journalPath), 0700); err != nil {
		return err
	}
	if f, err := os.Open(journalPath); err == nil {
		var previous SettingsJournal
		dec := json.NewDecoder(io.LimitReader(f, maxSettingsJournalBytes+1))
		dec.DisallowUnknownFields()
		decodeErr := dec.Decode(&previous)
		if decodeErr == nil && dec.Decode(new(any)) != io.EOF {
			decodeErr = fmt.Errorf("trailing recovery journal data")
		}
		closeErr := f.Close()
		if decodeErr != nil {
			return fmt.Errorf("read settings recovery journal: %w", decodeErr)
		}
		if closeErr != nil {
			return closeErr
		}
		previous.path = journalPath
		if previous.SchemaVersion != "1.0" || (!previous.Restored && !slices.Equal(previous.Directories, roots)) {
			return fmt.Errorf("settings recovery journal does not match the current CS2 configuration directories")
		}
		if !previous.Restored {
			if ownerAlive == nil {
				return fmt.Errorf("capture recovery requires checking the prior recorder process")
			}
			alive, err := ownerAlive(previous.OwnerPID)
			if err != nil {
				return err
			}
			if alive {
				return fmt.Errorf("another recorder still owns the settings journal")
			}
			if err := previous.Restore(); err != nil {
				return err
			}
		}
		if err := os.Rename(journalPath, journalPath+".recovered-"+uuid.NewString()); err != nil {
			return err
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	return nil
}

func RestoreCaptureSettings(cs2Path string) error {
	journal, err := SettingsJournalPath()
	if err != nil {
		return err
	}
	directories := CS2SettingsDirectories(cs2Path)
	if len(directories) == 0 {
		return nil
	}
	return RecoverSettingsJournal(journal, directories, SettingsOwnerAlive)
}

func CS2SettingsDirectories(cs2Exe string) []string {
	var roots []string
	if dir := steamRootFromCS2Path(cs2Exe); dir != "" {
		roots = append(roots, dir)
	}
	if pf := os.Getenv("ProgramFiles(x86)"); pf != "" {
		roots = append(roots, filepath.Join(pf, "Steam"))
	}
	roots = append(roots, `C:\Program Files (x86)\Steam`)

	seen := map[string]bool{}
	var paths []string
	for _, root := range roots {
		matches, _ := filepath.Glob(filepath.Join(root, "userdata", "*", "730", "local", "cfg"))
		for _, match := range matches {
			if seen[match] {
				continue
			}
			seen[match] = true
			paths = append(paths, match)
		}
	}
	return paths
}

func steamRootFromCS2Path(cs2Exe string) string {
	dir := filepath.Dir(cs2Exe)
	for {
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		if strings.EqualFold(filepath.Base(dir), "steamapps") {
			return parent
		}
		dir = parent
	}
}
