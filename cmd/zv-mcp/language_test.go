package main

import (
	"path/filepath"
	"testing"
)

func TestStudioLanguage(t *testing.T) {
	file := filepath.Join(t.TempDir(), "language.txt")
	if got, err := studioLanguage(file, ""); err != nil || got != "es" {
		t.Fatal(got, err)
	}
	for _, want := range []string{"es", "ru", "pt", "en", "es"} {
		if _, err := studioLanguage(file, want); err != nil {
			t.Fatal(err)
		}
		if _, err := studioLanguage(file, "fr"); err == nil {
			t.Fatal("accepted unknown language")
		}
		if got, err := studioLanguage(file, ""); err != nil || got != want {
			t.Fatalf("read %q, %v", got, err)
		}
	}
}
