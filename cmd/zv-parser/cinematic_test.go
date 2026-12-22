package main

import (
	"path/filepath"
	"testing"
)

func TestRunCinematicRefusesWhatItCannotPlan(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "missing.dem")
	for name, tc := range map[string]struct {
		args []string
		want int
	}{
		"no player":      {[]string{"--demo", missing, "--out-dir", t.TempDir()}, exitInvalidArgs},
		"no folder":      {[]string{"--demo", missing, "--steamid", "76561198000000001"}, exitInvalidArgs},
		"negative round": {[]string{"--demo", missing, "--steamid", "76561198000000001", "--out-dir", t.TempDir(), "--round", "-1"}, exitInvalidArgs},
		"no demo":        {[]string{"--demo", missing, "--steamid", "76561198000000001", "--out-dir", t.TempDir()}, exitFileError},
	} {
		t.Run(name, func(t *testing.T) {
			code, _, stderr := runApp(t, append([]string{"cinematic"}, tc.args...)...)
			if code != tc.want {
				t.Fatalf("exit code = %d, want %d: %s", code, tc.want, stderr)
			}
		})
	}
}
