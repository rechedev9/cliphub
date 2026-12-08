package demooverlay

import (
	"strings"
	"testing"
)

func TestRoundTitleHTMLRendersEscapedTextAndDesignPalette(t *testing.T) {
	card := RoundTitleCard{Round: 7, Title: `<b>Execute B</b> "fast"`}
	neon, err := RoundTitleHTML(card, nil)
	if err != nil {
		t.Fatal(err)
	}
	neonStr := string(neon)
	if !strings.Contains(neonStr, ">RONDA 7<") || !strings.Contains(neonStr, "&lt;b&gt;Execute B&lt;/b&gt;") || strings.Contains(neonStr, "<b>Execute B") {
		t.Fatalf("neon round title lacks label or escaping: %s", neonStr)
	}
	if !strings.Contains(neonStr, "#d99aff") || strings.Contains(neonStr, "http://") || strings.Contains(neonStr, "<script") {
		t.Fatalf("neon round title invalid styling or external content")
	}

	palette := &Palette{CT: "112233", T: "AABBCC", Background: "000000", Text: "FFFFFF", Muted: "999999", Radius: 6}
	hud, err := RoundTitleHTML(card, palette)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(hud), "#112233") || strings.Contains(string(hud), "#d99aff") {
		t.Fatal("hud round title did not apply custom palette")
	}
}
