package diskfiles

import (
	"slices"
	"testing"

	"github.com/rechedev9/cliphub/internal/tempenv"
)

func TestRevealStartsExplorerWithTheOriginalTempFolder(t *testing.T) {
	t.Setenv("TMPDIR", "original")
	t.Setenv("TMP", "original")
	t.Setenv("TEMP", "original")
	if err := tempenv.Redirect("studio-temp"); err != nil {
		t.Fatal(err)
	}
	env := revealCommand(`C:\demo.dem`).Env
	if !slices.Contains(env, "TMP=original") || !slices.Contains(env, "TEMP=original") {
		t.Fatalf("explorer.exe does not get the original temp folder: %v", slices.DeleteFunc(env, func(e string) bool { return len(e) < 2 || e[0] != 'T' }))
	}
}
