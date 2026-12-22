package practice

import (
	"slices"
	"testing"

	"github.com/rechedev9/cliphub/internal/tempenv"
)

func TestLaunchStartsSteamWithTheOriginalTempFolder(t *testing.T) {
	t.Setenv("TMPDIR", "original")
	t.Setenv("TMP", "original")
	t.Setenv("TEMP", "original")
	if err := tempenv.Redirect("studio-temp"); err != nil {
		t.Fatal(err)
	}
	env := launchCommand("de_mirage").Env
	if !slices.Contains(env, "TMP=original") || !slices.Contains(env, "TEMP=original") {
		t.Fatal("steam:// launch does not get the original temp folder")
	}
}
