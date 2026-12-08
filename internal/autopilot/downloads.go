package autopilot

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	downloadMatchBefore = 5 * time.Minute
	downloadMatchAfter  = 3 * time.Hour
)

func DefaultDownloadsDir() string {
	home, err := os.UserHomeDir()
	if err != nil || strings.TrimSpace(home) == "" {
		return ""
	}
	return filepath.Join(home, "Downloads")
}

func IsDemoFileName(name string) bool {
	lower := strings.ToLower(strings.TrimSpace(name))
	return strings.HasSuffix(lower, ".dem") || strings.HasSuffix(lower, ".dem.zst")
}

func IsValidDemoPath(path string) bool {
	trimmed := strings.TrimSpace(path)
	if trimmed == "" || !IsDemoFileName(trimmed) {
		return false
	}
	link, err := os.Lstat(trimmed)
	if err != nil || link.Mode()&os.ModeSymlink != 0 {
		return false
	}
	info, err := os.Stat(trimmed)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return false
	}
	return true
}

type downloadCandidate struct {
	path    string
	modTime time.Time
	isDem   bool
}

func FindFaceitDemoInDownloads(downloadsDir, externalID string, playedAt time.Time) (string, bool) {
	dir := strings.TrimSpace(downloadsDir)
	if dir == "" {
		return "", false
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", false
	}
	tokens := matchTokens(externalID)
	var byID []downloadCandidate
	var byTime []downloadCandidate
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !IsDemoFileName(name) {
			continue
		}
		fullPath := filepath.Join(dir, name)
		if !IsValidDemoPath(fullPath) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		cand := downloadCandidate{
			path:    fullPath,
			modTime: info.ModTime().UTC(),
			isDem:   strings.HasSuffix(strings.ToLower(name), ".dem"),
		}
		lower := strings.ToLower(name)
		matchedID := false
		for _, tok := range tokens {
			if strings.Contains(lower, tok) {
				matchedID = true
				break
			}
		}
		if matchedID {
			byID = append(byID, cand)
			continue
		}
		if !playedAt.IsZero() && matchesTimestampWindow(cand.modTime, playedAt.UTC()) {
			byTime = append(byTime, cand)
		}
	}
	if len(byID) > 0 {
		sortCandidates(byID)
		return byID[0].path, true
	}
	if len(byTime) > 0 {
		sortCandidates(byTime)
		return byTime[0].path, true
	}
	return "", false
}

func matchTokens(externalID string) []string {
	trimmed := strings.ToLower(strings.TrimSpace(externalID))
	if trimmed == "" {
		return nil
	}
	tokens := []string{trimmed}
	if withoutPrefix := strings.TrimPrefix(trimmed, "1-"); withoutPrefix != trimmed && len(withoutPrefix) >= 8 {
		tokens = append(tokens, withoutPrefix)
	}
	return tokens
}

func matchesTimestampWindow(modTime, playedAt time.Time) bool {
	return !modTime.Before(playedAt.Add(-downloadMatchBefore)) && !modTime.After(playedAt.Add(downloadMatchAfter))
}

func sortCandidates(cands []downloadCandidate) {
	sort.Slice(cands, func(i, j int) bool {
		if !cands[i].modTime.Equal(cands[j].modTime) {
			return cands[i].modTime.After(cands[j].modTime)
		}
		if cands[i].isDem != cands[j].isDem {
			return cands[i].isDem
		}
		return cands[i].path < cands[j].path
	})
}
