package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCIShardsRunEveryDeadCodeTarget(t *testing.T) {
	workflow, err := os.ReadFile(filepath.Join(repoRoot(t), ".github", "workflows", "ci.yml"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(workflow), "|^TestNoDeadCode$/^${{ matrix.deadcode }}$") {
		t.Error("no go shard of ci.yml adds TestNoDeadCode to what it runs")
	}
	for _, goos := range deadCodeTargets {
		if !strings.Contains(string(workflow), "deadcode: "+goos+" }") {
			t.Errorf("no go shard of ci.yml runs TestNoDeadCode for %s", goos)
		}
	}
}
