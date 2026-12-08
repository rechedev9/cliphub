package publications

import (
	"errors"
	"testing"
)

func TestExtractYouTubeVideoID(t *testing.T) {
	valid := []struct {
		raw  string
		want string
	}{
		{"https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"},
		{"https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "dQw4w9WgXcQ"},
		{"https://m.youtube.com/watch?v=abc_123-XYZ", "abc_123-XYZ"},
		{"https://youtu.be/dQw4w9WgXcQ?si=abcdef", "dQw4w9WgXcQ"},
		{"https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"},
		{"https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"},
		{"https://www.youtube.com/live/dQw4w9WgXcQ", "dQw4w9WgXcQ"},
		{"youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"},
		{"youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"},
	}
	for _, tc := range valid {
		got, err := ExtractYouTubeVideoID(tc.raw)
		if err != nil {
			t.Fatalf("ExtractYouTubeVideoID(%q) error = %v", tc.raw, err)
		}
		if got != tc.want {
			t.Fatalf("ExtractYouTubeVideoID(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}

	invalid := []string{
		"",
		"   ",
		"https://vimeo.com/123456789",
		"https://www.youtube.com/watch?v=short",
		"https://www.youtube.com/channel/UC1234567890",
		"https://youtu.be/",
		"https://notyoutube.com/watch?v=dQw4w9WgXcQ",
		"javascript:alert(1)",
	}
	for _, raw := range invalid {
		if _, err := ExtractYouTubeVideoID(raw); !errors.Is(err, ErrInvalidURL) {
			t.Fatalf("ExtractYouTubeVideoID(%q) err = %v, want ErrInvalidURL", raw, err)
		}
	}
}

func TestPublicationClean(t *testing.T) {
	pub, err := (Publication{
		JobID:       "job-1",
		Variant:     "viral-60-clean",
		URL:         "https://youtu.be/dQw4w9WgXcQ?feature=share",
		Title:       "  Ace en Mirage  ",
		Description: "  Gran ronda  ",
		Tags:        []string{"cs2", "CS2", " ace ", ""},
	}).Clean()
	if err != nil {
		t.Fatalf("Clean() error = %v", err)
	}
	if pub.Status != StatusPublished || pub.Platform != PlatformYouTube {
		t.Fatalf("status/platform = %q/%q", pub.Status, pub.Platform)
	}
	if pub.RemoteID != "dQw4w9WgXcQ" || pub.URL != "https://www.youtube.com/watch?v=dQw4w9WgXcQ" {
		t.Fatalf("remote/url = %q/%q", pub.RemoteID, pub.URL)
	}
	if len(pub.Tags) != 2 || pub.Tags[0] != "cs2" || pub.Tags[1] != "ace" {
		t.Fatalf("tags = %v", pub.Tags)
	}

	if _, err := (Publication{JobID: "job-1", Variant: "viral-60-clean", Status: StatusPublished}).Clean(); !errors.Is(err, ErrURLRequired) {
		t.Fatalf("published without URL err = %v, want ErrURLRequired", err)
	}
	if _, err := (Publication{JobID: "job-1"}).Clean(); !errors.Is(err, ErrTargetRequired) {
		t.Fatalf("missing variant err = %v, want ErrTargetRequired", err)
	}
}
