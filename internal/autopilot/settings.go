package autopilot

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sync"

	"github.com/rechedev9/cliphub/internal/filecommit"
)

const (
	SettingsSchemaVersion      = "cliphub.autopilot-settings/v1"
	DefaultScanIntervalMinutes = 15
	MinScanIntervalMinutes     = 1
	MaxScanIntervalMinutes     = 1440
)

type Settings struct {
	Enabled             bool `json:"enabled"`
	ScanIntervalMinutes int  `json:"scan_interval_minutes"`
}

func DefaultSettings() Settings {
	return Settings{
		Enabled:             true,
		ScanIntervalMinutes: DefaultScanIntervalMinutes,
	}
}

func (s Settings) Normalize() (Settings, error) {
	if s.ScanIntervalMinutes == 0 {
		s.ScanIntervalMinutes = DefaultScanIntervalMinutes
	}
	if s.ScanIntervalMinutes < MinScanIntervalMinutes || s.ScanIntervalMinutes > MaxScanIntervalMinutes {
		return Settings{}, fmt.Errorf("scan_interval_minutes must be between %d and %d", MinScanIntervalMinutes, MaxScanIntervalMinutes)
	}
	return s, nil
}

type settingsFile struct {
	SchemaVersion       string `json:"schema_version"`
	Enabled             bool   `json:"enabled"`
	ScanIntervalMinutes int    `json:"scan_interval_minutes"`
}

type SettingsStore struct {
	path string
	mu   sync.Mutex
}

func NewSettingsStore(path string) (*SettingsStore, error) {
	if path == "" {
		return nil, errors.New("autopilot settings store path is required")
	}
	return &SettingsStore{path: path}, nil
}

func (s *SettingsStore) Load() (Settings, error) {
	if s == nil {
		return DefaultSettings(), nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

func (s *SettingsStore) Save(next Settings) (Settings, error) {
	if s == nil {
		return Settings{}, errors.New("autopilot settings store is not configured")
	}
	normalized, err := next.Normalize()
	if err != nil {
		return Settings{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.writeLocked(normalized); err != nil {
		return Settings{}, err
	}
	return normalized, nil
}

func (s *SettingsStore) loadLocked() (Settings, error) {
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return DefaultSettings(), nil
	}
	if err != nil {
		return Settings{}, fmt.Errorf("read autopilot settings: %w", err)
	}
	var file settingsFile
	if err := json.Unmarshal(data, &file); err != nil {
		return Settings{}, fmt.Errorf("decode autopilot settings: %w", err)
	}
	if file.SchemaVersion != "" && file.SchemaVersion != SettingsSchemaVersion {
		return Settings{}, fmt.Errorf("autopilot settings schema %q is not supported", file.SchemaVersion)
	}
	return Settings{
		Enabled:             file.Enabled,
		ScanIntervalMinutes: file.ScanIntervalMinutes,
	}.Normalize()
}

func (s *SettingsStore) writeLocked(settings Settings) error {
	data, err := json.MarshalIndent(settingsFile{
		SchemaVersion:       SettingsSchemaVersion,
		Enabled:             settings.Enabled,
		ScanIntervalMinutes: settings.ScanIntervalMinutes,
	}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode autopilot settings: %w", err)
	}
	attempt, cleanup, err := filecommit.Attempt(s.path)
	if err != nil {
		return fmt.Errorf("stage autopilot settings: %w", err)
	}
	defer cleanup()
	if err := os.WriteFile(attempt, data, 0o600); err != nil {
		return fmt.Errorf("write autopilot settings: %w", err)
	}
	if err := filecommit.Commit(attempt, s.path); err != nil {
		return fmt.Errorf("commit autopilot settings: %w", err)
	}
	return nil
}
