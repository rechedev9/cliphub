package tempenv

import (
	"os"
	"slices"
	"testing"
)

func TestOriginalUndoesTheRedirect(t *testing.T) {
	for _, name := range names {
		t.Setenv(name, "before-"+name)
	}
	if err := os.Unsetenv("TMPDIR"); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"first", "second"} {
		if err := Redirect(dir); err != nil {
			t.Fatal(err)
		}
	}
	if got := os.Getenv("TMP"); got != "second" {
		t.Fatalf("TMP = %q, want the redirect", got)
	}

	env := Original()
	for _, want := range []string{"TMP=before-TMP", "TEMP=before-TEMP"} {
		if !slices.Contains(env, want) {
			t.Errorf("Original() lacks %s", want)
		}
	}
	for _, leaked := range []string{"TMP=second", "TEMP=second", "TMPDIR=second"} {
		if slices.Contains(env, leaked) {
			t.Errorf("Original() still has %s", leaked)
		}
	}
}
