package feedback

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
)

const logReadBytes = 48 << 10

type Diagnostics struct {
	StudioVersion string `json:"studio_version"`
	SupportCode   string `json:"support_code"`
	Log           string `json:"log"`
}

func ReadDiagnostics(profileDir, studioVersion string) (Diagnostics, error) {
	var out Diagnostics
	if versionPattern.MatchString(studioVersion) {
		out.StudioVersion = studioVersion
	}
	var settings struct {
		SupportCode string `json:"supportCode"`
	}
	raw, err := os.ReadFile(filepath.Join(profileDir, "telemetry.json"))
	if err == nil && json.Unmarshal(raw, &settings) == nil && supportCodePattern.MatchString(settings.SupportCode) {
		out.SupportCode = settings.SupportCode
	}
	tail, err := readTail(filepath.Join(profileDir, "studio.log"), logReadBytes)
	if errors.Is(err, os.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Log = CleanLog(tail)
	return out, nil
}

func readTail(path string, limit int64) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return "", err
	}
	start := max(0, info.Size()-limit)
	raw, err := io.ReadAll(io.NewSectionReader(f, start, limit))
	if err != nil {
		return "", err
	}
	if start > 0 {
		_, raw, _ = bytes.Cut(raw, []byte("\n"))
	}
	return string(raw), nil
}
