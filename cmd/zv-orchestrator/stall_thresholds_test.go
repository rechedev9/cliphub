package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"testing"
	"time"
)

func TestTheStallNoticeWaitsForTheWorkerTimeouts(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "web", "lib", "job-stall.ts"))
	if err != nil {
		t.Fatal(err)
	}
	render := longest(t, defaultComposeTimeout, defaultRenderTimeout)
	want := map[string]time.Duration{
		"parsing":   2 * inlineParseAttemptTimeout,
		"recording": parseDefault(t, defaultRecordTimeout),
		"composing": render,
	}
	for stage, timeout := range want {
		m := regexp.MustCompile(stage + `: (\d+),`).FindSubmatch(src)
		if m == nil {
			t.Fatalf("job-stall.ts STALL_AFTER_MINUTES has no %s threshold", stage)
		}
		minutes, _ := strconv.Atoi(string(m[1]))
		if got := time.Duration(minutes) * time.Minute; got != timeout {
			t.Errorf("stall threshold for %s = %s, want the worker timeout %s", stage, got, timeout)
		}
	}
}

func parseDefault(t *testing.T, value string) time.Duration {
	t.Helper()
	d, err := time.ParseDuration(value)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func longest(t *testing.T, values ...string) time.Duration {
	t.Helper()
	var out time.Duration
	for _, value := range values {
		out = max(out, parseDefault(t, value))
	}
	return out
}
