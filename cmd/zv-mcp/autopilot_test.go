package main

import (
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestCleanAutopilotMatchStripsControlCharacters(t *testing.T) {
	cleaned := cleanAutopilotMatch(tuiclient.AutopilotMatch{
		ID:         "11111111-1111-1111-1111-111111111111",
		Source:     "faceit",
		ExternalID: "1-abc",
		PlayerName: "s1mple\x00\n",
		Map:        "de_mirage",
		PlayedAt:   time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC),
		Status:     "new",
	})
	if cleaned.PlayerName != "s1mple" {
		t.Fatalf("cleaned PlayerName = %q, want %q", cleaned.PlayerName, "s1mple")
	}
}
