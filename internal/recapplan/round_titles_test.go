package recapplan

import (
	"strings"
	"testing"
)

func TestRoundTitlesKeepLegacyHashWhenEmptyAndCanonicalize(t *testing.T) {
	baseOpts := fixtureOptions()
	base, err := Plan(fixtureFacts(), baseOpts, VoiceEvidence{Availability: "no_packets"}, nil, "facts.json")
	if err != nil {
		t.Fatal(err)
	}
	withEmpty := fixtureOptions()
	withEmpty.RoundTitles = []RoundTitle{}
	again, err := Plan(fixtureFacts(), withEmpty, VoiceEvidence{Availability: "no_packets"}, nil, "facts.json")
	if err != nil {
		t.Fatal(err)
	}
	if again.PlanHash != base.PlanHash {
		t.Fatalf("empty round_titles changed plan hash: %s != %s", again.PlanHash, base.PlanHash)
	}

	opts := DefaultOptions()
	opts.Audio.Voice.Enabled = false
	opts.Audio.Music.Enabled = false
	defaultPlan, err := Plan(fixtureFacts(), opts, VoiceEvidence{Availability: "no_packets"}, nil, "facts.json")
	if err != nil {
		t.Fatal(err)
	}
	opts.RoundTitles = []RoundTitle{
		{Round: 2, Title: "  Execute B  "},
		{Round: 1, Title: "  Eco A  "},
		{Round: 3, Title: "   "},
	}
	canonical, err := CanonicalNewOptions(opts)
	if err != nil {
		t.Fatal(err)
	}
	if len(canonical.RoundTitles) != 2 || canonical.RoundTitles[0] != (RoundTitle{Round: 1, Title: "Eco A"}) || canonical.RoundTitles[1] != (RoundTitle{Round: 2, Title: "Execute B"}) {
		t.Fatalf("canonical round_titles = %+v", canonical.RoundTitles)
	}
	if err := canonical.ValidateCurrentFullDemoPolicy(); err != nil {
		t.Fatalf("canonical policy failed: %v", err)
	}

	titled, err := Plan(fixtureFacts(), canonical, VoiceEvidence{Availability: "no_packets"}, nil, "facts.json")
	if err != nil {
		t.Fatal(err)
	}
	if titled.PlanHash == defaultPlan.PlanHash {
		t.Fatal("non-empty round_titles did not move plan hash")
	}
	captureBase, _ := defaultPlan.CaptureHash()
	captureTitled, _ := titled.CaptureHash()
	if captureBase != captureTitled {
		t.Fatal("round_titles must not change capture hash")
	}
}

func TestRoundTitlesValidationRejectsBadEntries(t *testing.T) {
	badCases := [][]RoundTitle{
		{{Round: 0, Title: "bad round"}},
		{{Round: 1000, Title: "too high"}},
		{{Round: 1, Title: "   "}},
		{{Round: 2, Title: "a"}, {Round: 2, Title: "b"}},
		{{Round: 1, Title: strings.Repeat("x", MaxRoundTitleRunes+1)}},
	}
	for _, tc := range badCases {
		opts := fixtureOptions()
		opts.RoundTitles = tc
		if err := opts.Validate(); err == nil {
			t.Errorf("expected validation error for %+v", tc)
		}
	}
}
