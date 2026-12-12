package narration

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type TimedWord struct {
	Text     string  `json:"text"`
	Emphasis bool    `json:"emphasis,omitempty"`
	Start    float64 `json:"start"`
	End      float64 `json:"end"`
}

type Track struct {
	Engine          string      `json:"engine"`
	Voice           string      `json:"voice"`
	Speed           float64     `json:"speed"`
	Audio           string      `json:"audio"`
	DurationSeconds float64     `json:"duration_seconds"`
	Words           []TimedWord `json:"words"`
}

func LoadTrack(path string) (Track, error) {
	f, err := os.Open(path)
	if err != nil {
		return Track{}, fmt.Errorf("open narration: %w", err)
	}
	defer f.Close()
	const maxBytes = 1 << 20
	raw, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return Track{}, fmt.Errorf("read narration: %w", err)
	}
	if len(raw) > maxBytes {
		return Track{}, errors.New("narration track exceeds 1 MiB")
	}
	var t Track
	if err := json.Unmarshal(raw, &t); err != nil {
		return Track{}, fmt.Errorf("decode narration: %w", err)
	}
	if !filepath.IsLocal(t.Audio) || strings.ContainsAny(t.Audio, "/\\:") || t.Audio == "." || t.DurationSeconds <= 0 || len(t.Words) == 0 {
		return Track{}, errors.New("narration must name an adjacent audio file, duration and timed words")
	}
	var previous float64
	for i, w := range t.Words {
		if strings.TrimSpace(w.Text) == "" || strings.ContainsAny(w.Text, "\x00\r\n") || w.Start < previous ||
			w.End <= w.Start || w.End > t.DurationSeconds+0.001 {
			return Track{}, fmt.Errorf("invalid narration word %d", i+1)
		}
		previous = w.End
	}
	t.Audio = filepath.Join(filepath.Dir(path), t.Audio)
	return t, nil
}
