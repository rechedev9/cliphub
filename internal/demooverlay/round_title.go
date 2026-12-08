package demooverlay

import (
	"fmt"
	"strings"
)

const (
	RoundTitleSeconds     = 4.0
	RoundTitleSlidePixels = 40
)

type RoundTitleCard struct {
	Round int
	Title string
}

func RoundTitleHTML(card RoundTitleCard, palette *Palette) ([]byte, error) {
	fonts, err := loadPageFonts()
	if err != nil {
		return nil, err
	}
	data := struct {
		pageFonts
		Palette *Palette
		Label   string
		Title   string
	}{
		pageFonts: fonts,
		Palette:   palette,
		Label:     fmt.Sprintf("RONDA %d", card.Round),
		Title:     strings.TrimSpace(card.Title),
	}
	return storyPage("round_title.html", data)
}

func RenderRoundTitlePNG(card RoundTitleCard, palette *Palette, outPath string) error {
	html, err := RoundTitleHTML(card, palette)
	if err != nil {
		return err
	}
	return renderHTMLStill(html, outPath)
}
