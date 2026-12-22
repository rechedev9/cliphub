package transcriptmeasure

import (
	"cmp"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/vocab"
)

type Window struct {
	StartMS int64
	EndMS   int64
	Text    string
}

type Track struct {
	Windows []Window
	Frases  []Frase
}

func AgainstReference(t Track) (frases []Frase, unplaced int) {
	heard, written := make([][]string, len(t.Windows)), make([][]string, len(t.Windows))
	for _, f := range t.Frases {
		at, most := -1, int64(0)
		for i, w := range t.Windows {
			if shared := min(f.EndMS, w.EndMS) - max(f.StartMS, w.StartMS); shared > most {
				at, most = i, shared
			}
		}
		if at < 0 {
			unplaced++
			continue
		}
		heard[at] = append(heard[at], f.Heard)
		written[at] = append(written[at], cmp.Or(f.Vocab, f.Heard))
	}
	for i, w := range t.Windows {
		if len(heard[i]) == 0 && len(words(w.Text)) == 0 {
			continue
		}
		frases = append(frases, Frase{
			Heard: strings.Join(heard[i], " "), Vocab: strings.Join(written[i], " "), Text: w.Text,
			Discarded: len(words(w.Text)) == 0, StartMS: w.StartMS, EndMS: w.EndMS,
		})
	}
	return frases, unplaced
}

type Verdict struct {
	vocab.Change
	Times  int `json:"times"`
	Fixed  int `json:"fixed"`
	Broken int `json:"broken"`
}

func Judge(frases []Frase) []Verdict {
	byChange := map[vocab.Change]*Verdict{}
	for _, f := range frases {
		if f.Vocab == "" || f.Vocab == f.Heard {
			continue
		}
		text := words(f.Text)
		for _, c := range vocab.Changes(strings.ToLower(f.Heard), strings.ToLower(f.Vocab)) {
			v := byChange[c]
			if v == nil {
				v = &Verdict{Change: c}
				byChange[c] = v
			}
			v.Times++
			written, heard := says(text, words(c.Written)), says(text, words(c.Heard))
			switch {
			case written && !heard:
				v.Fixed++
			case heard && !written:
				v.Broken++
			}
		}
	}
	out := make([]Verdict, 0, len(byChange))
	for _, v := range byChange {
		out = append(out, *v)
	}
	slices.SortFunc(out, func(a, b Verdict) int {
		return cmp.Or(b.Times-a.Times, strings.Compare(a.Heard, b.Heard), strings.Compare(a.Written, b.Written))
	})
	return out
}

func says(text, run []string) bool {
	for i := 0; len(run) > 0 && i+len(run) <= len(text); i++ {
		if slices.Equal(text[i:i+len(run)], run) {
			return true
		}
	}
	return false
}
