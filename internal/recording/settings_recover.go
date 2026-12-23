package recording

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/winproc"
)

func SettingsJournalPath() (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("locate capture settings recovery directory: %w", err)
	}
	return filepath.Join(root, "cliphub-studio", "capture-settings", "journal.json"), nil
}

func RecoverSettingsJournal(journalPath string, ownerAlive func(int) (bool, error)) error {
	return recoverSettingsJournal(journalPath, ownerAlive)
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

func recoverSettingsJournal(journalPath string, ownerAlive func(int) (bool, error)) error {
	if err := os.MkdirAll(filepath.Dir(journalPath), 0700); err != nil {
		return err
	}
	previous, err := readSettingsJournal(journalPath)
	if os.IsNotExist(err) {
		return nil
	}
	if errors.Is(err, errUnreadableJournal) {
		log.Printf("capture settings: set aside an unreadable recovery journal: %v", err)
		return os.Rename(journalPath, journalPath+".unreadable-"+uuid.NewString())
	}
	if err != nil {
		return err
	}
	if previous.Restored {
		return os.Remove(journalPath)
	}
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
	return os.Rename(journalPath, journalPath+".recovered-"+uuid.NewString())
}

var errUnreadableJournal = errors.New("read settings recovery journal")

func readSettingsJournal(journalPath string) (*SettingsJournal, error) {
	f, err := os.Open(journalPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var previous SettingsJournal
	dec := json.NewDecoder(io.LimitReader(f, maxSettingsJournalBytes+1))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&previous); err != nil {
		return nil, fmt.Errorf("%w: %v", errUnreadableJournal, err)
	}
	if dec.Decode(new(any)) != io.EOF {
		return nil, fmt.Errorf("%w: trailing data", errUnreadableJournal)
	}
	if previous.SchemaVersion != "1.0" {
		return nil, fmt.Errorf("%w: schema %q", errUnreadableJournal, previous.SchemaVersion)
	}
	previous.path = journalPath
	return &previous, nil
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
	if err := waitForCS2Exit(10*time.Second, winproc.Running); err != nil {
		return err
	}
	return RecoverSettingsJournal(journal, SettingsOwnerAlive)
}

func waitForCS2Exit(limit time.Duration, running func(string) (bool, error)) error {
	deadline := time.Now().Add(limit)
	for {
		open, err := running("cs2.exe")
		if err != nil {
			return fmt.Errorf("check for cs2.exe before restoring settings: %w", err)
		}
		if !open {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("cs2.exe is still running; the settings recovery journal is kept")
		}
		time.Sleep(500 * time.Millisecond)
	}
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
